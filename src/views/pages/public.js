/**
 * Vues des pages publiques.
 */
'use strict';

const { html, raw } = require('../html');
const c = require('../components');
const domain = require('../../lib/domain');
const format = require('../../lib/format');
const config = require('../../config');
const { DEFAULT_SETTINGS } = require('../../services/settings');

const SHORT_LABELS = {
  'extrait-acte-naissance': 'Naissance',
  'copie-acte-mariage': 'Mariage',
  'certificat-nationalite': 'Nationalité',
  'retrait-document-administratif': 'Retrait doc.',
  'legalisation-documents': 'Légaliser',
  'accompagnement-personnalise': 'Accomp.',
};

const SERVICE_ICONS = {
  'extrait-acte-naissance': 'doc',
  'copie-acte-mariage': 'heart',
  'certificat-nationalite': 'shield',
  'retrait-document-administratif': 'folder',
  'legalisation-documents': 'stamp',
  'accompagnement-personnalise': 'access',
};

const CATEGORY_ICONS = {
  ETAT_CIVIL: 'doc',
  DEPOT_RETRAIT: 'folder',
  LEGALISATION: 'stamp',
  ACCOMPAGNEMENT: 'access',
};

function shortServiceLabel(s) {
  if (SHORT_LABELS[s.slug]) return SHORT_LABELS[s.slug];
  const words = String(s.name || '').trim().split(/\s+/);
  return words.slice(0, 2).join(' ').slice(0, 18);
}

function serviceIconName(s) {
  return SERVICE_ICONS[s.slug] || CATEGORY_ICONS[s.category] || 'doc';
}

