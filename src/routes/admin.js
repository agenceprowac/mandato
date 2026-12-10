/**
 * Routes du back-office (/agent et /admin) : réservées aux rôles agent et admin.
 * Les actions sensibles (affectation, devis, purge, rôles) sont réservées à l'admin.
 */
'use strict';

const express = require('express');
const { all, one, run } = require('../db/database');
const { page } = require('./public');
const views = require('../views/pages/admin');
const requests = require('../services/requests');
const settings = require('../services/settings');
const domain = require('../lib/domain');
const { str, amount, bool, isEmail, isPhone, passwordError } = require('../lib/validation');
const { hashPassword } = require('../lib/security');
const { requireRole } = require('../middleware/security');
const { parseUpload } = require('../middleware/upload');
const { layout } = require('../views/layout');
const { errorPage } = require('../views/pages/public');
const { buildInvoicePdf } = require('../lib/invoicePdf');

const router = express.Router();
const staff = requireRole('agent', 'admin');
const adminOnly = requireRole('admin');

/** Charge le dossier et applique la règle d'accès (agent : dossiers affectés ou non affectés). */
async function loadRequest(req, res, next) {
  const request = await requests.getByReference(req.params.ref);
  if (!request || !requests.canAccess(req.user, request)) {
    return res.status(404).send(layout({ title: 'Dossier introuvable', locals: res.locals, path: req.path,
      body: errorPage({ status: 404, message: 'Dossier introuvable ou non accessible avec votre profil.' }) }));
  }
  req.request = request;
  return next();
}

/** Exécute une action asynchrone ; en cas d'erreur métier, message flash et retour à la fiche. */
function action(handler) {
  return async (req, res, next) => {
    try {
      const message = await handler(req, res);
      if (message) req.flash('success', message);
      return res.redirect(303, `/admin/dossiers/${req.request.reference}`);
    } catch (err) {
      if (!(err instanceof requests.BusinessError)) return next(err);
      req.flash('error', err.message);
      return res.redirect(303, `/admin/dossiers/${req.request.reference}`);
    }
  };
}

/** Masque les coordonnées sensibles entre clients et agents (réservé aux administrateurs). */
function redactContactsForStaff(user, r) {
  if (user.role === 'admin' || !r) return r;
  return { ...r, contact_phone: '', contact_email: '', contact_whatsapp: 0, agent_phone: null };
}

router.get('/agent', staff, async (req, res) => {
  const filter = str(req.query.filtre, 20);
  const allItems = await requests.listForStaff(req.user, {});
  const activeItems = allItems.filter((r) => !['CLOTUREE', 'ANNULEE'].includes(r.status));
  const collecteItems = activeItems.filter((r) => r.delivery_mode === 'COLLECTE' || r.needs_home_collection);
  const doneItems = allItems.filter((r) => ['CLOTUREE', 'ANNULEE'].includes(r.status));
  const counts = { active: activeItems.length, collecte: collecteItems.length, terminees: doneItems.length };
  const rawItems = filter === 'terminees' ? doneItems : filter === 'collecte' ? collecteItems : activeItems;
  const items = rawItems.map((r) => redactContactsForStaff(req.user, r));
  page(req, res, 'Mode Agent Terrain', views.agentDashboard({ user: req.user, items, filter, counts }), { wide: true });
});

router.get('/admin', staff, async (req, res) => {
  const filters = {
    q: str(req.query.q, 80), status: str(req.query.status, 40), category: str(req.query.category, 40),
    urgency: str(req.query.urgency, 10), agent: req.user.role === 'admin' ? str(req.query.agent, 10) : '',
    accessibility: str(req.query.accessibility, 1),
  };
  const view = req.query.vue === 'kanban' ? 'kanban' : 'liste';
  const [rawItems, allStaffItems, agents] = await Promise.all([
    requests.listForStaff(req.user, filters),
    requests.listForStaff(req.user, {}),
    requests.listAgents(),
  ]);
  const items = rawItems.map((r) => redactContactsForStaff(req.user, r));
  const counts = {};
  for (const r of allStaffItems) counts[r.status] = (counts[r.status] || 0) + 1;
  page(req, res, 'Back-office', views.dashboard({ user: req.user, items, filters, counts, agents, view }), { wide: true });
});

