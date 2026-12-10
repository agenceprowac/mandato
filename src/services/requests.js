/**
 * Service « dossiers » : toute la logique métier liée aux demandes.
 * Compatible SQLite (local) et PostgreSQL / Supabase Storage (production).
 */
'use strict';

const config = require('../config');
const { one, all, run, transaction, now } = require('../db/database');
const domain = require('../lib/domain');
const { generateRequestReference, generateInvoiceNumber } = require('../lib/reference');
const { storeEncrypted, secureDelete, sanitizeFilename } = require('../lib/storage');
const notifier = require('./notifier');

/** Erreur métier présentable à l'utilisateur. */
class BusinessError extends Error {}

/* ------------------------------------------------------------------ */
/* Lecture                                                             */
/* ------------------------------------------------------------------ */
const REQUEST_SELECT = `
  SELECT r.*, s.name AS service_name, s.slug AS service_slug, s.category AS service_category,
         a.full_name AS agent_name, a.phone AS agent_phone
    FROM requests r
    JOIN services s ON s.id = r.service_id
    LEFT JOIN users a ON a.id = r.assigned_agent_id`;

async function getByReference(reference) {
  return one(`${REQUEST_SELECT} WHERE LOWER(r.reference) = LOWER(?)`, String(reference || ''));
}

/** Un utilisateur peut-il consulter ce dossier ? (règle d'accès unique) */
function canAccess(user, request) {
  if (!user || !request) return false;
  if (user.role === 'admin') return true;
  if (user.role === 'agent') return request.assigned_agent_id === user.id || request.assigned_agent_id === null;
  return request.user_id === user.id;
}

async function listForUser(userId, filterGroup = '') {
  const group = domain.DOSSIER_FILTER_GROUPS[filterGroup];
  if (group) {
    const placeholders = group.map(() => '?').join(', ');
    return all(`${REQUEST_SELECT} WHERE r.user_id = ? AND r.status IN (${placeholders}) ORDER BY r.updated_at DESC`, userId, ...group);
  }
  return all(`${REQUEST_SELECT} WHERE r.user_id = ? ORDER BY r.updated_at DESC`, userId);
}

/** Liste back-office filtrable. */
async function listForStaff(user, filters = {}) {
  const where = [];
  const params = [];
  if (user.role === 'agent') { where.push('(r.assigned_agent_id = ? OR r.assigned_agent_id IS NULL)'); params.push(user.id); }
  if (filters.status && domain.STATUSES[filters.status]) { where.push('r.status = ?'); params.push(filters.status); }
  if (filters.category && domain.CATEGORIES[filters.category]) { where.push('s.category = ?'); params.push(filters.category); }
  if (filters.urgency === 'EXPRESS' || filters.urgency === 'STANDARD') { where.push('r.urgency = ?'); params.push(filters.urgency); }
  if (filters.agent === 'none') where.push('r.assigned_agent_id IS NULL');
  else if (filters.agent && /^\d+$/.test(filters.agent)) { where.push('r.assigned_agent_id = ?'); params.push(Number(filters.agent)); }
  if (filters.accessibility === '1') where.push('(r.needs_reduced_mobility = 1 OR r.needs_home_collection = 1 OR r.prefers_phone_call = 1)');
  if (filters.q) {
    // Seul l'administrateur peut rechercher par e-mail client
    const like = `%${filters.q.replace(/[%_]/g, '')}%`;
    if (user.role === 'admin') {
      where.push('(LOWER(r.reference) LIKE LOWER(?) OR LOWER(r.beneficiary_name) LIKE LOWER(?) OR LOWER(r.contact_name) LIKE LOWER(?) OR LOWER(r.contact_email) LIKE LOWER(?))');
      params.push(like, like, like, like);
    } else {
      where.push('(LOWER(r.reference) LIKE LOWER(?) OR LOWER(r.beneficiary_name) LIKE LOWER(?) OR LOWER(r.contact_name) LIKE LOWER(?))');
      params.push(like, like, like);
    }
  }
  const sql = `${REQUEST_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
               ORDER BY CASE r.urgency WHEN 'EXPRESS' THEN 0 ELSE 1 END, r.updated_at DESC`;
  return all(sql, ...params);
}

