/**
 * Middlewares de sécurité transverses :
 * - en-têtes HTTP (CSP stricte sans script inline, anti-clickjacking, etc.)
 * - sessions serveur (jeton opaque, empreinte stockée en base)
 * - protection CSRF (jeton lié à la session ou cookie « double-submit » pour les visiteurs)
 * - vérification de l'origine des requêtes POST
 * - messages flash signés
 * - limitation de débit en mémoire (alternative accessible au CAPTCHA)
 */
'use strict';

const config = require('../config');
const { one, run, now } = require('../db/database');
const { randomToken, sha256, safeEqual } = require('../lib/security');
const { parseCookies, setCookie, clearCookie, sign, unsign } = require('../lib/cookies');
const { STAFF_ROLES } = require('../lib/domain');

const SESSION_COOKIE = 'mandato_sid';
const CSRF_COOKIE = 'mandato_csrf';
const FLASH_COOKIE = 'mandato_flash';

/* ------------------------------------------------------------------ */
/* En-têtes de sécurité                                                */
/* ------------------------------------------------------------------ */
function securityHeaders(req, res, next) {
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "manifest-src 'self'",
    "worker-src 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "object-src 'none'",
  ].join('; '));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  if (config.isProduction) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
}

/* ------------------------------------------------------------------ */
/* Sessions                                                            */
/* ------------------------------------------------------------------ */
async function sessionMiddleware(req, res, next) {
  req.cookies = parseCookies(req.headers.cookie);
  req.user = null;
  req.session = null;
  const token = req.cookies[SESSION_COOKIE];
  if (token) {
    const row = await one(
      `SELECT s.token_hash, s.csrf_token, s.expires_at,
              u.id, u.email, u.full_name, u.phone, u.role,
              u.notif_email, u.notif_whatsapp, u.notif_sms, u.notif_call,
              u.default_reduced_mobility, u.default_home_collection, u.default_accessibility_notes
         FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = ? AND u.is_active = 1`, sha256(token),
    );
    if (row && row.expires_at > now()) {
      req.session = { tokenHash: row.token_hash, csrfToken: row.csrf_token };
      req.user = {
        id: row.id, email: row.email, full_name: row.full_name, phone: row.phone, role: row.role,
        notif_email: row.notif_email, notif_whatsapp: row.notif_whatsapp, notif_sms: row.notif_sms, notif_call: row.notif_call,
        default_reduced_mobility: row.default_reduced_mobility, default_home_collection: row.default_home_collection,
        default_accessibility_notes: row.default_accessibility_notes,
      };
      req.user.isStaff = STAFF_ROLES.includes(row.role);
    } else {
      if (row) await run('DELETE FROM sessions WHERE token_hash = ?', row.token_hash);
      clearCookie(res, SESSION_COOKIE);
    }
  }
  res.locals.user = req.user;
  next();
}

/** Ouvre une session (régénération systématique du jeton : protection contre la fixation). */
async function startSession(req, res, user) {
  if (req.session) await run('DELETE FROM sessions WHERE token_hash = ?', req.session.tokenHash);
  const token = randomToken(32);
  const csrf = randomToken(24);
  const expires = new Date(Date.now() + config.sessionTtlMs).toISOString();
  await run('INSERT INTO sessions (token_hash, user_id, csrf_token, expires_at) VALUES (?, ?, ?, ?)', sha256(token), user.id, csrf, expires);
  await run('UPDATE users SET last_login_at = ? WHERE id = ?', now(), user.id);
  await run('DELETE FROM sessions WHERE expires_at < ?', now()); // ménage opportuniste
  setCookie(res, SESSION_COOKIE, token, { maxAgeMs: config.sessionTtlMs });
}

async function endSession(req, res) {
  if (req.session) await run('DELETE FROM sessions WHERE token_hash = ?', req.session.tokenHash);
  clearCookie(res, SESSION_COOKIE);
}

/* ------------------------------------------------------------------ */
/* CSRF                                                                */
/* ------------------------------------------------------------------ */
function csrfToken(req, res, next) {
  if (req.session) {
    req.csrfToken = req.session.csrfToken;
  } else {
    let t = req.cookies[CSRF_COOKIE];
    if (!t || t.length < 20) {
      t = randomToken(24);
      setCookie(res, CSRF_COOKIE, t, { sameSite: 'Lax', maxAgeMs: config.sessionTtlMs });
    }
    req.csrfToken = t;
  }
  res.locals.csrfToken = req.csrfToken;
  next();
}

function isMultipart(req) {
  return (req.headers['content-type'] || '').startsWith('multipart/form-data');
}