/* ================================================================== */
/* Accueil                                                             */
/* ================================================================== */
function home({ services, activeRequests = [], user, settings }) {
  const site = settings || DEFAULT_SETTINGS;
  const steps = [
    { icon: 'doc', title: 'Vous décrivez votre besoin', text: 'En 4 étapes simples, en ligne ou par téléphone. Aucun CAPTCHA, aucun jargon.' },
    { icon: 'pen', title: 'Vous signez le mandat', text: 'Un mandat de représentation pré-rempli nous autorise légalement à agir pour vous.' },
    { icon: 'truck', title: 'Nous agissons pour vous', text: 'Un agent dépose, suit et retire votre dossier auprès de l\u2019administration.' },
    { icon: 'check', title: 'Vous recevez vos documents', text: 'À domicile, au bureau ou dans votre coffre-fort numérique sécurisé.' },
  ];
  return html`
  <section class="hero" aria-labelledby="hero-title">
    <div class="container hero__inner">
      <div class="hero__content">
        <p class="eyebrow">Conciergerie administrative accessible</p>
        <h1 id="hero-title">Vos démarches administratives, sans vous déplacer.</h1>
        <p class="lead">Actes d\u2019état civil, dépôts et retraits de dossiers, légalisations : nous agissons à votre place, avec un mandat légal et des pièces chiffrées. Pensé pour les personnes très occupées, en situation de handicap, à mobilité réduite et leurs aidants.</p>
        <div class="hero__actions">
          <a class="btn btn--primary btn--lg" href="/nouvelle-demande">${c.icon('plus')} Nouvelle démarche</a>
          <a class="btn btn--secondary btn--lg hero__btn-services" href="/services">Voir nos services</a>
        </div>
        <ul class="hero__reassurance list-plain">
          <li>${c.icon('check', { size: 20 })} Réponse sous 24 h ouvrées</li>
          <li>${c.icon('home', { size: 20 })} Collecte à domicile possible</li>
          <li>${c.icon('phone', { size: 20 })} Assistance vocale : ${site.contact_phone}</li>
        </ul>
      </div>
      <div class="hero__card" aria-hidden="true">
        <div class="mock-card">
          <p class="mock-card__ref">REQ-2026-K7P4</p>
          <p class="mock-card__title">Extrait d\u2019acte de naissance</p>
          <div class="progress"><div class="progress__track"><div class="progress__bar" data-step="4"></div></div></div>
          <p class="mock-card__status">${c.icon('clock', { size: 18 })} En cours à l\u2019administration</p>
        </div>
      </div>
    </div>
  </section>

  <section class="section" aria-labelledby="popular-title">
    <div class="container">
      <div class="services-grid-head">
        <h2 id="popular-title" class="services-grid-head__title">Services</h2>
        <a class="services-see-all" href="/services">Voir tout <span aria-hidden="true">›</span></a>
      </div>
      <ul class="service-tiles list-plain">
        ${services.map((s) => html`<li>
          <button type="button" class="service-tile" data-service-tile
            aria-label="${s.name} — voir tarifs et pièces requises"
            data-slug="${s.slug}"
            data-name="${s.name}"
            data-category="${domain.CATEGORIES[s.category].label}"
            data-summary="${s.summary}"
            data-fee="${format.fcfa(s.fee_amount)}"
            data-express="${s.express_fee_amount ? format.fcfa(s.express_fee_amount) : ''}"
            data-travel="${s.travel_fee_amount ? format.fcfa(s.travel_fee_amount) : ''}"
            data-admin-fees="${s.admin_fees_amount ? format.fcfa(s.admin_fees_amount) : 'Aucun'}"
            data-admin-note="${s.admin_fees_note || ''}"
            data-delay="${s.delay_standard}"
            data-delay-express="${s.delay_express || ''}"
            data-docs="${s.requiredDocuments.join('|')}">
            <span class="service-tile__icon service-tile__icon--${s.category.toLowerCase()}" aria-hidden="true">
              ${c.icon(serviceIconName(s), { size: 30 })}
            </span>
            <span class="service-tile__label">${shortServiceLabel(s)}</span>
          </button>
        </li>`)}
      </ul>
      <noscript><p class="small"><a href="/services">Consulter tous les services et tarifs détaillés</a></p></noscript>
    </div>
  </section>

  <dialog class="mandato-dialog" data-service-dialog aria-labelledby="svc-dialog-title">
    <div class="mandato-dialog__inner">
      <div class="mandato-dialog__head">
        <div>
          <p class="tag" data-svc-category></p>
          <h2 id="svc-dialog-title" class="h3" data-svc-name></h2>
        </div>
        <button type="button" class="btn btn--ghost btn--sm" data-dialog-close aria-label="Fermer">${c.icon('x', { size: 20 })}</button>
      </div>
      <p data-svc-summary></p>
      <dl class="price" data-svc-prices></dl>
      <p class="small muted" data-svc-admin-note hidden></p>
      <dl class="service-card__delays" data-svc-delays></dl>
      <div class="mandato-dialog__docs">
        <p class="label">${c.icon('doc', { size: 18 })} Pièces requises :</p>
        <ul data-svc-docs></ul>
      </div>
      <div class="actions">
        <a class="btn btn--primary btn--block" href="/nouvelle-demande" data-svc-cta>${c.icon('plus', { size: 18 })} Demander ce service</a>
      </div>
    </div>
  </dialog>

  ${user ? html`<section class="section" aria-labelledby="active-title">
    <div class="container">
      <div class="toolbar">
        <h2 id="active-title" class="toolbar__title">${user.isStaff ? 'Missions en cours' : 'Vos dossiers en cours'}</h2>
        <a class="btn btn--link" href="${user.isStaff ? '/agent' : '/dossiers'}">Tout voir</a>
      </div>
      ${activeRequests.length ? html`<ul class="dossier-list list-plain">
        ${activeRequests.slice(0, 3).map((r) => html`<li class="dossier-card ${r.status === 'PIECES_MANQUANTES' ? 'dossier-card--action' : ''}">
          <article aria-labelledby="home-dos-${r.id}">
            <div class="dossier-card__head">
              <div>
                <p class="dossier-card__ref">${r.reference}</p>
                <h3 id="home-dos-${r.id}" class="dossier-card__title">${r.service_name}</h3>
              </div>
              ${c.statusBadge(r.status)}
            </div>
            ${c.progress(r.status)}
            <p class="small muted">${domain.STATUSES[r.status].clientHint}</p>
            <p class="dossier-card__foot">
              <span class="small muted">Mis à jour le ${format.date(r.updated_at)}</span>
              <a class="btn btn--secondary btn--sm" href="${user.isStaff ? `/agent/dossiers/${r.reference}` : `/dossiers/${r.reference}`}">Ouvrir<span class="sr-only"> le dossier ${r.reference}</span></a>
            </p>
          </article>
        </li>`)}
      </ul>` : html`<div class="card"><p class="muted">Aucun dossier en cours pour le moment.</p><a class="btn btn--primary" href="/nouvelle-demande">${c.icon('plus')} Démarrer une démarche</a></div>`}
    </div>
  </section>` : ''}

  <section class="section" aria-labelledby="how-title">
    <div class="container">
      <h2 id="how-title" class="section__title">Comment ça marche ?</h2>
      <p class="section__intro">Quatre étapes, un seul interlocuteur, un suivi en temps réel.</p>
      <ol class="steps">
        ${steps.map((s, i) => html`<li class="step-card">
          <span class="step-card__num" aria-hidden="true">${i + 1}</span>
          <span class="step-card__icon">${c.icon(s.icon, { size: 32 })}</span>
          <h3><span class="sr-only">Étape ${i + 1} : </span>${s.title}</h3>
          <p>${s.text}</p>
        </li>`)}
      </ol>
    </div>
  </section>

  <section class="section section--tint" aria-labelledby="trust-title">
    <div class="container">
      <h2 id="trust-title" class="section__title">Confiance & sécurité</h2>
      <div class="grid grid--3">
        <article class="trust-card">
          ${c.icon('pen', { size: 36 })}
          <h3>Un mandat de représentation légal</h3>
          <p>Nous n\u2019agissons qu\u2019avec votre autorisation écrite, limitée à la démarche demandée et révocable à tout moment. Les aidants peuvent agir pour un proche.</p>
        </article>
        <article class="trust-card">
          ${c.icon('lock', { size: 36 })}
          <h3>Pièces chiffrées de bout en bout</h3>
          <p>Vos documents sont chiffrés (AES-256) dès leur réception et ne sont accessibles qu\u2019à l\u2019agent en charge de votre dossier.</p>
        </article>
        <article class="trust-card">
          ${c.icon('trash', { size: 36 })}
          <h3>Destruction après clôture</h3>
          <p>Les copies de vos pièces d\u2019identité sont détruites de manière sécurisée une fois votre dossier terminé.</p>
        </article>
      </div>
      <p class="center"><a class="btn btn--secondary" href="/fonctionnement-securite">En savoir plus sur notre fonctionnement</a></p>
    </div>
  </section>`;
}

