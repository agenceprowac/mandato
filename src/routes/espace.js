/**
 * Routes de l'espace client (/dossiers, /mon-espace, /profil) et téléchargement chiffré.
 */
'use strict';

const express = require('express');
const { all, one, run } = require('../db/database');
const { page } = require('./public');
const views = require('../views/pages/espace');
const requests = require('../services/requests');
const notifier = require('../services/notifier');
const domain = require('../lib/domain');
const { buildMandatePdf } = require('../lib/mandate');
const { buildInvoicePdf } = require('../lib/invoicePdf');
const { readDecrypted } = require('../lib/storage');
const { str, bool, isPhone } = require('../lib/validation');
const { requireAuth, requireRole } = require('../middleware/security');
const { parseUpload } = require('../middleware/upload');

const router = express.Router();
const clientOnly = requireRole('client', 'aidant');

/** Charge le dossier :ref et vérifie que l'utilisateur y a accès (404 sinon, pour ne rien révéler). */
async function loadOwnRequest(req, res, next) {
  const request = await requests.getByReference(req.params.ref);
  if (!request || request.user_id !== req.user.id) {
    return res.status(404).send(require('../views/layout').layout({
      title: 'Dossier introuvable', locals: res.locals, path: req.path,
      body: require('../views/pages/public').errorPage({ status: 404, message: 'Ce dossier n\u2019existe pas ou n\u2019est pas rattaché à votre compte.' }),
    }));
  }
  req.request = request;
  return next();
}

/** Gestion homogène des erreurs métier : message flash puis retour au dossier. */
function backToDossier(req, res, err, anchor = '') {
  if (err instanceof requests.BusinessError) {
    req.flash('error', err.message);
    const base = req.path.startsWith('/mon-espace') ? '/mon-espace/dossiers' : '/dossiers';
    return res.redirect(303, `${base}/${req.request.reference}${anchor}`);
  }
  throw err;
}

async function renderDashboard(req, res, extra = {}) {
  const filter = domain.DOSSIER_FILTER_GROUPS[req.query.statut] ? req.query.statut : '';
  const list = await requests.listForUser(req.user.id, filter);
  const items = await Promise.all(list.map(async (r) => ({
    request: r,
    actions: views.pendingActions(r, await requests.getMandate(r.id), await requests.getInvoice(r.id)),
  })));
  const notifications = await all("SELECT * FROM notifications WHERE user_id = ? AND channel IN ('EMAIL','WHATSAPP') ORDER BY created_at DESC LIMIT 5", req.user.id);
  page(req, res, 'Mes dossiers', views.dashboard({ user: req.user, items, filter, notifications, csrfToken: req.csrfToken, ...extra }));
}

router.get('/dossiers', async (req, res) => {
  if (!req.user) return page(req, res, 'Mes dossiers', views.guestDossiers());
  if (req.user.isStaff) return res.redirect('/agent');
  return renderDashboard(req, res);
});

router.get('/mon-espace', requireAuth, async (req, res) => {
  if (req.user.isStaff) return res.redirect('/admin');
  return renderDashboard(req, res);
});

async function handleClaim(req, res) {
  try {
    const r = await requests.claimRequest(req.user, str(req.body.reference, 20), str(req.body.phone, 25));
    req.flash('success', `Le dossier ${r.reference} est maintenant rattaché à votre espace.`);
    return res.redirect(303, `/dossiers/${r.reference}`);
  } catch (err) {
    if (!(err instanceof requests.BusinessError)) throw err;
    res.status(422);
    return renderDashboard(req, res, { claimError: err.message });
  }
}
router.post('/dossiers/rattacher', clientOnly, handleClaim);
router.post('/mon-espace/rattacher', clientOnly, handleClaim);

async function getDossier(req, res) {
  const r = req.request;
  // Le client ne doit jamais recevoir le téléphone de l'agent
  const safeRequest = { ...r, agent_phone: null };
  const [mandate, documents, invoice, timeline, notifications] = await Promise.all([
    requests.getMandate(r.id),
    requests.getDocuments(r.id),
    requests.getInvoice(r.id),
    requests.getTimeline(r.id),
    all('SELECT * FROM notifications WHERE request_id = ? ORDER BY created_at DESC LIMIT 20', r.id),
  ]);
  page(req, res, `Dossier ${r.reference}`, views.dossier({
    request: safeRequest, mandate, documents, invoice, timeline, notifications, csrfToken: req.csrfToken,
  }));
}
router.get('/dossiers/:ref', clientOnly, loadOwnRequest, getDossier);
router.get('/mon-espace/dossiers/:ref', clientOnly, loadOwnRequest, getDossier);

