/**
 * Point d'entrée de l'application Mandato.
 * Express 5 + SQLite natif (local) ou PostgreSQL + Storage privé Supabase (Vercel).
 */
'use strict';

const path = require('node:path');
const express = require('express');
const config = require('./src/config');
const { migrate, one } = require('./src/db/database');
const security = require('./src/middleware/security');
const { getSiteSettings } = require('./src/services/settings');
const notifier = require('./src/services/notifier');
const { layout } = require('./src/views/layout');
const { errorPage } = require('./src/views/pages/public');

let readyPromise = null;
/** Initialise le schéma (et charge les données de démo si la base est vide) une seule fois par instance. */
function ensureReady() {
  if (!readyPromise) {
    readyPromise = (async () => {
      await migrate();
      if (!(await one('SELECT 1 FROM services LIMIT 1'))) {
        await require('./src/db/seed').seed();
        console.log('Base vide : données de démonstration chargées.');
      }
    })().catch((err) => {
      console.error('[ensureReady] Échec initialisation :', err);
      readyPromise = null;
      throw err;
    });
  }
  return readyPromise;
}

const app = express();
app.disable('x-powered-by');
if (config.isProduction || config.isVercel) app.set('trust proxy', 1);

// --- Ressources statiques
app.use(express.static(path.join(__dirname, 'public'), {
  maxAge: config.isProduction ? '7d' : 0,
  setHeaders: (res) => res.setHeader('X-Content-Type-Options', 'nosniff'),
}));

app.get('/favicon.ico', (req, res) => res.redirect(301, '/images/logo-mark.png'));

// --- Initialisation base (sans bloquer les fichiers statiques)
app.use(async (req, res, next) => {
  await ensureReady();
  res.locals.settings = await getSiteSettings();
  next();
});

// --- Chaîne de sécurité
app.use(security.securityHeaders);
app.use(express.urlencoded({ extended: false, limit: '100kb', parameterLimit: 200 }));
app.use(security.sessionMiddleware);
app.use(security.csrfToken);
app.use(security.flashMiddleware);
app.use(security.csrfProtection);
app.use(async (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, private');
  if (req.user) {
    res.locals.unreadNotifications = await notifier.countUnreadForUser(req.user);
  } else {
    res.locals.unreadNotifications = 0;
  }
  next();
});

app.get('/api/csrf', (req, res) => {
  res.json({ csrfToken: req.csrfToken });
});

// --- Routes
app.use(require('./src/routes/public').router);
app.use(require('./src/routes/demande').router);
app.use(require('./src/routes/auth').router);
app.use(require('./src/routes/espace').router);
app.use(require('./src/routes/admin').router);

// --- 404
app.use((req, res) => {
  res.status(404).send(layout({ title: 'Page introuvable', locals: res.locals, path: req.path,
    body: errorPage({ status: 404, message: 'La page demandée n\u2019existe pas ou a été déplacée.' }) }));
});

// --- Gestionnaire d'erreurs : aucun détail technique exposé à l'utilisateur
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error('[erreur]', err);
  if (res.headersSent) return;
  res.status(err.status && err.status < 500 ? err.status : 500).send(layout({
    title: 'Erreur', locals: res.locals, path: req.path,
    body: errorPage({ status: 500, message: 'Un problème technique nous empêche d\u2019afficher cette page. Réessayez dans un instant ou appelez-nous.' }),
  }));
});

if (require.main === module) {
  ensureReady()
    .then(() => {
      app.listen(config.port, () => {
        console.log(`${config.appName} démarré : http://localhost:${config.port}`);
      });
    })
    .catch((err) => {
      console.error('Échec du démarrage :', err);
      process.exit(1);
    });
}

module.exports = app;
module.exports.ensureReady = ensureReady;