async function getStaffDossier(req, res) {
  const r = req.request;
  const [mandate, documents, invoice, timeline, agents] = await Promise.all([
    requests.getMandate(r.id),
    requests.getDocuments(r.id),
    requests.getInvoice(r.id),
    requests.getTimeline(r.id, { includeInternal: true }),
    requests.listAgents(),
  ]);
  page(req, res, `Dossier ${r.reference} (back-office)`, views.dossier({
    user: req.user, request: redactContactsForStaff(req.user, r), mandate, documents, invoice, timeline, agents, csrfToken: req.csrfToken,
  }), { wide: true });
}
router.get('/admin/dossiers/:ref', staff, loadRequest, getStaffDossier);
router.get('/agent/dossiers/:ref', staff, loadRequest, getStaffDossier);

router.post('/admin/dossiers/:ref/statut', staff, loadRequest, action(async (req) => {
  const to = str(req.body.to_status, 40);
  await requests.changeStatus(req.request, req.user, {
    toStatus: to, publicComment: str(req.body.public_comment, 1000), internalNote: str(req.body.internal_note, 1000),
  });
  return to !== req.request.status ? `Statut mis à jour : ${domain.statusLabel(to)}. Le client a été notifié.` : 'Mise à jour enregistrée.';
}));

router.post('/admin/dossiers/:ref/affectation', adminOnly, loadRequest, action(async (req) => {
  const id = Number.parseInt(str(req.body.agent_id, 10), 10) || null;
  const agent = await requests.assignAgent(req.request, req.user, id);
  return agent ? `Dossier affecté à ${agent.full_name}.` : 'Affectation retirée.';
}));

router.post('/admin/dossiers/:ref/mandat', staff, loadRequest, action(async (req) => {
  const decision = str(req.body.decision, 10);
  await requests.reviewMandate(req.request, req.user, { decision, reason: str(req.body.reason, 500) });
  return decision === 'VALIDE' ? 'Mandat validé.' : 'Mandat refusé ; le client a été informé du motif.';
}));

router.post('/admin/dossiers/:ref/documents', staff, loadRequest, parseUpload([{ name: 'fichiers', maxCount: 8 }]), action(async (req) => {
  if (req.uploadError) throw new requests.BusinessError(req.uploadError);
  const category = str(req.body.category, 30);
  const files = req.uploadedFiles || [];
  if (category === 'MANDAT_SIGNE') {
    if (files.length !== 1) throw new requests.BusinessError('Déposez un seul fichier pour le mandat signé.');
    await requests.depositMandate(req.request, req.user, files[0]);
    return 'Mandat signé enregistré : il est maintenant à valider.';
  }
  await requests.teamUpload(req.request, req.user, files, category);
  return `${files.length} document(s) ajouté(s) et chiffré(s).`;
}));

router.post('/admin/dossiers/:ref/devis', adminOnly, loadRequest, action(async (req) => {
  const fee = amount(req.body.fee_amount);
  const express = amount(req.body.express_fee_amount);
  const travel = req.body.travel_fee_amount !== undefined ? amount(req.body.travel_fee_amount) : 0;
  if (fee === null || express === null || travel === null) throw new requests.BusinessError('Les montants d\u2019honoraires doivent être des nombres entiers positifs (FCFA).');
  const labels = [].concat(req.body.disb_label || []);
  const amounts = [].concat(req.body.disb_amount || []);
  const lines = [];
  labels.forEach((label, i) => {
    const l = str(label, 120);
    const rawAmount = str(amounts[i], 15);
    if (!l && !rawAmount) return;
    const a = amount(rawAmount);
    if (!l || a === null) throw new requests.BusinessError(`Débours ligne ${i + 1} : indiquez un libellé et un montant valide.`);
    lines.push({ label: l, amount: a });
  });
  await requests.saveInvoice(req.request, req.user, { feeAmount: fee, expressFeeAmount: express, travelFeeAmount: travel, lines, status: str(req.body.status, 20), notes: str(req.body.notes, 500) });
  return 'Devis / proforma ou facture enregistré.';
}));