/** Modèle de mandat pré-rempli (PDF généré à la volée, jamais stocké). */
async function getMandatPdf(req, res) {
  const service = (await requests.getService(req.request.service_id)) || { name: req.request.service_name };
  const pdf = buildMandatePdf({ request: req.request, service });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="mandat-${req.request.reference}.pdf"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(pdf);
}
router.get('/dossiers/:ref/mandat/modele.pdf', clientOnly, loadOwnRequest, getMandatPdf);
router.get('/mon-espace/dossiers/:ref/mandat/modele.pdf', clientOnly, loadOwnRequest, getMandatPdf);

async function postMandat(req, res) {
  try {
    if (req.uploadError) throw new requests.BusinessError(req.uploadError);
    const file = (req.uploadedFiles || [])[0];
    if (!file) throw new requests.BusinessError('Sélectionnez ou prenez en photo votre mandat signé.');
    await requests.depositMandate(req.request, req.user, file);
    req.flash('success', 'Mandat déposé. Notre équipe le vérifie et vous informe dès sa validation.');
    return res.redirect(303, `/dossiers/${req.request.reference}#mandat`);
  } catch (err) { return backToDossier(req, res, err, '#mandat'); }
}
router.post('/dossiers/:ref/mandat', clientOnly, loadOwnRequest, parseUpload([{ name: 'mandat', maxCount: 1 }]), postMandat);
router.post('/mon-espace/dossiers/:ref/mandat', clientOnly, loadOwnRequest, parseUpload([{ name: 'mandat', maxCount: 1 }]), postMandat);

async function postDocuments(req, res) {
  try {
    if (req.uploadError) throw new requests.BusinessError(req.uploadError);
    const category = str(req.body.category, 30);
    if (!category) throw new requests.BusinessError('Choisissez le type de document.');
    await requests.clientUpload(req.request, req.user, req.uploadedFiles || [], category);
    req.flash('success', 'Vos documents ont été transmis de manière chiffrée.');
    return res.redirect(303, `/dossiers/${req.request.reference}#coffre-fort`);
  } catch (err) { return backToDossier(req, res, err, '#coffre-fort'); }
}
router.post('/dossiers/:ref/documents', clientOnly, loadOwnRequest, parseUpload([{ name: 'fichiers', maxCount: 8 }]), postDocuments);
router.post('/mon-espace/dossiers/:ref/documents', clientOnly, loadOwnRequest, parseUpload([{ name: 'fichiers', maxCount: 8 }]), postDocuments);

async function postAcceptInvoice(req, res) {
  try {
    await requests.acceptInvoice(req.request, req.user);
    req.flash('success', 'Merci ! Votre devis est accepté.');
    return res.redirect(303, `/dossiers/${req.request.reference}#devis`);
  } catch (err) { return backToDossier(req, res, err, '#devis'); }
}
router.post('/dossiers/:ref/devis/accepter', clientOnly, loadOwnRequest, postAcceptInvoice);
router.post('/mon-espace/dossiers/:ref/devis/accepter', clientOnly, loadOwnRequest, postAcceptInvoice);

/** Téléchargement du devis / proforma ou de la facture acquittée en PDF. */
async function getInvoicePdf(req, res) {
  const invoice = await requests.getInvoice(req.request.id);
  if (!invoice || invoice.status === 'BROUILLON') {
    return res.status(404).send(require('../views/layout').layout({
      title: 'Document indisponible', locals: res.locals, path: req.path,
      body: require('../views/pages/public').errorPage({ status: 404, message: 'Ce devis / proforma ou cette facture n\u2019est pas encore disponible.' }),
    }));
  }
  const pdf = buildInvoicePdf({ request: req.request, invoice, settings: res.locals.settings });
  const prefix = invoice.status === 'PAYE' ? 'facture' : 'proforma';
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${prefix}-${invoice.number}.pdf"`);
  res.setHeader('Cache-Control', 'no-store');
  return res.send(pdf);
}
router.get('/dossiers/:ref/devis/pdf', clientOnly, loadOwnRequest, getInvoicePdf);
router.get('/mon-espace/dossiers/:ref/devis/pdf', clientOnly, loadOwnRequest, getInvoicePdf);