async function getDocuments(requestId) {
  return all(`SELECT d.*, u.full_name AS uploader_name FROM documents d LEFT JOIN users u ON u.id = d.uploaded_by
              WHERE d.request_id = ? ORDER BY d.created_at DESC`, requestId);
}

async function getMandate(requestId) {
  return one('SELECT * FROM mandates WHERE request_id = ?', requestId);
}

async function getInvoice(requestId) {
  const inv = await one('SELECT * FROM invoices WHERE request_id = ?', requestId);
  if (inv) inv.disbursementLines = JSON.parse(inv.disbursements || '[]');
  return inv;
}

/** Historique ; `includeInternal` = false pour le client (notes internes masquées). */
async function getTimeline(requestId, { includeInternal = false } = {}) {
  const rows = await all(`SELECT t.*, u.full_name AS author_name, u.role AS author_role
                      FROM request_timeline t LEFT JOIN users u ON u.id = t.author_id
                     WHERE t.request_id = ? ORDER BY t.created_at DESC, t.id DESC`, requestId);
  if (includeInternal) return rows;
  return rows
    .filter((r) => r.public_comment || r.from_status !== r.to_status)
    .map((r) => ({ ...r, internal_note: null }));
}

async function getService(id) {
  const s = await one('SELECT * FROM services WHERE id = ? AND is_active = 1', id);
  if (s) s.requiredDocuments = JSON.parse(s.required_documents);
  return s;
}

async function listServices(filters = {}) {
  let items = (await all('SELECT * FROM services WHERE is_active = 1 ORDER BY sort_order, name'))
    .map((s) => ({ ...s, requiredDocuments: JSON.parse(s.required_documents) }));
  if (filters.category && domain.CATEGORIES[filters.category]) {
    items = items.filter((s) => s.category === filters.category);
  }
  if (filters.q) {
    const q = filters.q.toLowerCase();
    items = items.filter((s) => s.name.toLowerCase().includes(q) || s.summary.toLowerCase().includes(q));
  }
  return items;
}

async function listAgents() {
  return all("SELECT id, full_name, role FROM users WHERE role IN ('agent', 'admin') AND is_active = 1 ORDER BY full_name");
}