router.post('/admin/dossiers/:ref/devis/payer', adminOnly, loadRequest, action(async (req) => {
  const num = await requests.markInvoicePaid(req.request, req.user);
  return `Paiement enregistré : la facture n° ${num} a été envoyée au client.`;
}));

router.get('/admin/dossiers/:ref/devis/pdf', staff, loadRequest, async (req, res) => {
  const invoice = await requests.getInvoice(req.request.id);
  if (!invoice) {
    return res.status(404).send(layout({
      title: 'Document introuvable', locals: res.locals, path: req.path,
      body: errorPage({ status: 404, message: 'Aucun devis ou facture sur ce dossier.' }),
    }));
  }
  const pdf = buildInvoicePdf({ request: req.request, invoice, settings: res.locals.settings });
  const prefix = invoice.status === 'PAYE' ? 'facture' : 'proforma';
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${prefix}-${invoice.number}.pdf"`);
  res.setHeader('Cache-Control', 'no-store');
  return res.send(pdf);
});

router.post('/admin/dossiers/:ref/purge', adminOnly, loadRequest, action(async (req) => {
  if (str(req.body.confirm_reference, 20).toUpperCase() !== req.request.reference) {
    throw new requests.BusinessError('La référence saisie ne correspond pas : purge annulée.');
  }
  const n = await requests.purgeIdentityDocuments(req.request, req.user);
  return `Purge sécurisée effectuée : ${n} fichier(s) détruit(s) définitivement.`;
}));

/* ---------------- Utilisateurs & rôles (admin) ---------------- */
async function listAllUsers() {
  return all(`SELECT u.*, (SELECT COUNT(*) FROM requests r WHERE r.user_id = u.id) AS request_count
              FROM users u ORDER BY CASE u.role WHEN 'admin' THEN 0 WHEN 'agent' THEN 1 ELSE 2 END, u.full_name`);
}

function validateUserForm(body, { isNew = false, existing = null, isSelf = false } = {}) {
  const data = {
    full_name: body.full_name !== undefined ? str(body.full_name, 120) : (existing ? existing.full_name : ''),
    email: body.email !== undefined ? str(body.email, 160).toLowerCase() : (existing ? existing.email.toLowerCase() : ''),
    phone: body.phone !== undefined ? str(body.phone, 25) : (existing ? (existing.phone || '') : ''),
    role: isSelf && existing ? existing.role : str(body.role, 10),
    is_active: isSelf && existing ? 1 : bool(body.is_active),
    password: typeof body.password === 'string' ? body.password : (typeof body.new_password === 'string' ? body.new_password : ''),
  };
  const errors = {};
  if (data.full_name.length < 2) errors.full_name = 'Indiquez le nom complet (2 caractères minimum).';
  if (!isEmail(data.email)) errors.email = 'Indiquez une adresse e-mail valide.';
  if (data.phone && !isPhone(data.phone)) errors.phone = 'Numéro de téléphone invalide (8 chiffres minimum).';
  if (!domain.ROLES[data.role]) errors.role = 'Rôle invalide.';
  if (isNew || data.password) {
    const pe = passwordError(data.password);
    if (pe) errors.password = pe;
  }
  return { data, errors };
}

router.get('/admin/utilisateurs', adminOnly, async (req, res) => {
  const list = await listAllUsers();
  page(req, res, 'Utilisateurs & rôles', views.users({ user: req.user, list, csrfToken: req.csrfToken }), { wide: true });
});

