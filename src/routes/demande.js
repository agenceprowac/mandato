/**
 * Routes du formulaire de demande multi-étapes.
 */
'use strict';

const express = require('express');
const { one, run } = require('../db/database');
const { page } = require('./public');
const views = require('../views/pages/demande');
const requests = require('../services/requests');
const { validateRequestForm } = require('../lib/validation');
const { hashPassword } = require('../lib/security');
const { parseUpload } = require('../middleware/upload');
const { rateLimit, startSession } = require('../middleware/security');

const router = express.Router();

const FILE_FIELDS = [
  { name: 'piece_identite', maxCount: 2 },
  { name: 'justificatifs', maxCount: 6 },
];
const FIELD_TO_CATEGORY = { piece_identite: 'PIECE_IDENTITE', justificatifs: 'JUSTIFICATIF' };

async function renderForm(req, res, { values = {}, errors = {}, uploadNotice } = {}) {
  const services = await requests.listServices();
  page(req, res, Object.keys(errors).length ? 'Erreur — Faire une demande' : 'Nouvelle démarche', views.demandeForm({
    services, values, errors, user: req.user, csrfToken: req.csrfToken, uploadNotice, settings: res.locals.settings,
  }));
}

async function getDemande(req, res) {
  const values = {};
  if (req.query.service) {
    const s = await one('SELECT id FROM services WHERE slug = ? AND is_active = 1', String(req.query.service));
    if (s) values.service_id = s.id;
  }
  await renderForm(req, res, { values });
}

router.get('/demande', getDemande);
router.get('/nouvelle-demande', getDemande);

const postDemandeHandlers = [
  rateLimit({ key: 'demande', max: 10, windowMs: 60 * 60 * 1000 }),
  parseUpload(FILE_FIELDS),
  async (req, res, next) => {
    try {
      // Pot de miel : un robot remplit le champ caché ; on simule un succès sans rien enregistrer
      if (req.body.website) return res.redirect(303, '/');

      const { data, errors } = await validateRequestForm(req.body, {
        serviceExists: async (id) => Boolean(await one('SELECT 1 FROM services WHERE id = ? AND is_active = 1', id)),
      });
      const files = (req.uploadedFiles || []).map((f) => ({ ...f, category: FIELD_TO_CATEGORY[f.field] || 'JUSTIFICATIF' }));

      if (req.uploadError) errors.files = req.uploadError;
      else if (data.delivery_mode === 'UPLOAD' && files.length === 0) {
        errors.files = 'Ajoutez au moins un document, ou choisissez la collecte physique.';
      }

      // Création de compte facultative
      if (data.create_account && !req.user && !errors.contact_email) {
        if (await one('SELECT 1 FROM users WHERE LOWER(email) = LOWER(?)', data.contact_email)) {
          errors.contact_email = 'Un compte existe déjà avec cette adresse : connectez-vous avant d\u2019envoyer votre demande, ou décochez la création d\u2019espace.';
        }
      }

      if (Object.keys(errors).length) {
        res.status(422);
        const { password, password_confirm: pc, ...safeValues } = data;
        void password; void pc;
        return await renderForm(req, res, {
          values: safeValues, errors,
          uploadNotice: files.length ? 'Pour votre sécurité, les fichiers ne sont pas conservés en cas d\u2019erreur : merci de les sélectionner à nouveau.' : null,
        });
      }

      let userId = req.user && !req.user.isStaff ? req.user.id : null;
      let accountCreated = Boolean(userId);
      if (!req.user && data.create_account) {
        const resUser = await run('INSERT INTO users (email, password_hash, full_name, phone, role) VALUES (?, ?, ?, ?, ?)',
          data.contact_email, hashPassword(data.password), data.contact_name, data.contact_phone,
          data.beneficiary_type === 'PROCHE' ? 'aidant' : 'client');
        userId = resUser.lastInsertRowid;
        await startSession(req, res, { id: userId });
        accountCreated = true;
      }

      const request = await requests.createRequest(data, data.delivery_mode === 'UPLOAD' ? files : [], userId);
      req.flash('success', 'Demande envoyée avec succès.', { reference: request.reference, accountCreated });
      return res.redirect(303, '/nouvelle-demande/confirmation');
    } catch (err) {
      return next(err);
    }
  },
];

router.post('/demande', ...postDemandeHandlers);
router.post('/nouvelle-demande', ...postDemandeHandlers);

async function getConfirmation(req, res) {
  const flash = res.locals.flash;
  const request = flash && flash.reference ? await requests.getByReference(flash.reference) : null;
  if (!request) return res.redirect('/suivi');
  res.locals.flash = null;
  return page(req, res, `Demande ${request.reference} enregistrée`, views.confirmation({ request, accountCreated: flash.accountCreated }));
}

router.get('/demande/confirmation', getConfirmation);
router.get('/nouvelle-demande/confirmation', getConfirmation);

module.exports = { router };