/** Contrôle d'origine (compatible reverse-proxy Vercel) + jeton CSRF ; les formulaires multipart sont vérifiés après analyse (voir upload.js). */
function csrfProtection(req, res, next) {
  if (req.method !== 'POST') return next();
  const origin = req.headers.origin;
  if (origin && origin !== 'null') {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      const expectedHosts = [req.headers['x-forwarded-host'], req.headers.host]
        .filter(Boolean)
        .flatMap((h) => String(h).split(','))
        .map((h) => h.trim().toLowerCase());
      if (!expectedHosts.includes(originHost)) return forbidden(req, res);
    } catch { return forbidden(req, res); }
  }
  if (isMultipart(req)) return next();
  return verifyCsrf(req, res, next);
}

function verifyCsrf(req, res, next) {
  const raw = req.body && req.body._csrf;
  const sent = Array.isArray(raw) ? raw[0] : raw;
  if (!safeEqual(String(sent || ''), req.csrfToken)) return forbidden(req, res);
  return next();
}

function forbidden(req, res) {
  if (req.path === '/deconnexion' && !req.user) {
    if (req.flash) req.flash('info', 'Vous êtes déjà déconnecté.');
    return res.redirect(303, '/');
  }
  const msg = 'Votre session a expiré ou le formulaire n\u2019est plus à jour. Actualisez la page puis réessayez.';
  if ((req.headers.accept || '').includes('application/json')) {
    return res.status(403).json({ error: msg });
  }
  const { layout } = require('../views/layout');
  const { html } = require('../views/html');
  const backPath = req.originalUrl && req.originalUrl.startsWith('/') ? req.originalUrl : '/';
  return res.status(403).send(layout({
    title: 'Session expirée',
    locals: res.locals,
    path: req.path,
    body: html`<div class="container section narrow center">
      <h1>Session expirée ou formulaire obsolète</h1>
      <p class="lead">${msg}</p>
      <div class="actions center">
        <a class="btn btn--primary" href="${backPath}">Revenir et actualiser</a>
        <a class="btn btn--secondary" href="/connexion">Se connecter</a>
        <a class="btn btn--ghost" href="/">Accueil</a>
      </div>
    </div>`,
  }));
}

/* ------------------------------------------------------------------ */
/* Messages flash (cookie signé à usage unique)                         */
/* ------------------------------------------------------------------ */
function flashMiddleware(req, res, next) {
  const rawFlash = req.cookies[FLASH_COOKIE];
  res.locals.flash = null;
  if (rawFlash) {
    const value = unsign(rawFlash);
    if (value) {
      try { res.locals.flash = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')); } catch { /* ignoré */ }
    }
    clearCookie(res, FLASH_COOKIE);
  }
  /** req.flash('success' | 'error' | 'info', message, extra?) */
  req.flash = (type, message, extra = {}) => {
    const payload = Buffer.from(JSON.stringify({ type, message, ...extra })).toString('base64url');
    setCookie(res, FLASH_COOKIE, sign(payload), { maxAgeMs: 60_000 });
  };
  next();
}

/* ------------------------------------------------------------------ */
/* Limitation de débit (fenêtre fixe, en mémoire)                       */
/* ------------------------------------------------------------------ */
const buckets = new Map();
function rateLimit({ key, max, windowMs, message }) {
  return (req, res, next) => {
    if (req.method !== 'POST') return next();
    const id = `${key}:${req.ip}`;
    const t = Date.now();
    let b = buckets.get(id);
    if (!b || b.reset < t) { b = { count: 0, reset: t + windowMs }; buckets.set(id, b); }
    b.count += 1;
    if (b.count > max) {
      res.setHeader('Retry-After', Math.ceil((b.reset - t) / 1000));
      return res.status(429).type('text/plain; charset=utf-8')
        .send(message || 'Trop de tentatives. Merci de patienter quelques minutes avant de réessayer, ou appelez-nous.');
    }
    return next();
  };
}
function clearRateLimits() {
  if (process.env.NODE_ENV === 'test') buckets.clear();
}
setInterval(() => {
  const t = Date.now();
  for (const [k, b] of buckets) if (b.reset < t) buckets.delete(k);
}, 60_000).unref();

/* ------------------------------------------------------------------ */
/* Autorisations                                                       */
/* ------------------------------------------------------------------ */
function requireAuth(req, res, next) {
  if (req.user) return next();
  const target = encodeURIComponent(req.originalUrl);
  return res.redirect(`/connexion?retour=${target}`);
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return requireAuth(req, res, next);
    if (!roles.includes(req.user.role)) {
      return res.status(403).type('text/plain; charset=utf-8').send('Accès refusé : cette page est réservée à un autre profil.');
    }
    return next();
  };
}

module.exports = {
  securityHeaders, sessionMiddleware, startSession, endSession,
  csrfToken, csrfProtection, verifyCsrf, flashMiddleware, rateLimit, clearRateLimits, requireAuth, requireRole,
};
