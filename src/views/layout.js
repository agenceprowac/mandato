/**
 * Gabarit principal : structure sémantique (header/nav/main/footer), lien
 * d'évitement, barre d'outils d'accessibilité (taille du texte, contraste),
 * messages flash annoncés aux lecteurs d'écran.
 */
'use strict';

const { html, raw } = require('./html');
const { icon, csrfField } = require('./components');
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
    <a class="btn btn--ghost btn--sm" href="/profil"${isCurrent(currentPath, '/profil') ? raw(' aria-current="page"') : ''}>${icon('user', { size: 20 })} Profil</a>
    <form method="post" action="/deconnexion" class="inline-form">
      ${csrfField(csrfToken)}
      <button type="submit" class="btn btn--ghost btn--sm header-logout-btn" title="Se déconnecter" aria-label="Se déconnecter">${icon('logout', { size: 20 })}<span class="sr-only">Se déconnecter</span></button>
    </form>`;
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

  <div class="site-top-bar">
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
        <button type="button" class="btn btn--ghost btn--sm header-icon-btn" data-mobile-search-toggle aria-expanded="false" aria-controls="mobile-search-drawer" title="Rechercher un service" aria-label="Rechercher un service">${icon('search', { size: 20 })}<span class="mobile-sr-only"> Rechercher</span></button>
        <a class="btn btn--ghost btn--sm header-icon-btn" href="/suivi" title="Suivre un dossier" aria-label="Suivre un dossier">${icon('fileSearch', { size: 20 })}<span class="mobile-sr-only"> Suivi</span></a>
        ${user ? html`<a class="btn btn--ghost btn--sm header-icon-btn notif-link" href="/notifications" title="Notifications" aria-label="Notifications${unreadNotifications ? ` (${unreadNotifications} non lue(s))` : ''}">${icon('bell', { size: 20 })}${notifPill(unreadNotifications)}</a>` : ''}
        <button type="button" class="btn btn--ghost btn--sm header-icon-btn" data-help-open title="Aide et assistance" aria-label="Aide et assistance">${icon('help', { size: 20 })}<span class="mobile-sr-only"> Aide</span></button>
        <a class="btn btn--secondary btn--sm header-icon-btn header-call" href="tel:${site.contact_phone.replace(/\s/g, '')}" title="Appeler l\u2019assistance" aria-label="Appeler l\u2019assistance au ${site.contact_phone}">${icon('phone', { size: 20 })}<span class="mobile-sr-only"> Appeler</span></a>
        ${user ? html`<form method="post" action="/deconnexion" class="inline-form">
          ${csrfField(csrfToken)}
          <button type="submit" class="btn btn--ghost btn--sm header-icon-btn header-logout-btn" title="Se déconnecter" aria-label="Se déconnecter">${icon('logout', { size: 20 })}<span class="sr-only">Se déconnecter</span></button>
        </form>` : ''}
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
    <div class="mobile-search-drawer" id="mobile-search-drawer" data-mobile-search-drawer hidden>
      <div class="container">
        <form method="get" action="/services" class="mobile-search-drawer__form" role="search" aria-label="Recherche rapide de service">
          <label class="sr-only" for="mobile-header-q">Rechercher une démarche</label>
          <input class="input" id="mobile-header-q" name="q" type="search" placeholder="Rechercher un service (naissance, légalisation…)" autocomplete="off">
          <button type="submit" class="btn btn--primary btn--sm" aria-label="Lancer la recherche">${icon('search', { size: 18 })}</button>
          <button type="button" class="btn btn--ghost btn--sm" data-mobile-search-close aria-label="Fermer la recherche">${icon('x', { size: 18 })}</button>
        </form>
        <p class="small muted mobile-search-drawer__sub">Vous avez un code de suivi (ex. REQ-2026-K7P4) ? <a href="/suivi">Suivre un dossier</a></p>
      </div>
    </div>
  </header>
  </div>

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
      <span>Profil</span>
    </a>
  </nav>

  <!-- Popup d'aide & assistance directe (accessible depuis l'icône d'aide en en-tête) -->
  <dialog class="mandato-dialog" data-help-dialog aria-labelledby="help-dialog-title">
    <div class="mandato-dialog__inner">
      <div class="mandato-dialog__head">
        <h2 id="help-dialog-title" class="h3">${icon('help')} Aide & assistance</h2>
        <button type="button" class="btn btn--ghost btn--sm" data-dialog-close aria-label="Fermer la fenêtre d\u2019aide">${icon('x', { size: 20 })}</button>
      </div>
      <section class="mandato-dialog__section" aria-labelledby="help-support-title">
        <h3 id="help-support-title" class="h4">${icon('phone', { size: 18 })} Assistance directe</h3>
        <p class="small">Un conseiller Mandato vous accompagne par téléphone ou WhatsApp (${site.opening_hours}).</p>
        <div class="actions">
          <a class="btn btn--primary btn--sm" href="tel:${site.contact_phone.replace(/\s/g, '')}">${icon('phone', { size: 18 })} Appeler le ${site.contact_phone}</a>
          <a class="btn btn--secondary btn--sm" href="https://wa.me/${site.contact_whatsapp.replace(/\D/g, '')}">WhatsApp (${site.contact_whatsapp})</a>
          <a class="btn btn--ghost btn--sm" href="mailto:${site.contact_email}">${icon('mail', { size: 18 })} ${site.contact_email}</a>
        </div>
      </section>
      <section class="mandato-dialog__section" aria-labelledby="help-links-title">
        <h3 id="help-links-title" class="h4">${icon('shield', { size: 18 })} Informations & garanties</h3>
        <ul class="menu-list list-plain">
          <li><a href="/fonctionnement-securite">Fonctionnement & Sécurité (mandat, FAQ)</a></li>
          <li><a href="/confidentialite">Mandat & Politique de confidentialité</a></li>
          <li><a href="/accessibilite">Déclaration d\u2019accessibilité (WCAG 2.1 AA)</a></li>
          <li><a href="/suivi">Suivre un dossier par code unique</a></li>
        </ul>
      </section>
    </div>
  </dialog>
</body>
</html>`.toString();
}

module.exports = { layout };