/* ================================================================== */
/* Services & tarifs                                                   */
/* ================================================================== */
function services({ services: list, category, q = '', settings }) {
  const site = settings || DEFAULT_SETTINGS;
  const cats = Object.entries(domain.CATEGORIES);
  const query = q.toLowerCase();
  const matches = (s) => (!category || s.category === category)
    && (!query || s.name.toLowerCase().includes(query) || s.summary.toLowerCase().includes(query));
  const filtered = list.filter(matches);
  return html`
  <div class="page-header"><div class="container">
    <h1>Services & tarifs</h1>
    <p class="lead">Des tarifs clairs, affichés à l\u2019avance. Nous distinguons toujours nos <strong>honoraires</strong> (notre prestation) des <strong>frais administratifs / débours</strong> (timbres, droits officiels, déplacements).</p>
  </div></div>
  <div class="container section">
    <form method="get" action="/services" class="search-bar search-bar--merged" role="search" aria-label="Rechercher un service">
      ${category ? html`<input type="hidden" name="categorie" value="${category}">` : ''}
      <label class="sr-only" for="f-service-search">Rechercher une démarche</label>
      <input class="input search-bar__input" id="f-service-search" name="q" type="search" value="${q}" placeholder="Rechercher une démarche (ex. naissance, légalisation…)" data-service-search>
      <button type="submit" class="btn btn--primary search-bar__btn" aria-label="Rechercher" title="Rechercher">${c.icon('search', { size: 20 })}<span class="mobile-sr-only"> Rechercher</span></button>
    </form>

    <nav class="filters" aria-label="Filtrer les services par catégorie">
      <ul class="filters__list" data-filter-group>
        <li><a class="chip" href="/services${q ? `?q=${encodeURIComponent(q)}` : ''}"${!category ? raw(' aria-current="true"') : ''} data-filter="">Tous</a></li>
        ${cats.map(([key, cat]) => html`<li><a class="chip" href="/services?categorie=${key}${q ? `&q=${encodeURIComponent(q)}` : ''}" data-filter="${key}"${category === key ? raw(' aria-current="true"') : ''}>${cat.label}</a></li>`)}
      </ul>
    </nav>
    <p class="sr-only" role="status" aria-live="polite" data-filter-status>${filtered.length} service(s) affiché(s)</p>
    <ul class="service-grid list-plain" data-filter-target>
      ${list.map((s) => html`<li class="service-card" data-category="${s.category}" data-search-text="${`${s.name} ${s.summary}`.toLowerCase()}"${!matches(s) ? raw(' hidden') : ''}>
        <article aria-labelledby="svc-${s.id}">
          <p class="tag">${domain.CATEGORIES[s.category].label}</p>
          <h2 id="svc-${s.id}" class="service-card__title">${s.name}</h2>
          <p>${s.summary}</p>
          ${c.priceBlock(s)}
          <dl class="service-card__delays">
            <div><dt>${c.icon('clock', { size: 18 })} Délai standard</dt><dd>${s.delay_standard}</dd></div>
            ${s.delay_express ? html`<div><dt>${c.icon('clock', { size: 18 })} Délai Express</dt><dd>${s.delay_express}</dd></div>` : ''}
          </dl>
          <details class="disclosure">
            <summary>Pièces requises (${s.requiredDocuments.length})</summary>
            <ul>${s.requiredDocuments.map((d) => html`<li>${d}</li>`)}</ul>
          </details>
          <a class="btn btn--primary btn--block" href="/nouvelle-demande?service=${s.slug}">Demander ce service<span class="sr-only"> : ${s.name}</span></a>
        </article>
      </li>`)}
    </ul>
    <p class="empty" data-filter-empty${filtered.length ? raw(' hidden') : ''}>Aucun service ne correspond à votre recherche.</p>
    <aside class="callout" aria-labelledby="fees-title">
      <h2 id="fees-title">${c.icon('info')} Honoraires ou frais administratifs : quelle différence ?</h2>
      <p>${site.fees_details}</p>
    </aside>
  </div>`;
}

