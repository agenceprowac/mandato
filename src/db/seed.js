/**
 * Données de démonstration : 6 services, 6 utilisateurs (tous rôles),
 * 3 dossiers à des stades différents (pièces manquantes, en cours, clôturé),
 * avec mandats, documents chiffrés, devis et historique.
 *
 * Utilisation : `npm run seed` (réinitialise la base et le coffre-fort).
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const config = require('../config');
const { migrate, run, one, transaction, resetTables } = require('./database');
const { hashPassword } = require('../lib/security');
const { storeEncrypted } = require('../lib/storage');
const { createPdf } = require('../lib/pdf');

const DEMO_PASSWORD = 'Mandato2026!';

/** Horodatage ISO décalé de `days` jours (et `hours` heures) dans le passé. */
function ago(days, hours = 0) {
  return new Date(Date.now() - (days * 24 + hours) * 3600 * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

const SERVICES = [
  {
    slug: 'extrait-acte-naissance', category: 'ETAT_CIVIL', name: 'Extrait ou copie d\u2019acte de naissance',
    summary: 'Nous retirons pour vous l\u2019extrait ou la copie intégrale de votre acte de naissance auprès du centre d\u2019état civil compétent.',
    fee_amount: 5000, express_fee_amount: 5000, travel_fee_amount: 1500, admin_fees_amount: 1000,
    admin_fees_note: 'Timbre communal (montant variable selon la mairie), reversé à l\u2019euro près sur justificatif.',
    delay_standard: '3 à 5 jours ouvrés', delay_express: '24 à 48 h',
    required_documents: ['Copie de la pièce d\u2019identité du demandeur', 'Numéro et année de l\u2019acte (si connus)', 'Commune ou centre d\u2019état civil de naissance', 'Mandat de représentation signé'],
  },
  {
    slug: 'copie-acte-mariage', category: 'ETAT_CIVIL', name: 'Copie intégrale d\u2019acte de mariage',
    summary: 'Obtention de la copie intégrale ou de l\u2019extrait d\u2019acte de mariage, y compris pour un dossier de regroupement familial ou de succession.',
    fee_amount: 6000, express_fee_amount: 5000, travel_fee_amount: 1500, admin_fees_amount: 1000,
    admin_fees_note: 'Timbre communal, montant variable selon la mairie.',
    delay_standard: '3 à 5 jours ouvrés', delay_express: '48 h',
    required_documents: ['Copie de la pièce d\u2019identité de l\u2019un des époux', 'Date et lieu du mariage', 'Mandat de représentation signé'],
  },
  {
    slug: 'certificat-nationalite', category: 'DEPOT_RETRAIT', name: 'Dépôt et retrait de certificat de nationalité',
    summary: 'Constitution, dépôt au tribunal et retrait du certificat de nationalité, avec vérification préalable de la complétude du dossier.',
    fee_amount: 15000, express_fee_amount: 10000, travel_fee_amount: 2500, admin_fees_amount: 2000,
    admin_fees_note: 'Timbre fiscal exigé par le greffe.',
    delay_standard: '10 à 15 jours ouvrés', delay_express: '5 à 7 jours ouvrés',
    required_documents: ['Extrait d\u2019acte de naissance de moins de 3 mois', 'Copie de la pièce d\u2019identité', 'Certificat de résidence', 'Extrait d\u2019acte de naissance d\u2019un parent', 'Mandat de représentation signé'],
  },
  {
    slug: 'retrait-document-administratif', category: 'DEPOT_RETRAIT', name: 'Retrait d\u2019un document administratif prêt',
    summary: 'Votre carte, attestation ou récépissé est disponible au guichet ? Nous le retirons et vous le remettons en main propre.',
    fee_amount: 10000, express_fee_amount: 5000, travel_fee_amount: 1500, admin_fees_amount: 0,
    admin_fees_note: 'Aucun débours : les frais de fabrication ont déjà été réglés lors du dépôt initial.',
    delay_standard: '2 à 4 jours ouvrés', delay_express: '24 h',
    required_documents: ['Récépissé ou convocation de retrait', 'Copie de la pièce d\u2019identité du titulaire', 'Mandat de représentation signé'],
  },
  {
    slug: 'legalisation-documents', category: 'LEGALISATION', name: 'Légalisation de signature ou copie certifiée conforme',
    summary: 'Légalisation de signature et certification conforme de vos documents (lot de 1 à 5 documents) en mairie ou au ministère.',
    fee_amount: 7500, express_fee_amount: 5000, travel_fee_amount: 1500, admin_fees_amount: 2000,
    admin_fees_note: 'Timbre fiscal d\u2019environ 1 000 FCFA par document (estimation pour 2 documents).',
    delay_standard: '2 à 4 jours ouvrés', delay_express: '24 h',
    required_documents: ['Documents originaux à légaliser', 'Copie de la pièce d\u2019identité du signataire', 'Mandat de représentation signé'],
  },
  {
    slug: 'accompagnement-personnalise', category: 'ACCOMPAGNEMENT', name: 'Accompagnement physique à un rendez-vous administratif',
    summary: 'Un accompagnateur formé à l\u2019accueil des personnes en situation de handicap vous assiste sur place : orientation, files d\u2019attente, échanges au guichet.',
    fee_amount: 20000, express_fee_amount: 10000, travel_fee_amount: 3000, admin_fees_amount: 0,
    admin_fees_note: 'Transport adapté (véhicule PMR) facturé au réel, uniquement si vous le demandez.',
    delay_standard: 'Rendez-vous sous 5 jours ouvrés', delay_express: 'Rendez-vous sous 48 h',
    required_documents: ['Convocation ou objet du rendez-vous', 'Besoins spécifiques d\u2019accompagnement (fauteuil, LSF, guide…)'],
  },
];

const USERS = [
  { key: 'admin', email: 'admin@mandato.demo', full_name: 'Fatou Ndiaye', phone: '+221 77 100 00 01', role: 'admin' },
  { key: 'agent', email: 'agent@mandato.demo', full_name: 'Moussa Sarr', phone: '+221 77 100 00 02', role: 'agent' },
  { key: 'agent2', email: 'agent2@mandato.demo', full_name: 'Aminata Ba', phone: '+221 77 100 00 03', role: 'agent' },
  { key: 'awa', email: 'awa.diallo@exemple.com', full_name: 'Awa Diallo', phone: '+221 77 412 33 21', role: 'client' },
  { key: 'koffi', email: 'koffi.mensah@exemple.com', full_name: 'Koffi Mensah', phone: '+221 76 220 45 10', role: 'aidant' },
  { key: 'ibrahima', email: 'ibrahima.fall@exemple.com', full_name: 'Ibrahima Fall', phone: '+221 78 305 11 90', role: 'client' },
];

/** Vide toutes les tables et le coffre-fort local si utilisé. */
async function reset() {
  await resetTables(['site_settings', 'notifications', 'invoices', 'request_timeline', 'mandates', 'documents', 'requests', 'services', 'sessions', 'users']);
  if (!config.useSupabaseStorage) {
    for (const f of fs.readdirSync(config.storageDir)) {
      if (f.endsWith('.bin')) fs.unlinkSync(path.join(config.storageDir, f));
    }
  }
}

/** Crée un document PDF de démonstration chiffré et l'enregistre. */
async function addDemoDocument({ requestId, uploadedBy, category, direction = 'CLIENT_VERS_EQUIPE', name, lines, createdAt }) {
  const pdf = createPdf([{ text: 'DOCUMENT DE DÉMONSTRATION - SANS VALEUR', size: 14, bold: true }, ...lines.map((text) => ({ text }))], { title: name });
  const stored = await storeEncrypted(pdf);
  return (await run(
    `INSERT INTO documents (request_id, uploaded_by, category, direction, original_name, mime_type, size_bytes, storage_key, iv, auth_tag, sha256, created_at)
     VALUES (?, ?, ?, ?, ?, 'application/pdf', ?, ?, ?, ?, ?, ?)`,
    requestId, uploadedBy, category, direction, name, stored.size, stored.storageKey, stored.iv, stored.authTag, stored.sha256, createdAt,
  )).lastInsertRowid;
}

async function addTimeline(requestId, authorId, from, to, publicComment, internalNote, createdAt) {
  await run(`INSERT INTO request_timeline (request_id, author_id, from_status, to_status, public_comment, internal_note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`, requestId, authorId, from, to, publicComment, internalNote, createdAt);
}

async function insertRequest(r) {
  const cols = Object.keys(r);
  return (await run(`INSERT INTO requests (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, ...cols.map((c) => r[c]))).lastInsertRowid;
}

async function seed() {
  await migrate();
  await transaction(async () => {
    await reset();

    // --- Services
    const svc = {};
    for (let i = 0; i < SERVICES.length; i += 1) {
      const s = SERVICES[i];
      svc[s.slug] = (await run(
        `INSERT INTO services (slug, category, name, summary, fee_amount, express_fee_amount, travel_fee_amount, admin_fees_amount, admin_fees_note, delay_standard, delay_express, required_documents, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        s.slug, s.category, s.name, s.summary, s.fee_amount, s.express_fee_amount, s.travel_fee_amount, s.admin_fees_amount, s.admin_fees_note,
        s.delay_standard, s.delay_express, JSON.stringify(s.required_documents), i + 1,
      )).lastInsertRowid;
    }

    // --- Utilisateurs (même mot de passe de démonstration pour tous)
    const u = {};
    const pwd = hashPassword(DEMO_PASSWORD);
    for (const user of USERS) {
      u[user.key] = (await run('INSERT INTO users (email, password_hash, full_name, phone, role, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        user.email, pwd, user.full_name, user.phone, user.role, ago(40))).lastInsertRowid;
    }

    // =================================================================
    // Dossier 1 — Awa Diallo, active pressée : PIÈCES MANQUANTES
    // =================================================================
    const r1 = await insertRequest({
      reference: 'REQ-2026-K7P4', user_id: u.awa, service_id: svc['extrait-acte-naissance'],
      beneficiary_type: 'SELF', beneficiary_name: 'Awa Diallo', needs_reduced_mobility: 0, needs_home_collection: 0, prefers_phone_call: 0,
      target_administration: 'Mairie / Centre d\u2019état civil', urgency: 'STANDARD',
      description: 'Extrait d\u2019acte de naissance (Dakar-Plateau, 1991) pour constituer un dossier de prêt immobilier.',
      delivery_mode: 'UPLOAD', contact_name: 'Awa Diallo', contact_phone: '+221 77 412 33 21', contact_whatsapp: 1,
      contact_email: 'awa.diallo@exemple.com', consent_version: config.consentVersion, consent_at: ago(4),
      status: 'PIECES_MANQUANTES', assigned_agent_id: u.agent2, created_at: ago(4), updated_at: ago(2),
    });
    await addDemoDocument({ requestId: r1, uploadedBy: u.awa, category: 'PIECE_IDENTITE', name: 'cni-awa-diallo.pdf', lines: ['Copie de carte d\u2019identité (photo floue)'], createdAt: ago(4) });
    const m1Doc = await addDemoDocument({ requestId: r1, uploadedBy: u.awa, category: 'MANDAT_SIGNE', name: 'mandat-signe-REQ-2026-K7P4.pdf', lines: ['Mandat signé par Awa Diallo'], createdAt: ago(3) });
    await run("INSERT INTO mandates (request_id, status, mandator_name, signed_document_id, created_at, updated_at) VALUES (?, 'DEPOSE', ?, ?, ?, ?)", r1, 'Awa Diallo', m1Doc, ago(4), ago(3));
    await addTimeline(r1, u.awa, null, 'NOUVELLE_DEMANDE', 'Demande créée en ligne.', null, ago(4));
    await addTimeline(r1, u.agent2, 'NOUVELLE_DEMANDE', 'EN_ATTENTE_VALIDATION', 'Bonjour Madame Diallo, nous avons bien reçu votre demande et vérifions vos pièces.', 'Client pressée, préfère WhatsApp.', ago(3, 20));
    await addTimeline(r1, u.agent2, 'EN_ATTENTE_VALIDATION', 'PIECES_MANQUANTES', 'La copie de votre pièce d\u2019identité est floue et illisible. Merci de déposer une nouvelle photo, bien éclairée, recto et verso.', 'Mandat OK sur le fond, à valider après réception de la CNI lisible.', ago(2));
    await run(`INSERT INTO invoices (request_id, number, fee_amount, express_fee_amount, disbursements, disbursements_total, total_amount, status, created_at, updated_at)
         VALUES (?, 'DEV-2026-0001', 5000, 0, ?, 1000, 6000, 'ENVOYE', ?, ?)`, r1, JSON.stringify([{ label: 'Timbre communal', amount: 1000 }]), ago(3), ago(3));

    // =================================================================
    // Dossier 2 — Koffi Mensah, aidant de sa mère (PMR) : EN COURS À L'ADMINISTRATION
    // =================================================================
    const r2 = await insertRequest({
      reference: 'REQ-2026-M3XR', user_id: u.koffi, service_id: svc['certificat-nationalite'],
      beneficiary_type: 'PROCHE', beneficiary_name: 'Ama Mensah', beneficiary_relation: 'Fils (aidant familial)',
      needs_reduced_mobility: 1, needs_home_collection: 1, prefers_phone_call: 1,
      accessibility_notes: 'Ma mère se déplace en fauteuil roulant. Appartement au 2e étage avec ascenseur. Merci d\u2019appeler 15 min avant.',
      target_administration: 'Tribunal d\u2019instance', urgency: 'EXPRESS',
      description: 'Certificat de nationalité pour le renouvellement du passeport de ma mère, dont le voyage médical est prévu en janvier.',
      delivery_mode: 'COLLECTE', collection_address: 'Sicap Liberté 6, villa 4521, près de la pharmacie, Dakar',
      collection_date: ago(9).slice(0, 10), collection_slot: 'MATIN',
      contact_name: 'Koffi Mensah', contact_phone: '+221 76 220 45 10', contact_whatsapp: 1, contact_email: 'koffi.mensah@exemple.com',
      consent_version: config.consentVersion, consent_at: ago(12),
      status: 'EN_COURS_ADMINISTRATION', assigned_agent_id: u.agent, created_at: ago(12), updated_at: ago(1),
    });
    const m2Doc = await addDemoDocument({ requestId: r2, uploadedBy: u.agent, category: 'MANDAT_SIGNE', name: 'mandat-signe-REQ-2026-M3XR.pdf', lines: ['Mandat signé par Ama Mensah, collecté à domicile'], createdAt: ago(9) });
    await addDemoDocument({ requestId: r2, uploadedBy: u.agent, category: 'PIECE_IDENTITE', name: 'cni-ama-mensah-scan.pdf', lines: ['Scan de la CNI de Ama Mensah'], createdAt: ago(9) });
    await addDemoDocument({ requestId: r2, uploadedBy: u.agent, category: 'JUSTIFICATIF', name: 'extrait-naissance-ama-mensah.pdf', lines: ['Extrait d\u2019acte de naissance'], createdAt: ago(9) });
    await run("INSERT INTO mandates (request_id, status, mandator_name, signed_document_id, reviewed_by, reviewed_at, created_at, updated_at) VALUES (?, 'VALIDE', ?, ?, ?, ?, ?, ?)",
      r2, 'Ama Mensah', m2Doc, u.admin, ago(8), ago(12), ago(8));
    await addTimeline(r2, u.koffi, null, 'NOUVELLE_DEMANDE', 'Demande créée en ligne par un aidant.', null, ago(12));
    await addTimeline(r2, u.admin, 'NOUVELLE_DEMANDE', 'EN_ATTENTE_VALIDATION', 'Collecte à domicile confirmée. Notre agent Moussa Sarr vous appellera la veille.', 'Bénéficiaire PMR : prévoir 30 min sur place.', ago(11));
    await addTimeline(r2, u.admin, 'EN_ATTENTE_VALIDATION', 'PRET_POUR_EXECUTION', 'Pièces collectées et mandat validé. Votre dossier est complet.', null, ago(8));
    await addTimeline(r2, u.agent, 'PRET_POUR_EXECUTION', 'EN_COURS_ADMINISTRATION', 'Dossier déposé au greffe du tribunal. Le greffier annonce un retrait possible sous 5 jours ouvrés.', 'N° de dépôt greffe : 2026/CN/48812.', ago(1));
    await run(`INSERT INTO invoices (request_id, number, fee_amount, express_fee_amount, disbursements, disbursements_total, total_amount, status, accepted_at, created_at, updated_at)
         VALUES (?, 'DEV-2026-0002', 15000, 10000, ?, 2000, 27000, 'ACCEPTE', ?, ?, ?)`, r2, JSON.stringify([{ label: 'Timbre fiscal greffe', amount: 2000 }]), ago(10), ago(11), ago(10));

    // =================================================================
    // Dossier 3 — Ibrahima Fall, en fauteuil roulant : CLÔTURÉ (purge possible)
    // =================================================================
    const r3 = await insertRequest({
      reference: 'REQ-2026-B9TQ', user_id: u.ibrahima, service_id: svc['legalisation-documents'],
      beneficiary_type: 'SELF', beneficiary_name: 'Ibrahima Fall', needs_reduced_mobility: 1, needs_home_collection: 0, prefers_phone_call: 1,
      accessibility_notes: 'Je préfère être contacté par téléphone plutôt que par écrit.',
      target_administration: 'Ministère des Affaires étrangères', urgency: 'STANDARD',
      description: 'Légalisation de deux diplômes (licence et master) pour une candidature à l\u2019étranger.',
      delivery_mode: 'UPLOAD', contact_name: 'Ibrahima Fall', contact_phone: '+221 78 305 11 90', contact_whatsapp: 0,
      contact_email: 'ibrahima.fall@exemple.com', consent_version: config.consentVersion, consent_at: ago(25),
      status: 'CLOTUREE', assigned_agent_id: u.agent2, closed_at: ago(6), created_at: ago(25), updated_at: ago(6),
    });
    await addDemoDocument({ requestId: r3, uploadedBy: u.ibrahima, category: 'PIECE_IDENTITE', name: 'passeport-ibrahima-fall.pdf', lines: ['Copie du passeport'], createdAt: ago(25) });
    await addDemoDocument({ requestId: r3, uploadedBy: u.ibrahima, category: 'JUSTIFICATIF', name: 'diplomes-licence-master.pdf', lines: ['Copies des diplômes'], createdAt: ago(25) });
    const m3Doc = await addDemoDocument({ requestId: r3, uploadedBy: u.ibrahima, category: 'MANDAT_SIGNE', name: 'mandat-signe-REQ-2026-B9TQ.pdf', lines: ['Mandat signé par Ibrahima Fall'], createdAt: ago(24) });
    await addDemoDocument({ requestId: r3, uploadedBy: u.agent2, category: 'RECEPISSE', direction: 'EQUIPE_VERS_CLIENT', name: 'recepisse-depot-MAE.pdf', lines: ['Récépissé de dépôt - Ministère des Affaires étrangères'], createdAt: ago(18) });
    await addDemoDocument({ requestId: r3, uploadedBy: u.agent2, category: 'DOCUMENT_FINAL', direction: 'EQUIPE_VERS_CLIENT', name: 'diplomes-legalises-scan.pdf', lines: ['Scan des diplômes légalisés (originaux remis en main propre)'], createdAt: ago(7) });
    await run("INSERT INTO mandates (request_id, status, mandator_name, signed_document_id, reviewed_by, reviewed_at, created_at, updated_at) VALUES (?, 'VALIDE', ?, ?, ?, ?, ?, ?)",
      r3, 'Ibrahima Fall', m3Doc, u.admin, ago(23), ago(25), ago(23));
    const t3 = [
      [u.ibrahima, null, 'NOUVELLE_DEMANDE', 'Demande créée en ligne.', null, ago(25)],
      [u.admin, 'NOUVELLE_DEMANDE', 'EN_ATTENTE_VALIDATION', 'Nous vous appelons aujourd\u2019hui pour confirmer les documents à légaliser.', 'Appel effectué, 2 diplômes confirmés.', ago(24)],
      [u.admin, 'EN_ATTENTE_VALIDATION', 'PRET_POUR_EXECUTION', 'Mandat validé, dossier complet.', null, ago(23)],
      [u.agent2, 'PRET_POUR_EXECUTION', 'EN_COURS_ADMINISTRATION', 'Originaux récupérés, dépôt au ministère ce jour.', null, ago(19)],
      [u.agent2, 'EN_COURS_ADMINISTRATION', 'DEPOSE_EN_ATTENTE_RETRAIT', 'Dépôt effectué. Le récépissé est disponible dans votre coffre-fort.', null, ago(18)],
      [u.agent2, 'DEPOSE_EN_ATTENTE_RETRAIT', 'RESTITUTION_EN_COURS', 'Documents légalisés retirés. Livraison à votre domicile prévue demain matin.', null, ago(7)],
      [u.agent2, 'RESTITUTION_EN_COURS', 'CLOTUREE', 'Originaux remis en main propre. Merci de votre confiance !', 'Remise effectuée, signature du bon de livraison OK.', ago(6)],
    ];
    for (const [a, f, t, p, n, d] of t3) await addTimeline(r3, a, f, t, p, n, d);
    await run(`INSERT INTO invoices (request_id, number, fee_amount, express_fee_amount, disbursements, disbursements_total, total_amount, status, accepted_at, paid_at, created_at, updated_at)
         VALUES (?, 'DEV-2026-0003', 7500, 0, ?, 2000, 9500, 'PAYE', ?, ?, ?, ?)`, r3, JSON.stringify([{ label: 'Timbres fiscaux (2 documents)', amount: 2000 }]), ago(23), ago(6), ago(24), ago(6));

    await run("INSERT INTO notifications (request_id, user_id, channel, recipient, subject, body, created_at) VALUES (?, ?, 'WHATSAPP', ?, ?, ?, ?)",
      r1, u.awa, '+221 77 412 33 21', 'REQ-2026-K7P4 : Pièces manquantes', 'La copie de votre pièce d\u2019identité est floue et illisible.', ago(2));
  });
}

module.exports = { seed, DEMO_PASSWORD };

if (require.main === module) {
  (async () => {
    await seed();
    const n = (await one('SELECT COUNT(*) AS n FROM requests')).n;
    console.log(`Base de démonstration prête : ${SERVICES.length} services, ${USERS.length} utilisateurs, ${n} dossiers.`);
    console.log(`Mot de passe de démonstration pour tous les comptes : ${DEMO_PASSWORD}`);
    await require('./database').close();
  })().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