/* ------------------------------------------------------------------ */
/* Documents                                                           */
/* ------------------------------------------------------------------ */
/** Chiffre puis enregistre une liste de fichiers ; retourne les identifiants créés. */
async function addDocuments(requestId, userId, files, { category, direction = 'CLIENT_VERS_EQUIPE' }) {
  const ids = [];
  for (const f of files) {
    const stored = await storeEncrypted(f.buffer);
    try {
      const res = await run(
        `INSERT INTO documents (request_id, uploaded_by, category, direction, original_name, mime_type, size_bytes, storage_key, iv, auth_tag, sha256)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        requestId, userId, f.category || category, direction, sanitizeFilename(f.originalName), f.mime, stored.size,
        stored.storageKey, stored.iv, stored.authTag, stored.sha256,
      );
      ids.push(res.lastInsertRowid);
    } catch (err) {
      await secureDelete(stored.storageKey);
      throw err;
    }
  }
  return ids;
}

/* ------------------------------------------------------------------ */
/* Création d'une demande                                              */
/* ------------------------------------------------------------------ */
async function createRequest(data, files, userId) {
  const service = await getService(data.service_id);
  if (!service) throw new BusinessError('Service introuvable.');

  const reference = await transaction(async () => {
    const ref = await generateRequestReference();
    const ts = now();
    const res = await run(
      `INSERT INTO requests (reference, user_id, service_id, beneficiary_type, beneficiary_name, beneficiary_relation,
         needs_reduced_mobility, needs_home_collection, prefers_phone_call, accessibility_notes,
         target_administration, urgency, description, delivery_mode, collection_address, collection_date, collection_slot,
         contact_name, contact_phone, contact_whatsapp, contact_email, consent_version, consent_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ref, userId, service.id, data.beneficiary_type, data.beneficiary_name, data.beneficiary_relation || null,
      data.needs_reduced_mobility, data.needs_home_collection, data.prefers_phone_call, data.accessibility_notes || null,
      data.target_administration, data.urgency, data.description, data.delivery_mode,
      data.collection_address || null, data.collection_date || null, data.collection_slot || null,
      data.contact_name, data.contact_phone, data.contact_whatsapp, data.contact_email, config.consentVersion, ts, ts, ts,
    );
    const requestId = res.lastInsertRowid;

    await run('INSERT INTO mandates (request_id, status, mandator_name) VALUES (?, ?, ?)', requestId, 'A_SIGNER', data.beneficiary_name);

    const express = data.urgency === 'EXPRESS' ? service.express_fee_amount : 0;
    const travel = (data.delivery_mode === 'COLLECTE' || service.category === 'ACCOMPAGNEMENT') ? (service.travel_fee_amount || 0) : 0;
    const lines = service.admin_fees_amount ? [{ label: 'Frais administratifs estimés (timbres / droits)', amount: service.admin_fees_amount }] : [];
    const invNum = await generateInvoiceNumber();
    await run(
      `INSERT INTO invoices (request_id, number, fee_amount, express_fee_amount, travel_fee_amount, disbursements, disbursements_total, total_amount, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'BROUILLON')`,
      requestId, invNum, service.fee_amount, express, travel, JSON.stringify(lines), service.admin_fees_amount,
      service.fee_amount + express + travel + service.admin_fees_amount,
    );

    const mode = data.delivery_mode === 'COLLECTE'
      ? `Collecte prévue le ${data.collection_date} (${domain.COLLECTION_SLOTS[data.collection_slot]}).`
      : `${files.length} pièce(s) téléversée(s) de manière chiffrée.`;
    await run('INSERT INTO request_timeline (request_id, author_id, from_status, to_status, public_comment) VALUES (?, ?, NULL, ?, ?)',
      requestId, userId, 'NOUVELLE_DEMANDE', `Demande créée en ligne. ${mode}`);

    if (files.length) await addDocuments(requestId, userId, files, { category: 'JUSTIFICATIF' });
    return ref;
  });

  const request = await getByReference(reference);
  await notifier.notifyClient(request, 'Demande bien reçue',
    `Bonjour ${data.contact_name}, votre demande « ${service.name} » est enregistrée sous la référence ${reference}. `
    + 'Un conseiller vous contacte sous 24 h ouvrées.');
  await notifier.notifyStaff(request, 'Nouvelle demande à traiter',
    `${data.contact_name} a créé la demande « ${service.name} » (${data.urgency === 'EXPRESS' ? 'Express' : 'Standard'}).`);
  return request;
}

/* ------------------------------------------------------------------ */
/* Statuts                                                             */
/* ------------------------------------------------------------------ */
async function changeStatus(request, actor, { toStatus, publicComment, internalNote }) {
  const from = request.status;
  const to = toStatus || from;
  if (!domain.STATUSES[to]) throw new BusinessError('Statut inconnu.');
  if (!domain.canTransition(from, to)) {
    throw new BusinessError(`Passage impossible de « ${domain.statusLabel(from)} » à « ${domain.statusLabel(to)} ».`);
  }
  if (to !== from && domain.REQUIRES_VALID_MANDATE.includes(to)) {
    const mandate = await getMandate(request.id);
    if (!mandate || mandate.status !== 'VALIDE') {
      throw new BusinessError('Le mandat de représentation doit être validé avant de passer à ce statut.');
    }
  }
  if (to === 'PIECES_MANQUANTES' && to !== from && !publicComment) {
    throw new BusinessError('Précisez au client, dans le commentaire public, les pièces manquantes.');
  }
  if (to === from && !publicComment && !internalNote) {
    throw new BusinessError('Rien à enregistrer : changez le statut ou ajoutez un commentaire.');
  }

  await transaction(async () => {
    const ts = now();
    const isTerminal = to === 'CLOTUREE' || to === 'ANNULEE';
    const purgeAt = isTerminal ? new Date(Date.now() + 7 * 86400_000).toISOString().replace(/\.\d{3}Z$/, 'Z') : null;
    await run(
      `UPDATE requests SET status = ?, updated_at = ?,
         closed_at = CASE WHEN ? IN ('CLOTUREE', 'ANNULEE') THEN COALESCE(closed_at, ?) ELSE closed_at END,
         purge_scheduled_at = CASE WHEN ? IN ('CLOTUREE', 'ANNULEE') THEN COALESCE(purge_scheduled_at, ?) ELSE purge_scheduled_at END
         WHERE id = ?`,
      to, ts, to, ts, to, purgeAt, request.id,
    );
    await run(
      `INSERT INTO request_timeline (request_id, author_id, from_status, to_status, public_comment, internal_note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      request.id, actor ? actor.id : null, from, to, publicComment || null, internalNote || null, ts,
    );
  });

  if (to !== from || publicComment) {
    const subject = to !== from ? `Nouveau statut : ${domain.statusLabel(to)}` : 'Nouveau message de votre conseiller';
    await notifier.notifyClient(request, subject, publicComment || domain.STATUSES[to].clientHint);
  }
}

async function assignAgent(request, actor, agentId) {
  const agent = agentId ? await one("SELECT id, full_name FROM users WHERE id = ? AND role IN ('agent','admin') AND is_active = 1", agentId) : null;
  if (agentId && !agent) throw new BusinessError('Agent introuvable.');
  await transaction(async () => {
    await run('UPDATE requests SET assigned_agent_id = ?, updated_at = ? WHERE id = ?', agent ? agent.id : null, now(), request.id);
    await run('INSERT INTO request_timeline (request_id, author_id, from_status, to_status, internal_note) VALUES (?, ?, ?, ?, ?)',
      request.id, actor.id, request.status, request.status, agent ? `Dossier affecté à ${agent.full_name}.` : 'Affectation retirée.');
  });
  if (agent) {
    await notifier.notifyStaff(request, 'Mission affectée',
      `Le dossier ${request.reference} (${request.service_name}) vous a été affecté par ${actor.full_name}.`,
      { targetUserId: agent.id });
  }
  return agent;
}

/* ------------------------------------------------------------------ */
/* Pièces déposées par le client                                       */
/* ------------------------------------------------------------------ */
async function clientUpload(request, user, files, category) {
  if (request.status === 'CLOTUREE' || request.status === 'ANNULEE') throw new BusinessError('Ce dossier est terminé : aucun nouveau document ne peut être ajouté.');
  if (!domain.CLIENT_UPLOAD_CATEGORIES.includes(category)) throw new BusinessError('Type de document invalide.');
  if (!files.length) throw new BusinessError('Sélectionnez au moins un fichier.');
  await transaction(async () => {
    await addDocuments(request.id, user.id, files, { category });
    if (request.status === 'PIECES_MANQUANTES') {
      await run('UPDATE requests SET status = ?, updated_at = ? WHERE id = ?', 'EN_ATTENTE_VALIDATION', now(), request.id);
      await run('INSERT INTO request_timeline (request_id, author_id, from_status, to_status, public_comment) VALUES (?, ?, ?, ?, ?)',
        request.id, user.id, 'PIECES_MANQUANTES', 'EN_ATTENTE_VALIDATION', `${files.length} nouvelle(s) pièce(s) déposée(s). Notre équipe les vérifie.`);
    } else {
      await run('INSERT INTO request_timeline (request_id, author_id, from_status, to_status, public_comment) VALUES (?, ?, ?, ?, ?)',
        request.id, user.id, request.status, request.status, `${files.length} pièce(s) ajoutée(s) au coffre-fort.`);
      await run('UPDATE requests SET updated_at = ? WHERE id = ?', now(), request.id);
    }
  });
  await notifier.notifyStaff(request, 'Nouvelles pièces déposées',
    `${user.full_name} a déposé ${files.length} document(s) dans le coffre-fort.`);
}

async function teamUpload(request, actor, files, category) {
  if (!domain.TEAM_UPLOAD_CATEGORIES.includes(category) && category !== 'PIECE_IDENTITE' && category !== 'JUSTIFICATIF' && category !== 'MANDAT_SIGNE') {
    throw new BusinessError('Type de document invalide.');
  }
  if (!files.length) throw new BusinessError('Sélectionnez au moins un fichier.');
  const direction = domain.TEAM_UPLOAD_CATEGORIES.includes(category) && category !== 'AUTRE' ? 'EQUIPE_VERS_CLIENT' : 'CLIENT_VERS_EQUIPE';
  await transaction(async () => {
    await addDocuments(request.id, actor.id, files, { category, direction });
    await run('UPDATE requests SET updated_at = ? WHERE id = ?', now(), request.id);
  });
  if (direction === 'EQUIPE_VERS_CLIENT') {
    await notifier.notifyClient(request, 'Nouveau document disponible',
      `Un document (${domain.DOCUMENT_CATEGORIES[category]}) est disponible dans votre coffre-fort.`);
  }
}

/* ------------------------------------------------------------------ */
/* Mandat de représentation                                            */
/* ------------------------------------------------------------------ */
async function depositMandate(request, user, file) {
  const mandate = await getMandate(request.id);
  if (!mandate) throw new BusinessError('Mandat introuvable.');
  if (mandate.status === 'VALIDE') throw new BusinessError('Le mandat est déjà validé.');
  if (request.status === 'CLOTUREE' || request.status === 'ANNULEE') throw new BusinessError('Ce dossier est terminé.');
  await transaction(async () => {
    const [docId] = await addDocuments(request.id, user.id, [file], { category: 'MANDAT_SIGNE' });
    await run("UPDATE mandates SET status = 'DEPOSE', signed_document_id = ?, rejection_reason = NULL, updated_at = ? WHERE id = ?", docId, now(), mandate.id);
    await run('INSERT INTO request_timeline (request_id, author_id, from_status, to_status, public_comment) VALUES (?, ?, ?, ?, ?)',
      request.id, user.id, request.status, request.status, 'Mandat de représentation signé déposé. Notre équipe le vérifie.');
    await run('UPDATE requests SET updated_at = ? WHERE id = ?', now(), request.id);
  });
  if (!user.isStaff) {
    await notifier.notifyStaff(request, 'Mandat signé déposé',
      `${user.full_name} a déposé le mandat de représentation signé à valider.`);
  }
}

async function reviewMandate(request, actor, { decision, reason }) {
  const mandate = await getMandate(request.id);
  if (!mandate || !mandate.signed_document_id) throw new BusinessError('Aucun mandat signé n\u2019a été déposé.');
  if (!['VALIDE', 'REFUSE'].includes(decision)) throw new BusinessError('Décision invalide.');
  if (decision === 'REFUSE' && !reason) throw new BusinessError('Indiquez le motif du refus pour aider le client à corriger.');
  let sentProforma = null;

  await transaction(async () => {
    const ts = now();
    await run('UPDATE mandates SET status = ?, reviewed_by = ?, reviewed_at = ?, rejection_reason = ?, updated_at = ? WHERE id = ?',
      decision, actor.id, ts, decision === 'REFUSE' ? reason : null, ts, mandate.id);
    await run('INSERT INTO request_timeline (request_id, author_id, from_status, to_status, public_comment) VALUES (?, ?, ?, ?, ?)',
      request.id, actor.id, request.status, request.status,
      decision === 'VALIDE' ? 'Votre mandat de représentation est validé.' : `Votre mandat doit être redéposé : ${reason}`);

    // Envoie automatiquement le devis / proforma au client dès la validation du mandat
    if (decision === 'VALIDE') {
      let inv = await getInvoice(request.id);
      if (!inv) {
        const service = await getService(request.service_id);
        const fee = service ? service.fee_amount : 0;
        const express = service && request.urgency === 'EXPRESS' ? service.express_fee_amount : 0;
        const travel = service && (request.delivery_mode === 'COLLECTE' || service.category === 'ACCOMPAGNEMENT') ? (service.travel_fee_amount || 0) : 0;
        const lines = service && service.admin_fees_amount ? [{ label: 'Frais administratifs estimés (timbres / droits)', amount: service.admin_fees_amount }] : [];
        const disbTotal = service ? service.admin_fees_amount : 0;
        const total = fee + express + travel + disbTotal;
        const invNum = await generateInvoiceNumber();
        await run(
          `INSERT INTO invoices (request_id, number, fee_amount, express_fee_amount, travel_fee_amount, disbursements, disbursements_total, total_amount, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ENVOYE', ?, ?)`,
          request.id, invNum, fee, express, travel, JSON.stringify(lines), disbTotal, total, ts, ts,
        );
        inv = { number: invNum, total_amount: total, status: 'ENVOYE' };
        sentProforma = inv;
      } else if (inv.status === 'BROUILLON') {
        await run("UPDATE invoices SET status = 'ENVOYE', updated_at = ? WHERE id = ?", ts, inv.id);
        sentProforma = inv;
      }
      if (sentProforma) {
        await run('INSERT INTO request_timeline (request_id, author_id, from_status, to_status, public_comment) VALUES (?, ?, ?, ?, ?)',
          request.id, actor.id, request.status, request.status,
          `Devis / proforma n° ${sentProforma.number} (${sentProforma.total_amount} FCFA) envoyé suite à la validation du mandat.`);
      }
    }
  });

  await notifier.notifyClient(request, decision === 'VALIDE' ? 'Mandat validé' : 'Mandat à redéposer',
    decision === 'VALIDE' ? 'Votre mandat de représentation est validé.' : `Motif : ${reason}`);

  if (sentProforma) {
    await notifier.notifyClient(
      request,
      'Votre devis / proforma est disponible',
      `Suite à la validation de votre mandat, votre devis / proforma n° ${sentProforma.number} d\u2019un montant total de ${sentProforma.total_amount} FCFA est disponible dans votre espace client.`,
    );
  }
}