/* ================================================================== */
/* Fonctionnement & sécurité                                           */
/* ================================================================== */
const FAQ = [
  ['Qu\u2019est-ce qu\u2019un mandat de représentation ?', 'C\u2019est un document écrit par lequel vous (le mandant) autorisez Mandato (le mandataire) à accomplir une démarche précise en votre nom auprès d\u2019une administration. Il est limité à cette démarche, prend fin à la clôture du dossier et peut être révoqué à tout moment par simple écrit.'],
  ['Je suis aidant : puis-je faire la demande pour un proche ?', 'Oui. Indiquez « Pour un proche » à l\u2019étape 1. Le mandat doit être signé par votre proche ; s\u2019il ne peut pas signer, il peut apposer son empreinte, ou son représentant légal (tutelle, habilitation familiale) signe en joignant le justificatif.'],
  ['Comment mes documents sont-ils protégés ?', 'Chaque fichier est chiffré avec l\u2019algorithme AES-256-GCM dès sa réception, puis stocké sous un nom aléatoire. Seuls l\u2019agent en charge du dossier et l\u2019administrateur peuvent le consulter, après authentification. Les transferts se font en HTTPS.'],
  ['Combien de temps conservez-vous mes pièces d\u2019identité ?', 'Uniquement le temps de la démarche. Après la clôture, les copies de vos pièces d\u2019identité sont détruites de manière sécurisée (écrasement puis suppression). Vous en êtes informé dans l\u2019historique de votre dossier.'],
  ['Je ne peux pas me déplacer ni scanner mes documents. Comment faire ?', 'Choisissez « Collecte physique » à l\u2019étape 3 : un agent vient chercher vos pièces à domicile ou au bureau sur le créneau de votre choix. Nos agents sont sensibilisés à l\u2019accueil des personnes en situation de handicap.'],
  ['Je préfère être contacté par téléphone.', 'Cochez « Je préfère être appelé » à l\u2019étape 1. Votre conseiller vous appellera à chaque étape importante, en plus des messages écrits.'],
  ['Quand dois-je payer ?', 'Le devis détaillé (honoraires et frais administratifs séparés) vous est soumis dans votre espace. Aucune démarche n\u2019est engagée avant votre accord. Le règlement s\u2019effectue à la restitution des documents.'],
  ['Que se passe-t-il si une pièce manque ?', 'Votre dossier passe au statut « Pièces manquantes ». Vous êtes prévenu avec le détail des pièces à fournir et vous pouvez les déposer directement dans votre coffre-fort numérique, ou demander une nouvelle collecte.'],
];

