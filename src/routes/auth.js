/**
 * Routes d'authentification : connexion, inscription, déconnexion.
 */
'use strict';

const express = require('express');
const { one, run } = require('../db/database');
const { page } = require('./public');
const views = require('../views/pages/auth');
const { verifyPassword, hashPassword, DUMMY_HASH } = require('../lib/security');
const { validateRegister, str } = require('../lib/validation');
const { startSession, endSession, rateLimit } = require('../middleware/security');

const router = express.Router();

/** N'accepte qu'un chemin interne comme destination de retour (anti « open redirect »). */
function safeReturn(value, fallback) {
  const v = String(value || '');
  return v.startsWith('/') && !v.startsWith('//') && !v.startsWith('/\\') ? v : fallback;
}

function homeFor(user) { return ['agent', 'admin'].includes(user.role) ? '/agent' : '/dossiers'; }

router.get('/connexion', (req, res) => {
  if (req.user) return res.redirect(homeFor(req.user));
  return page(req, res, 'Se connecter', views.login({ retour: safeReturn(req.query.retour, ''), csrfToken: req.csrfToken }));
});

router.post('/connexion', rateLimit({ key: 'login', max: 10, windowMs: 15 * 60 * 1000 }), async (req, res) => {
  const email = str(req.body.email, 160).toLowerCase();
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  const user = await one('SELECT * FROM users WHERE LOWER(email) = LOWER(?) AND is_active = 1', email);
  const ok = verifyPassword(password, user ? user.password_hash : DUMMY_HASH) && Boolean(user);
  if (!ok) {
    res.status(401);
    return page(req, res, 'Erreur — Se connecter', views.login({
      values: { email }, retour: safeReturn(req.body.retour, ''), csrfToken: req.csrfToken,
      error: 'Adresse e-mail ou mot de passe incorrect.',
    }));
  }
  await startSession(req, res, user);
  req.flash('success', `Bienvenue, ${user.full_name}.`);
  return res.redirect(303, safeReturn(req.body.retour, homeFor(user)));
});

router.get('/inscription', (req, res) => {
  if (req.user) return res.redirect(homeFor(req.user));
  return page(req, res, 'Créer mon espace client', views.register({ csrfToken: req.csrfToken }));
});

router.post('/inscription', rateLimit({ key: 'register', max: 5, windowMs: 60 * 60 * 1000 }), async (req, res) => {
  const { data, errors } = validateRegister(req.body);
  if (!errors.email && (await one('SELECT 1 FROM users WHERE LOWER(email) = LOWER(?)', data.email))) {
    errors.email = 'Un compte existe déjà avec cette adresse. Connectez-vous ou appelez-nous si vous avez oublié votre mot de passe.';
  }
  if (Object.keys(errors).length) {
    res.status(422);
    return page(req, res, 'Erreur — Créer mon espace client', views.register({
      values: { full_name: data.full_name, email: data.email, phone: data.phone, role: data.role }, errors, csrfToken: req.csrfToken,
    }));
  }
  const resInsert = await run('INSERT INTO users (email, password_hash, full_name, phone, role) VALUES (?, ?, ?, ?, ?)',
    data.email, hashPassword(data.password), data.full_name, data.phone || null, data.role);
  await startSession(req, res, { id: resInsert.lastInsertRowid });
  req.flash('success', 'Votre espace client est créé. Vous pouvez maintenant faire une demande ou rattacher un dossier existant.');
  return res.redirect(303, '/dossiers');
});

router.post('/deconnexion', async (req, res) => {
  await endSession(req, res);
  res.setHeader('Clear-Site-Data', '"cache"');
  req.flash('info', 'Vous êtes déconnecté. À bientôt !');
  res.redirect(303, '/');
});

module.exports = { router };
