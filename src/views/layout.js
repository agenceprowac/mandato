/**
 * Gabarit principal : structure sémantique (header/nav/main/footer), lien
 * d'évitement, barre d'outils d'accessibilité (taille du texte, contraste),
 * messages flash annoncés aux lecteurs d'écran.
 */
'use strict';

const { html, raw } = require('./html');
const { icon } = require('./components');
const config = require('../config');
const { DEFAULT_SETTINGS } = require('../services/settings');

const NAV = [
  { href: '/', label: 'Accueil' },
  { href: '/services', label: 'Services & tarifs' },
  { href: '/fonctionnement-securite', label: 'Fonctionnement & sécurité' },
  { href: '/suivi', label: 'Suivre un dossier' },
];

function isCurrent(currentPath, href) {
  if (href === '/') return currentPath === '/' || currentPath === '/home';
  return currentPath === href || currentPath.startsWith(`${href}/`);
}

function bottomTabActive(currentPath, tab) {
  if (tab === 'home') return currentPath === '/' || currentPath === '/home';
  if (tab === 'services') return currentPath === '/services' || currentPath.startsWith('/services/');
  if (tab === 'dossiers') {
    return ['/dossiers', '/mon-espace', '/nouvelle-demande', '/demande', '/suivi', '/agent', '/admin']
      .some((p) => currentPath === p || currentPath.startsWith(`${p}/`));
  }
  if (tab === 'profil') {
    return ['/profil', '/connexion', '/inscription', '/fonctionnement-securite', '/accessibilite', '/confidentialite']
      .some((p) => currentPath === p || currentPath.startsWith(`${p}/`));
  }
  return false;
}

function flashBlock(flash) {
  if (!flash || !flash.message) return '';
  const isError = flash.type === 'error';
  return html`<div class="flash flash--${flash.type}" ${raw(isError ? 'role="alert"' : 'role="status"')} tabindex="-1" data-autofocus>
    ${icon(isError ? 'alert' : flash.type === 'success' ? 'check' : 'info')}
    <p>${flash.message}</p>
  </div>`;
}

function notifPill(count) {
  const n = Number(count) || 0;
  return html`<span class="notif-badge" data-notif-badge${n > 0 ? '' : raw(' hidden')}>${n > 99 ? '99+' : n}</span>`;
}

function accountLinks(user, csrfToken, currentPath, unreadCount = 0) {
  if (!user) {
    return html`<a class="btn btn--ghost btn--sm" href="/connexion"${isCurrent(currentPath, '/connexion') ? raw(' aria-current="page"') : ''}>${icon('user', { size: 20 })} Se connecter</a>`;
  }
  const space = user.isStaff
    ? html`<a class="btn btn--ghost btn--sm" href="/agent"${isCurrent(currentPath, '/agent') || isCurrent(currentPath, '/admin') ? raw(' aria-current="page"') : ''}>${icon('users', { size: 20 })} Missions & Admin</a>`
    : html`<a class="btn btn--ghost btn--sm" href="/dossiers"${isCurrent(currentPath, '/dossiers') || isCurrent(currentPath, '/mon-espace') ? raw(' aria-current="page"') : ''}>${icon('folder', { size: 20 })} Mes dossiers</a>`;
  return html`${space}
    <a class="btn btn--ghost btn--sm notif-link" href="/notifications"${isCurrent(currentPath, '/notifications') ? raw(' aria-current="page"') : ''} aria-label="Notifications${unreadCount ? ` (${unreadCount} non lue(s))` : ''}">${icon('bell', { size: 20 })} Alertes ${notifPill(unreadCount)}</a>
    <a class="btn btn--ghost btn--sm" href="/profil"${isCurrent(currentPath, '/profil') ? raw(' aria-current="page"') : ''}>${icon('user', { size: 20 })} Profil</a>`;
}

/**
 * @param {object} opts
 * @param {string} opts.title Titre de la page (unique et descriptif)
 * @param {*} opts.body Contenu HTML sûr
 * @param {object} opts.locals res.locals (user, flash, csrfToken)
 * @param {string} opts.path Chemin courant (navigation active)
 * @param {string} [opts.description]
 */