function fonctionnement({ settings } = {}) {
  const site = settings || DEFAULT_SETTINGS;
  return html`
  <div class="page-header"><div class="container">
    <h1>Fonctionnement & sécurité</h1>
    <p class="lead">Comprendre comment nous agissons pour vous, dans un cadre légal et avec une protection stricte de vos données.</p>
  </div></div>
  <div class="container section prose-layout">
    <nav class="toc" aria-label="Sommaire de la page">
      <h2 class="toc__title">Sur cette page</h2>
      <ol>
        <li><a href="#mandat">Le mandat de représentation</a></li>
        <li><a href="#donnees">Protection de vos données</a></li>
        <li><a href="#suivi">Suivi de votre dossier</a></li>
        <li><a href="#faq">Questions fréquentes</a></li>
      </ol>
    </nav>
    <div class="prose">
      <section aria-labelledby="mandat">
        <h2 id="mandat">${c.icon('pen')} Le mandat de représentation</h2>
        <p>Pour agir légalement en votre nom, nous avons besoin d\u2019un <strong>mandat de représentation</strong> signé. Ce document :</p>
        <ul>
          <li>désigne précisément la démarche et l\u2019administration concernées ;</li>
          <li>autorise le dépôt, le retrait et le paiement des timbres pour votre compte ;</li>
          <li>est <strong>limité dans le temps</strong> : il prend fin à la clôture du dossier ;</li>
          <li>est <strong>révocable</strong> à tout moment, sur simple demande écrite.</li>
        </ul>
        <p>Dès votre demande enregistrée, un <strong>modèle pré-rempli</strong> est disponible dans votre espace client. Vous l\u2019imprimez, le signez, puis le déposez en photo ou en scan. Si vous avez choisi la collecte à domicile, notre agent vous l\u2019apporte prêt à signer.</p>
        <div class="callout callout--sage"><p>${c.icon('users')} <strong>Aidants :</strong> le mandat est signé par la personne représentée ou, à défaut, par son représentant légal sur justificatif.</p></div>
      </section>

      <section aria-labelledby="donnees">
        <h2 id="donnees">${c.icon('lock')} Protection de vos données</h2>
        <ul class="check-list">
          <li><strong>Chiffrement au repos</strong> : AES-256-GCM, avec contrôle d\u2019intégrité de chaque fichier.</li>
          <li><strong>Chiffrement en transit</strong> : connexion HTTPS obligatoire.</li>
          <li><strong>Accès restreint</strong> : seuls l\u2019agent affecté et l\u2019administrateur accèdent à vos pièces, après authentification.</li>
          <li><strong>Minimisation</strong> : nous ne demandons que les pièces strictement nécessaires à la démarche.</li>
          <li><strong>Destruction</strong> : purge sécurisée des copies de pièces d\u2019identité après clôture du dossier.</li>
          <li><strong>Aucun traceur publicitaire</strong>, aucune revente de données, aucun CAPTCHA tiers.</li>
        </ul>
        <p>Vous disposez d\u2019un droit d\u2019accès, de rectification et d\u2019effacement : écrivez à <a href="mailto:${site.contact_email}">${site.contact_email}</a>. Consultez notre <a href="/confidentialite">politique de confidentialité</a>.</p>
      </section>

      <section aria-labelledby="suivi">
        <h2 id="suivi">${c.icon('clock')} Suivi de votre dossier</h2>
        <p>Chaque dossier reçoit une référence unique (par exemple <strong>REQ-2026-K7P4</strong>). Vous suivez l\u2019avancement dans votre espace client ou depuis la page <a href="/suivi">Suivre un dossier</a>, et vous êtes notifié par e-mail, WhatsApp ou téléphone selon vos préférences.</p>
        <ol class="status-list">
          ${domain.STATUS_KEYS.map((k) => html`<li>${c.statusBadge(k)} <span>${domain.STATUSES[k].clientHint}</span></li>`)}
        </ol>
      </section>

      <section aria-labelledby="faq">
        <h2 id="faq">Questions fréquentes</h2>
        <div class="accordion" data-accordion>
          ${FAQ.map(([q, a], i) => html`<div class="accordion__item">
            <h3 class="accordion__heading">
              <button type="button" class="accordion__trigger" aria-expanded="false" aria-controls="faq-panel-${i}" id="faq-btn-${i}">
                <span>${q}</span><span class="accordion__icon" aria-hidden="true"></span>
              </button>
            </h3>
            <div class="accordion__panel" id="faq-panel-${i}" role="region" aria-labelledby="faq-btn-${i}" data-accordion-panel>
              <p>${a}</p>
            </div>
          </div>`)}
        </div>
      </section>
    </div>
  </div>`;
}