router.post('/admin/utilisateurs', adminOnly, async (req, res) => {
  const { data, errors } = validateUserForm(req.body, { isNew: true });
  if (!errors.email && await one('SELECT 1 FROM users WHERE LOWER(email) = LOWER(?)', data.email)) {
    errors.email = 'Un compte existe déjà avec cette adresse e-mail.';
  }
  if (Object.keys(errors).length) {
    const list = await listAllUsers();
    res.status(422);
    const { password, ...safeValues } = data;
    void password;
    return page(req, res, 'Erreur — Utilisateurs & rôles', views.users({
      user: req.user, list, csrfToken: req.csrfToken, createValues: safeValues, createErrors: errors, openCreate: true,
    }), { wide: true });
  }
  await run(
    'INSERT INTO users (email, password_hash, full_name, phone, role, is_active) VALUES (?, ?, ?, ?, ?, ?)',
    data.email, hashPassword(data.password), data.full_name, data.phone || null, data.role, data.is_active ? 1 : 0,
  );
  req.flash('success', `Utilisateur « ${data.full_name} » (${domain.ROLES[data.role]}) créé.`);
  return res.redirect(303, '/admin/utilisateurs');
});

router.post('/admin/utilisateurs/:id', adminOnly, async (req, res) => {
  const id = Number.parseInt(req.params.id, 10) || 0;
  const existing = id ? await one('SELECT * FROM users WHERE id = ?', id) : null;
  if (!existing) {
    req.flash('error', 'Utilisateur introuvable.');
    return res.redirect(303, '/admin/utilisateurs');
  }
  const isSelf = id === req.user.id;
  if (isSelf && req.body.role && str(req.body.role, 10) !== existing.role) {
    req.flash('error', 'Vous ne pouvez pas modifier votre propre rôle.');
    return res.redirect(303, '/admin/utilisateurs');
  }
  const { data, errors } = validateUserForm(req.body, { isNew: false, existing, isSelf });
  if (!errors.email && await one('SELECT 1 FROM users WHERE LOWER(email) = LOWER(?) AND id <> ?', data.email, id)) {
    errors.email = 'Cette adresse e-mail est déjà utilisée par un autre compte.';
  }
  if (Object.keys(errors).length) {
    const list = await listAllUsers();
    res.status(422);
    const { password, ...safeValues } = data;
    void password;
    return page(req, res, 'Erreur — Utilisateurs & rôles', views.users({
      user: req.user, list, csrfToken: req.csrfToken, editId: id, editValues: safeValues, editErrors: errors,
    }), { wide: true });
  }
  if (data.password) {
    await run(
      'UPDATE users SET full_name = ?, email = ?, phone = ?, role = ?, is_active = ?, password_hash = ? WHERE id = ?',
      data.full_name, data.email, data.phone || null, data.role, data.is_active ? 1 : 0, hashPassword(data.password), id,
    );
  } else {
    await run(
      'UPDATE users SET full_name = ?, email = ?, phone = ?, role = ?, is_active = ? WHERE id = ?',
      data.full_name, data.email, data.phone || null, data.role, data.is_active ? 1 : 0, id,
    );
  }
  if (!data.is_active) await run('DELETE FROM sessions WHERE user_id = ?', id);
  req.flash('success', `Coordonnées et rôle de « ${data.full_name} » enregistrés.`);
  return res.redirect(303, '/admin/utilisateurs');
});

