/**
 * Routes publiques : accueil, services, fonctionnement, suivi, pages d'information.
 */
'use strict';

const express = require('express');
const { layout } = require('../views/layout');
const pages = require('../views/pages/public');
const requests = require('../services/requests');
const domain = require('../lib/domain');
const { str, isEmail } = require('../lib/validation');
const { rateLimit } = require('../middleware/security');

const router = express.Router();

/** Raccourci de rendu avec le gabarit commun. */
function page(req, res, title, body, opts = {}) {
  res.send(layout({ title, body, locals: res.locals, path: req.path, ...opts }));
}

async function renderHome(req, res) {
  let activeRequests = [];
  if (req.user) {
    const allItems = req.user.isStaff
      ? await requests.listForStaff(req.user, {})
      : await requests.listForUser(req.user.id);
    activeRequests = allItems.filter((r) => !['CLOTUREE', 'ANNULEE'].includes(r.status));
  }
  const services = await requests.listServices();
  page(req, res, 'Accueil', pages.home({ services, activeRequests, user: req.user, settings: res.locals.settings }));
}

router.get('/', renderHome);
router.get('/home', renderHome);

router.get('/services', async (req, res) => {
  const category = domain.CATEGORIES[req.query.categorie] ? req.query.categorie : '';
  const q = str(req.query.q, 80);
  const services = await requests.listServices();
  page(req, res, category ? `Services : ${domain.CATEGORIES[category].label}` : 'Services & tarifs',
    pages.services({ services, category, q, settings: res.locals.settings }),
    { description: 'Tarifs des démarches administratives en FCFA : honoraires, frais administratifs, délais et pièces requises.' });
});

router.get('/hors-ligne', (req, res) => {
  page(req, res, 'Hors ligne', pages.offline({ settings: res.locals.settings }));
});

router.get('/fonctionnement-securite', (req, res) => {
  page(req, res, 'Fonctionnement & sécurité', pages.fonctionnement({ settings: res.locals.settings }));
});

router.get('/suivi', (req, res) => {
  page(req, res, 'Suivre un dossier', pages.suivi({ values: { csrf: req.csrfToken } }));
});

router.post('/suivi', rateLimit({ key: 'suivi', max: 15, windowMs: 15 * 60 * 1000 }), async (req, res) => {
  const reference = str(req.body.reference, 20).toUpperCase();
  const email = str(req.body.email, 160).toLowerCase();
  const values = { reference, email, csrf: req.csrfToken };
  const request = reference && isEmail(email) ? await requests.getByReference(reference) : null;
  if (!request || request.contact_email.toLowerCase() !== email) {
    res.status(404);
    return page(req, res, 'Suivre un dossier', pages.suivi({ values, error: 'Aucun dossier ne correspond à ce code et à cette adresse e-mail. Vérifiez votre saisie ou appelez-nous.' }));
  }
  return page(req, res, `Suivi ${request.reference}`, pages.suivi({ values, result: request }));
});

router.get('/accessibilite', (req, res) => page(req, res, 'Accessibilité', pages.accessibilite({ settings: res.locals.settings })));
router.get('/confidentialite', (req, res) => page(req, res, 'Politique de confidentialité', pages.confidentialite({ settings: res.locals.settings })));

module.exports = { router, page };