/* ================================================================== */
/* Suivi public d'un dossier (référence + e-mail)                      */
/* ================================================================== */
function suivi({ values = {}, error, result }) {
  return html`
  <div class="page-header"><div class="container">
    <h1>Suivre un dossier</h1>
    <p class="lead">Saisissez votre code de suivi et l\u2019adresse e-mail utilisée lors de la demande.</p>
  </div></div>
  <div class="container section narrow">
    ${result ? html`<section class="card" aria-labelledby="result-title">
      <h2 id="result-title">Dossier ${result.reference}</h2>
      <p>${result.service_name}</p>
      ${c.progress(result.status, { detailed: true })}
      <p class="muted small">Dernière mise à jour : ${format.dateTime(result.updated_at)}</p>
      <p>Pour consulter les documents, le mandat et l\u2019historique complet, <a href="/connexion">connectez-vous à votre espace</a>.</p>
    </section>` : ''}
    <form method="post" action="/suivi" class="card form" novalidate data-validate>
      <input type="hidden" name="_csrf" value="${values.csrf}">
      ${error ? html`<div class="error-summary" role="alert" tabindex="-1" data-autofocus><p>${error}</p></div>` : ''}
      ${c.input({ name: 'reference', label: 'Code de suivi', value: values.reference, required: true, hint: 'Format : REQ-2026-XXXX', extra: { autocapitalize: 'characters', spellcheck: 'false', pattern: 'REQ-\\d{4}-[A-Za-z0-9]{4,6}', 'data-pattern-message': 'Le code doit avoir la forme REQ-2026-XXXX.' } })}
      ${c.input({ name: 'email', label: 'Adresse e-mail', type: 'email', value: values.email, required: true, autocomplete: 'email' })}
      <button type="submit" class="btn btn--primary btn--block">${c.icon('search')} Afficher l\u2019avancement</button>
    </form>
  </div>`;
}