function layout({ title, body, locals = {}, path = '/', description, wide = false }) {
  const { user, flash, csrfToken, unreadNotifications = 0 } = locals;
  const site = locals.settings || DEFAULT_SETTINGS;
  return html`<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>${title} — ${config.appName}</title>
  <meta name="description" content="${description || 'Mandato, conciergerie administrative accessible : nous effectuons vos démarches à votre place, en toute sécurité, grâce à un mandat de représentation.'}">
  <meta name="theme-color" content="#0a192f">
  <meta name="mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-title" content="${config.appName}">
  <link rel="manifest" href="/manifest.webmanifest">
  <link rel="icon" href="/images/logo-mark.png" type="image/png">
  <link rel="apple-touch-icon" href="/images/logo-mark.png">
  <link rel="stylesheet" href="/css/app.css">
  <script src="/js/prefs.js"></script>
  <script src="/js/app.js" defer></script>
</head>
<body data-authenticated="${user ? '1' : '0'}">
  <a class="skip-link" href="#contenu">Aller au contenu principal</a>

  <div class="a11y-bar" role="region" aria-label="Assistance téléphonique">
    <div class="container container--header a11y-bar__inner">
      <a class="a11y-bar__phone" href="tel:${site.contact_phone.replace(/\s/g, '')}">${icon('phone', { size: 18 })} Besoin d\u2019aide ? ${site.contact_phone}</a>
    </div>
  </div>

  <header class="site-header">
    <div class="container container--header site-header__inner">
      <a class="brand" href="/" aria-label="${config.appName}, retour à l\u2019accueil">
        <img class="brand__img" src="/images/logo-mark.png" alt="" width="44" height="44">
        <span class="brand__text"><span class="brand__name">${config.appName}</span><span class="brand__tagline">Conciergerie administrative</span></span>
      </a>
      <div class="header-mobile-actions">
        ${user ? html`<a class="btn btn--ghost btn--sm notif-link" href="/notifications" title="Notifications" aria-label="Notifications${unreadNotifications ? ` (${unreadNotifications} non lue(s))` : ''}">${icon('bell', { size: 20 })}${notifPill(unreadNotifications)}</a>` : ''}
        ${user && user.isStaff ? html`<a class="btn btn--ghost btn--sm" href="/agent" title="Mode agent terrain" aria-label="Mode agent terrain">${icon('mapPin', { size: 20 })}<span class="mobile-sr-only"> Agent</span></a>` : ''}
        <a class="btn btn--secondary btn--sm header-call" href="tel:${site.contact_phone.replace(/\s/g, '')}" title="Appeler l\u2019assistance" aria-label="Appeler l\u2019assistance au ${site.contact_phone}">${icon('phone', { size: 20 })}<span class="mobile-sr-only"> Appeler</span></a>
      </div>
      <nav id="menu-principal" class="site-nav" aria-label="Navigation principale">
        <ul class="site-nav__list">
          ${NAV.map((item) => html`<li><a href="${item.href}"${isCurrent(path, item.href) ? raw(' aria-current="page"') : ''}>${item.label}</a></li>`)}
        </ul>
        <div class="site-nav__actions">
          ${accountLinks(user, csrfToken, path, unreadNotifications)}
          <a class="btn btn--primary btn--sm" href="/nouvelle-demande">Nouvelle démarche</a>
        </div>
      </nav>
    </div>
  </header>

  <div class="network-banner" data-network-banner role="status" aria-live="polite" hidden>
    <div class="container network-banner__inner">
      ${icon('info', { size: 20 })}
      <span data-network-text></span>
    </div>
  </div>
  <aside class="install-banner" data-install-banner role="region" aria-label="Installer l\u2019application mobile" hidden>
    <div class="container install-banner__inner">
      <img class="install-banner__icon" src="/images/logo-mark.png" alt="" width="40" height="40">
      <div class="install-banner__text">
        <p class="install-banner__title">Installer Mandato sur votre téléphone</p>
        <p class="install-banner__hint" data-install-hint>Ajoutez l\u2019application pour accéder plus vite à vos dossiers.</p>
      </div>
      <div class="install-banner__actions">
        <button type="button" class="btn btn--primary btn--sm" data-install-trigger hidden>Installer</button>
        <button type="button" class="btn btn--ghost btn--sm" data-install-dismiss>Plus tard</button>
      </div>
    </div>
  </aside>
  <div class="notif-toast-region" data-notif-toast-region role="status" aria-live="polite" aria-atomic="true"></div>

  <main id="contenu" tabindex="-1" class="${wide ? 'main main--wide' : 'main'}">
    ${flash ? html`<div class="container">${flashBlock(flash)}</div>` : ''}
    ${body}
  </main>

  <footer class="site-footer">
    <div class="container site-footer__grid">
      <div>
        <p class="site-footer__brand">${config.appName}</p>
        <p>Conciergerie administrative pour les personnes actives, les personnes en situation de handicap, à mobilité réduite et leurs aidants.</p>
      </div>
      <div>
        <h2 class="site-footer__title">Nous contacter</h2>
        <ul class="list-plain">
          <li><a href="tel:${site.contact_phone.replace(/\s/g, '')}">Téléphone : ${site.contact_phone}</a></li>
          <li><a href="https://wa.me/${site.contact_whatsapp.replace(/\D/g, '')}">WhatsApp : ${site.contact_whatsapp}</a></li>
          <li><a href="mailto:${site.contact_email}">${site.contact_email}</a></li>
          <li>${site.opening_hours}</li>
        </ul>
      </div>
      <div>
        <h2 class="site-footer__title">Informations</h2>
        <ul class="list-plain">
          <li><a href="/fonctionnement-securite">Mandat & sécurité des données</a></li>
          <li><a href="/confidentialite">Politique de confidentialité</a></li>
          <li><a href="/accessibilite">Accessibilité : conforme WCAG 2.1 AA</a></li>
        </ul>
      </div>
    </div>
    <p class="container site-footer__legal">© ${new Date().getFullYear()} ${config.appName}. Toutes les pièces sont chiffrées. Aucun CAPTCHA, aucune publicité, aucun traceur.</p>
  </footer>

  <nav class="bottom-nav" aria-label="Navigation mobile principale">
    <a class="bottom-nav__item" href="/"${bottomTabActive(path, 'home') ? raw(' aria-current="page"') : ''}>
      ${icon('home', { size: 24 })}
      <span>Accueil</span>
    </a>
    <a class="bottom-nav__item" href="/services"${bottomTabActive(path, 'services') ? raw(' aria-current="page"') : ''}>
      ${icon('grid', { size: 24 })}
      <span>Services</span>
    </a>
    <a class="bottom-nav__item" href="${user && user.isStaff ? '/agent' : '/dossiers'}"${bottomTabActive(path, 'dossiers') ? raw(' aria-current="page"') : ''}>
      ${icon(user && user.isStaff ? 'mapPin' : 'folder', { size: 24 })}
      <span>${user && user.isStaff ? 'Missions' : 'Dossiers'}</span>
    </a>
    <a class="bottom-nav__item" href="/profil"${bottomTabActive(path, 'profil') ? raw(' aria-current="page"') : ''}>
      ${icon('user', { size: 24 })}
      <span>Profil & Aide</span>
    </a>
  </nav>
</body>
</html>`.toString();
}

module.exports = { layout };