router.post('/admin/utilisateurs/:id/supprimer', adminOnly, async (req, res) => {
  const id = Number.parseInt(req.params.id, 10) || 0;
  const existing = id ? await one('SELECT id, full_name, role FROM users WHERE id = ?', id) : null;
  if (!existing) {
    req.flash('error', 'Utilisateur introuvable.');
    return res.redirect(303, '/admin/utilisateurs');
  }
  if (id === req.user.id) {
    req.flash('error', 'Vous ne pouvez pas supprimer votre propre compte.');
    return res.redirect(303, '/admin/utilisateurs');
  }
  if (existing.role === 'admin') {
    const otherAdmin = await one("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND is_active = 1 AND id <> ?", id);
    if (!otherAdmin || Number(otherAdmin.n) === 0) {
      req.flash('error', 'Impossible de supprimer le dernier administrateur actif.');
      return res.redirect(303, '/admin/utilisateurs');
    }
  }
  // Nettoyage explicite des références avant suppression définitive du compte
  await run('DELETE FROM sessions WHERE user_id = ?', id);
  await run('DELETE FROM notifications WHERE user_id = ?', id);
  await run('UPDATE requests SET user_id = NULL WHERE user_id = ?', id);
  await run('UPDATE requests SET assigned_agent_id = NULL WHERE assigned_agent_id = ?', id);
  await run('UPDATE documents SET uploaded_by = NULL WHERE uploaded_by = ?', id);
  await run('UPDATE mandates SET reviewed_by = NULL WHERE reviewed_by = ?', id);
  await run('UPDATE request_timeline SET author_id = NULL WHERE author_id = ?', id);
  await run('DELETE FROM users WHERE id = ?', id);
  req.flash('success', `Le compte de « ${existing.full_name} » a été supprimé.`);
  return res.redirect(303, '/admin/utilisateurs');
});

/* ---------------- Services souhaités, frais & pièces requises (admin) ---------------- */
router.get('/admin/services', adminOnly, async (req, res) => {
  const list = await settings.listAllServices();
  page(req, res, 'Gestion des services & tarifs', views.services({ user: req.user, list, csrfToken: req.csrfToken }), { wide: true });
});

router.post('/admin/services', adminOnly, async (req, res) => {
  const { data, errors } = settings.validateServiceForm(req.body);
  if (Object.keys(errors).length) {
    const list = await settings.listAllServices();
    res.status(422);
    return page(req, res, 'Erreur — Gestion des services & tarifs', views.services({
      user: req.user, list, csrfToken: req.csrfToken, createValues: data, createErrors: errors, openCreate: true,
    }), { wide: true });
  }
  await settings.createService(data);
  req.flash('success', `Service « ${data.name} » ajouté au catalogue.`);
  return res.redirect(303, '/admin/services');
});

router.post('/admin/services/:id', adminOnly, async (req, res) => {
  const id = Number.parseInt(req.params.id, 10) || 0;
  const existing = id ? await one('SELECT id FROM services WHERE id = ?', id) : null;
  if (!existing) {
    req.flash('error', 'Service introuvable.');
    return res.redirect(303, '/admin/services');
  }
  const { data, errors } = settings.validateServiceForm(req.body);
  if (Object.keys(errors).length) {
    const list = await settings.listAllServices();
    res.status(422);
    return page(req, res, 'Erreur — Gestion des services & tarifs', views.services({
      user: req.user, list, csrfToken: req.csrfToken, editId: id, editValues: data, editErrors: errors,
    }), { wide: true });
  }
  await settings.updateService(id, data);
  req.flash('success', `Service « ${data.name} » mis à jour (frais et pièces requises).`);
  return res.redirect(303, '/admin/services');
});

/* ---------------- Paramètres d'assistance, horaires & frais (admin) ---------------- */
router.get('/admin/parametres', adminOnly, async (req, res) => {
  const values = await settings.getSiteSettings();
  page(req, res, 'Paramètres & assistance', views.settingsPage({
    user: req.user, values, errors: {}, csrfToken: req.csrfToken,
  }), { wide: true });
});

router.post('/admin/parametres', adminOnly, async (req, res) => {
  const { data, errors } = settings.validateSiteSettings(req.body);
  if (Object.keys(errors).length) {
    res.status(422);
    return page(req, res, 'Erreur — Paramètres & assistance', views.settingsPage({
      user: req.user, values: data, errors, csrfToken: req.csrfToken,
    }), { wide: true });
  }
  await settings.saveSiteSettings(data);
  res.locals.settings = data;
  req.flash('success', 'Coordonnées d\u2019assistance, heures d\u2019ouverture et détails des frais mis à jour.');
  return res.redirect(303, '/admin/parametres');
});

module.exports = { router };