/* ------------------------------------------------------------------ */
/* Devis / Proforma & Facture (honoraires + débours)                   */
/* ------------------------------------------------------------------ */
async function saveInvoice(request, actor, { feeAmount, expressFeeAmount, travelFeeAmount = 0, lines, status, notes }) {
  if (!domain.INVOICE_STATUSES[status]) throw new BusinessError('Statut de devis invalide.');
  const disbursementsTotal = lines.reduce((sum, l) => sum + l.amount, 0);
  const total = feeAmount + expressFeeAmount + travelFeeAmount + disbursementsTotal;
  const existing = await getInvoice(request.id);
  const ts = now();
  let invNum = existing ? existing.number : null;

  await transaction(async () => {
    if (existing) {
      await run(`UPDATE invoices SET fee_amount = ?, express_fee_amount = ?, travel_fee_amount = ?, disbursements = ?, disbursements_total = ?, total_amount = ?,
             status = ?, notes = ?, paid_at = CASE WHEN ? = 'PAYE' AND paid_at IS NULL THEN ? ELSE paid_at END, updated_at = ? WHERE id = ?`,
        feeAmount, expressFeeAmount, travelFeeAmount, JSON.stringify(lines), disbursementsTotal, total, status, notes || null, status, ts, ts, existing.id);
    } else {
      invNum = await generateInvoiceNumber();
      await run(`INSERT INTO invoices (request_id, number, fee_amount, express_fee_amount, travel_fee_amount, disbursements, disbursements_total, total_amount, status, paid_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        request.id, invNum, feeAmount, expressFeeAmount, travelFeeAmount, JSON.stringify(lines), disbursementsTotal, total, status, status === 'PAYE' ? ts : null, ts, ts);
    }
    await run('INSERT INTO request_timeline (request_id, author_id, from_status, to_status, internal_note) VALUES (?, ?, ?, ?, ?)',
      request.id, actor.id, request.status, request.status, `Devis / facture mis à jour : total ${total} FCFA (${status}).`);

    if (status === 'PAYE' && (!existing || existing.status !== 'PAYE')) {
      await run('INSERT INTO request_timeline (request_id, author_id, from_status, to_status, public_comment) VALUES (?, ?, ?, ?, ?)',
        request.id, actor.id, request.status, request.status,
        `Paiement enregistré (${total} FCFA) : votre facture acquittée n° ${invNum} est disponible.`);
    }
  });

  if (status === 'ENVOYE' && (!existing || existing.status !== 'ENVOYE')) {
    await notifier.notifyClient(
      request,
      'Votre devis / proforma est disponible',
      `Consultez et acceptez votre devis / proforma n° ${invNum} (${total} FCFA) depuis votre espace client.`,
    );
  }
  if (status === 'PAYE' && (!existing || existing.status !== 'PAYE')) {
    await notifier.notifyClient(
      request,
      'Votre facture acquittée est disponible',
      `Votre paiement de ${total} FCFA a bien été enregistré. Téléchargez votre facture n° ${invNum} depuis votre espace client.`,
    );
  }
}

/** Raccourci admin pour enregistrer le paiement et envoyer la facture au client. */
async function markInvoicePaid(request, actor) {
  const existing = await getInvoice(request.id);
  if (!existing || existing.status === 'ANNULE') {
    throw new BusinessError('Aucun devis ou proforma actif à encaisser.');
  }
  if (existing.status === 'PAYE') {
    throw new BusinessError('Cette facture est déjà marquée comme payée.');
  }
  await saveInvoice(request, actor, {
    feeAmount: existing.fee_amount,
    expressFeeAmount: existing.express_fee_amount,
    travelFeeAmount: existing.travel_fee_amount || 0,
    lines: existing.disbursementLines || [],
    status: 'PAYE',
    notes: existing.notes || '',
  });
  return existing.number;
}

async function acceptInvoice(request, user) {
  const inv = await getInvoice(request.id);
  if (!inv || inv.status !== 'ENVOYE') throw new BusinessError('Aucun devis en attente d\u2019acceptation.');
  await transaction(async () => {
    await run("UPDATE invoices SET status = 'ACCEPTE', accepted_at = ?, updated_at = ? WHERE id = ?", now(), now(), inv.id);
    await run('INSERT INTO request_timeline (request_id, author_id, from_status, to_status, public_comment) VALUES (?, ?, ?, ?, ?)',
      request.id, user.id, request.status, request.status, `Devis ${inv.number} accepté par le client.`);
  });
  await notifier.notifyStaff(request, `Devis ${inv.number} accepté`,
    `${user.full_name} a accepté le devis de ${inv.total_amount} FCFA.`);
}

/* ------------------------------------------------------------------ */
/* Purge sécurisée des pièces d'identité                               */
/* ------------------------------------------------------------------ */
async function purgeIdentityDocuments(request, actor) {
  if (request.status !== 'CLOTUREE' && request.status !== 'ANNULEE') throw new BusinessError('La purge n\u2019est possible qu\u2019une fois le dossier clôturé ou annulé.');
  const docs = await all("SELECT * FROM documents WHERE request_id = ? AND category = 'PIECE_IDENTITE' AND purged_at IS NULL", request.id);
  for (const d of docs) await secureDelete(d.storage_key);
  const ts = now();
  await transaction(async () => {
    for (const d of docs) {
      await run("UPDATE documents SET storage_key = NULL, iv = NULL, auth_tag = NULL, original_name = 'Pièce d''identité (détruite)', purged_at = ? WHERE id = ?", ts, d.id);
    }
    await run('UPDATE requests SET identity_purged_at = ?, updated_at = ? WHERE id = ?', ts, ts, request.id);
    await run('INSERT INTO request_timeline (request_id, author_id, from_status, to_status, public_comment, internal_note) VALUES (?, ?, ?, ?, ?, ?)',
      request.id, actor.id, request.status, request.status,
      'Conformément à notre politique de protection des données, les copies de vos pièces d\u2019identité ont été définitivement détruites.',
      `Purge sécurisée : ${docs.length} fichier(s) détruit(s).`);
  });
  return docs.length;
}

/** Rattache un dossier créé sans compte à l'utilisateur connecté (référence + e-mail + téléphone). */
async function claimRequest(user, reference, phone) {
  const request = await getByReference(reference);
  const digits = (v) => String(v || '').replace(/\D/g, '').slice(-8);
  if (!request || request.user_id || request.contact_email.toLowerCase() !== user.email.toLowerCase()
      || digits(request.contact_phone) !== digits(phone)) {
    throw new BusinessError('Aucun dossier non rattaché ne correspond à ces informations (la référence, votre e-mail de compte et le téléphone doivent concorder).');
  }
  await run('UPDATE requests SET user_id = ?, updated_at = ? WHERE id = ?', user.id, now(), request.id);
  return request;
}

module.exports = {
  BusinessError, getByReference, canAccess, listForUser, listForStaff, getDocuments, getMandate, getInvoice, getTimeline,
  getService, listServices, listAgents, createRequest, changeStatus, assignAgent, clientUpload, teamUpload,
  depositMandate, reviewMandate, saveInvoice, markInvoicePaid, acceptInvoice, purgeIdentityDocuments, claimRequest,
};