/* ------------------------------------------------------------------ */
/* Onglet 4 — Profil & Aide                                            */
/* ------------------------------------------------------------------ */
router.get('/profil', (req, res) => {
  page(req, res, 'Mon profil', views.profil({ user: req.user, csrfToken: req.csrfToken, settings: res.locals.settings, unreadCount: res.locals.unreadNotifications || 0 }));
});

/* ------------------------------------------------------------------ */
/* Centre de notifications mobiles & API temps réel                    */
/* ------------------------------------------------------------------ */
router.get('/notifications', requireAuth, async (req, res) => {
  const list = await notifier.listForUser(req.user, { limit: 40 });
  page(req, res, 'Notifications mobiles', views.notificationsPage({ user: req.user, list, csrfToken: req.csrfToken }));
});

router.post('/notifications/:id/lu', requireAuth, async (req, res) => {
  const id = Number.parseInt(req.params.id, 10) || 0;
  await notifier.markAsRead(id, req.user.id);
  const nextUrl = str(req.body.redirect_to, 160);
  if (nextUrl && nextUrl.startsWith('/') && !nextUrl.startsWith('//')) {
    return res.redirect(303, nextUrl);
  }
  return res.redirect(303, '/notifications');
});

router.post('/notifications/tout-lu', requireAuth, async (req, res) => {
  await notifier.markAllRead(req.user.id);
  req.flash('success', 'Toutes vos notifications sont marquées comme lues.');
  return res.redirect(303, '/notifications');
});

router.get('/api/notifications/non-lues', requireAuth, async (req, res) => {
  const unread = await notifier.listForUser(req.user, { limit: 15, unreadOnly: true });
  res.setHeader('Cache-Control', 'no-store, private');
  return res.json({
    count: unread.length,
    items: unread.map((n) => ({
      id: n.id,
      subject: n.subject,
      body: n.body,
      url: n.url,
      created_at: n.created_at,
    })),
  });
});

router.post('/profil/preferences', requireAuth, async (req, res) => {
  const phone = str(req.body.phone, 25);
  if (phone && !isPhone(phone)) {
    req.flash('error', 'Numéro de téléphone invalide (8 chiffres minimum).');
    return res.redirect(303, '/profil');
  }
  await run(
    `UPDATE users SET phone = ?, notif_email = ?, notif_whatsapp = ?, notif_sms = ?, notif_call = ?,
       default_reduced_mobility = ?, default_home_collection = ?, default_accessibility_notes = ? WHERE id = ?`,
    phone || null, bool(req.body.notif_email), bool(req.body.notif_whatsapp), bool(req.body.notif_sms), bool(req.body.notif_call),
    bool(req.body.default_reduced_mobility), bool(req.body.default_home_collection), str(req.body.default_accessibility_notes, 500) || null,
    req.user.id,
  );
  req.flash('success', 'Vos préférences de notification et d\u2019accessibilité sont enregistrées.');
  return res.redirect(303, '/profil');
});

/**
 * Téléchargement d'un document (client propriétaire ou équipe habilitée).
 * Le fichier est déchiffré en mémoire puis envoyé avec des en-têtes anti-cache.
 */
router.get('/documents/:id/telecharger', requireAuth, async (req, res) => {
  const doc = await one('SELECT * FROM documents WHERE id = ?', Number(req.params.id) || 0);
  const request = doc ? await one('SELECT * FROM requests WHERE id = ?', doc.request_id) : null;
  if (!doc || !requests.canAccess(req.user, request)) return res.status(404).type('text/plain; charset=utf-8').send('Document introuvable.');
  if (doc.purged_at || !doc.storage_key) return res.status(410).type('text/plain; charset=utf-8').send('Ce document a été détruit conformément à notre politique de conservation.');
  let content;
  try {
    content = await readDecrypted(doc);
  } catch {
    return res.status(500).type('text/plain; charset=utf-8').send('Le document est illisible ou a été altéré. L\u2019équipe technique a été prévenue.');
  }
  const asciiName = doc.original_name.normalize('NFD').replace(/[^\x20-\x7e]/g, '').replace(/["\\]/g, '_') || 'document';
  res.setHeader('Content-Type', doc.mime_type);
  res.setHeader('Content-Disposition', `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(doc.original_name)}`);
  res.setHeader('Cache-Control', 'no-store, private');
  return res.send(content);
});

module.exports = { router };