/* ================================================================== */
/* Pages d'information                                                 */
/* ================================================================== */
function accessibilite({ settings } = {}) {
  const site = settings || DEFAULT_SETTINGS;
  return html`
  <div class="page-header"><div class="container"><h1>Déclaration d\u2019accessibilité</h1></div></div>
  <div class="container section prose narrow">
    <p>Mandato s\u2019engage à rendre son service accessible à toutes et à tous, conformément aux <strong>WCAG 2.1 niveau AA</strong>.</p>
    <h2>Mesures mises en œuvre</h2>
    <ul class="check-list">
      <li>Navigation complète au clavier, focus toujours visible, lien d\u2019évitement vers le contenu.</li>
      <li>Contrastes de couleurs d\u2019au moins 4,5:1 et compatibilité avec l\u2019agrandissement du texte du navigateur jusqu\u2019à 200 %.</li>
      <li>Texte de 16 px minimum, zones cliquables d\u2019au moins 44 × 44 px.</li>
      <li>Formulaires étiquetés, messages d\u2019erreur explicites et reliés aux champs, récapitulatif des erreurs.</li>
      <li>Aucun CAPTCHA : la protection anti-abus est invisible et ne demande aucune action.</li>
      <li>Respect de la préférence système « réduire les animations ».</li>
      <li>Fonctionnement sans JavaScript (amélioration progressive).</li>
    </ul>
    <h2>Vous rencontrez une difficulté ?</h2>
    <p>Appelez-nous au <a href="tel:${site.contact_phone.replace(/\s/g, '')}">${site.contact_phone}</a> : un conseiller peut saisir votre demande à votre place.</p>
  </div>`;
}

function confidentialite({ settings } = {}) {
  const site = settings || DEFAULT_SETTINGS;
  return html`
  <div class="page-header"><div class="container"><h1>Politique de confidentialité</h1><p class="lead">Version ${config.consentVersion}</p></div></div>
  <div class="container section prose narrow">
    <h2>Données collectées</h2>
    <p>Identité et coordonnées du demandeur et du bénéficiaire, informations sur la démarche, besoins d\u2019accessibilité (uniquement pour adapter notre service), pièces justificatives.</p>
    <h2>Finalités</h2>
    <p>Exécution de la démarche administrative confiée par mandat, suivi du dossier, facturation. Aucune utilisation commerciale ou publicitaire.</p>
    <h2>Durées de conservation</h2>
    <ul>
      <li>Copies de pièces d\u2019identité : détruites après la clôture du dossier.</li>
      <li>Mandat, devis et historique : conservés 5 ans (obligations légales et preuve du mandat).</li>
      <li>Compte client : jusqu\u2019à sa suppression à votre demande.</li>
    </ul>
    <h2>Sécurité</h2>
    <p>Chiffrement AES-256-GCM des pièces, HTTPS, mots de passe hachés (scrypt), sessions sécurisées, journalisation des actions de l\u2019équipe.</p>
    <h2>Vos droits</h2>
    <p>Accès, rectification, effacement, opposition et portabilité : <a href="mailto:${site.contact_email}">${site.contact_email}</a>.</p>
  </div>`;
}

function offline({ settings } = {}) {
  const site = settings || DEFAULT_SETTINGS;
  return html`<div class="container section narrow center">
    <div class="card">
      ${c.icon('info', { size: 42 })}
      <h1>Vous êtes hors ligne</h1>
      <p class="lead">Votre connexion Internet semble coupée ou instable. Pour protéger vos données personnelles, vos dossiers et documents ne sont accessibles qu\u2019en ligne.</p>
      <p>Les brouillons de demande saisis sur cet appareil restent sauvegardés localement.</p>
      <div class="actions center">
        <a class="btn btn--primary" href="/services">Voir les services en cache</a>
        <a class="btn btn--secondary" href="tel:${site.contact_phone.replace(/\s/g, '')}">${c.icon('phone', { size: 20 })} Appeler le ${site.contact_phone}</a>
      </div>
    </div>
  </div>`;
}

function errorPage({ status, message }) {
  return html`<div class="container section narrow center">
    <h1>${status === 404 ? 'Page introuvable' : 'Une erreur est survenue'}</h1>
    <p class="lead">${message}</p>
    <p><a class="btn btn--primary" href="/">Retour à l\u2019accueil</a></p>
  </div>`;
}

module.exports = { home, services, fonctionnement, suivi, accessibilite, confidentialite, offline, errorPage };
