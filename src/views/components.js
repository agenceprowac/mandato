/**
 * Composants d'interface réutilisables et accessibles.
 * Chaque champ de formulaire est relié à son libellé, son aide et son message
 * d'erreur (aria-describedby, aria-invalid), conformément aux WCAG 2.1 AA.
 */
'use strict';

const { html, raw, attrs } = require('./html');
const domain = require('../lib/domain');
const format = require('../lib/format');

/* ------------------------------------------------------------------ */
/* Icônes SVG décoratives (aria-hidden)                                 */
/* ------------------------------------------------------------------ */
const ICON_PATHS = {
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8.5-8 9-4.5-.5-8-4-8-9V6l8-3z"/><path d="M9 12l2 2 4-4"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 018 0v4"/>',
  doc: '<path d="M14 3H6a2 2 0 00-2 2v14a2 2 0 002 2h12a2 2 0 002-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>',
  pen: '<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13 7l4 4"/>',
  check: '<path d="M5 12l5 5 9-10"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2z"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a2 2 0 002 2h12a2 2 0 002-2v-3"/>',
  download: '<path d="M12 4v12M7 11l5 5 5-5"/><path d="M4 16v3a2 2 0 002 2h12a2 2 0 002-2v-3"/>',
  home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0116 0"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20a7 7 0 0114 0"/><path d="M16 4.5a3.5 3.5 0 010 7M18 20a7 7 0 00-2-5"/>',
  access: '<circle cx="12" cy="4.5" r="1.8"/><path d="M5 8l7 1.5L19 8M12 9.5V14l-3 6M12 14l3 6"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  send: '<path d="M4 12l16-8-6 16-2-7-8-1z"/>',
  alert: '<path d="M12 3l10 18H2L12 3z"/><path d="M12 10v5M12 18v.5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  truck: '<path d="M3 6h11v10H3zM14 10h4l3 3v3h-7"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
  stamp: '<path d="M9 3h6v6l-1 3h-4L9 9z"/><path d="M5 15h14v3H5zM4 21h16"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  folder: '<path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  camera: '<path d="M4 7h3l2-2h6l2 2h3a2 2 0 012 2v9a2 2 0 01-2 2H4a2 2 0 01-2-2V9a2 2 0 012-2z"/><circle cx="12" cy="13" r="3.5"/>',
  mapPin: '<path d="M12 21s-6-5.7-6-11a6 6 0 1112 0c0 5.3-6 11-6 11z"/><circle cx="12" cy="10" r="2.2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
  bell: '<path d="M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 01-3.46 0"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 01-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09a1.65 1.65 0 00-1-1.51 1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09a1.65 1.65 0 001.51-1 1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  x: '<path d="M18 6L6 18M6 6l12 12"/>',
  edit: '<path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.12 2.12 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.09 9a3 3 0 015.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
  fileSearch: '<path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><path d="M14 2v6h6"/><circle cx="11.5" cy="14.5" r="2.5"/><path d="M13.5 16.5L16 19"/>',
  heart: '<path d="M20.84 4.61a5.5 5.5 0 00-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 00-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 000-7.78z"/>',
  logout: '<path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/>',
  eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19m-6.72-1.07a3 3 0 11-4.24-4.24"/><path d="M1 1l22 22"/>',
};

function icon(name, { size = 24, className = 'icon' } = {}) {
  return raw(`<svg class="${className}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICON_PATHS[name] || ''}</svg>`);
}

/* ------------------------------------------------------------------ */
/* Champs de formulaire                                                */
/* ------------------------------------------------------------------ */
function fieldId(name) { return `f-${name.replace(/[^a-z0-9_-]/gi, '-')}`; }

function describedBy(id, hint) { return [hint ? `${id}-hint` : null, `${id}-error`].filter(Boolean).join(' '); }

function labelHtml(id, label, required) {
  return html`<label class="label" for="${id}">${label}${required ? html` <span class="required" aria-hidden="true">*</span><span class="sr-only"> (obligatoire)</span>` : html` <span class="optional">(facultatif)</span>`}</label>`;
}

function hintHtml(id, hint) { return hint ? html`<p class="hint" id="${id}-hint">${hint}</p>` : ''; }

/** Le conteneur d'erreur existe toujours : la validation JS y écrit sans modifier la structure. */
function errorHtml(id, error) {
  return html`<p class="field-error" id="${id}-error"${error ? '' : raw(' hidden')}>${icon('alert', { size: 18 })}<span>${error ? html`<span class="sr-only">Erreur : </span>${error}` : ''}</span></p>`;
}

function input({ id: customId, name, label, value = '', error, hint, type = 'text', required = false, autocomplete, extra = {}, className = '' }) {
  const id = customId || fieldId(name);
  const inputEl = html`<input class="input${type === 'password' ? ' input--password' : ''}" id="${id}" name="${name}" type="${type}" value="${value ?? ''}"${attrs({ required, autocomplete, 'aria-describedby': describedBy(id, hint), 'aria-invalid': error ? 'true' : null, ...extra })}>`;
  // Ajoute automatiquement le bouton afficher/masquer sur tout champ mot de passe
  const control = type === 'password'
    ? html`<div class="input-password-wrap">
      ${inputEl}
      <button type="button" class="input-password-toggle" data-toggle-password="${id}" aria-pressed="false" aria-label="Afficher le mot de passe" title="Afficher le mot de passe" hidden>
        <span data-pwd-icon-show>${icon('eye', { size: 20 })}</span>
        <span data-pwd-icon-hide hidden>${icon('eyeOff', { size: 20 })}</span>
      </button>
    </div>`
    : inputEl;
  return html`<div class="field ${className} ${error ? 'field--error' : ''}" data-field="${name}">
    ${labelHtml(id, label, required)}
    ${errorHtml(id, error)}
    ${control}
    ${hintHtml(id, hint)}
  </div>`;
}

function textarea({ id: customId, name, label, value = '', error, hint, required = false, rows = 4, extra = {} }) {
  const id = customId || fieldId(name);
  return html`<div class="field ${error ? 'field--error' : ''}" data-field="${name}">
    ${labelHtml(id, label, required)}
    ${errorHtml(id, error)}
    <textarea class="input" id="${id}" name="${name}" rows="${rows}"${attrs({ required, 'aria-describedby': describedBy(id, hint), 'aria-invalid': error ? 'true' : null, ...extra })}>${value ?? ''}</textarea>
    ${hintHtml(id, hint)}
  </div>`;
}

function select({ id: customId, name, label, value = '', options, error, hint, required = false, placeholder = 'Choisir…', extra = {} }) {
  const id = customId || fieldId(name);
  return html`<div class="field ${error ? 'field--error' : ''}" data-field="${name}">
    ${labelHtml(id, label, required)}
    ${errorHtml(id, error)}
    <select class="input" id="${id}" name="${name}"${attrs({ required, 'aria-describedby': describedBy(id, hint), 'aria-invalid': error ? 'true' : null, ...extra })}>
      ${placeholder ? html`<option value="">${placeholder}</option>` : ''}
      ${options.map((o) => html`<option value="${o.value}"${String(o.value) === String(value) ? raw(' selected') : ''}>${o.label}</option>`)}
    </select>
    ${hintHtml(id, hint)}
  </div>`;
}

/** Groupe de boutons radio présenté en grandes cartes cliquables (zone >= 44 px). */
function radioCards({ name, legend, value, options, error, hint, required = true, columns = 2 }) {
  const id = fieldId(name);
  return html`<fieldset class="field fieldset ${error ? 'field--error' : ''}" data-field="${name}" id="${id}"${attrs({ 'aria-describedby': describedBy(id, hint) })}>
    <legend class="label">${legend}${required ? html` <span class="required" aria-hidden="true">*</span><span class="sr-only"> (obligatoire)</span>` : ''}</legend>
    ${hintHtml(id, hint)}
    ${errorHtml(id, error)}
    <div class="choice-grid choice-grid--${columns}">
      ${options.map((o, i) => html`<div class="choice-card">
        <input type="radio" id="${id}-${i}" name="${name}" value="${o.value}"${attrs({ checked: String(o.value) === String(value), required: required && i === 0, 'aria-describedby': o.hint ? `${id}-${i}-hint` : null })}>
        <label for="${id}-${i}">
          ${o.icon ? icon(o.icon, { size: 28 }) : ''}
          <span class="choice-card__text"><strong>${o.label}</strong>${o.hint ? html`<span class="choice-card__hint" id="${id}-${i}-hint">${o.hint}</span>` : ''}</span>
        </label>
      </div>`)}
    </div>
  </fieldset>`;
}

function checkbox({ id: customId, name, label, checked, hint, error, required = false, extra = {} }) {
  const id = customId || fieldId(name);
  return html`<div class="field field--checkbox ${error ? 'field--error' : ''}" data-field="${name}">
    ${errorHtml(id, error)}
    <div class="checkbox">
      <input type="checkbox" id="${id}" name="${name}" value="on"${attrs({ checked: !!checked, required, 'aria-describedby': describedBy(id, hint), 'aria-invalid': error ? 'true' : null, ...extra })}>
      <label for="${id}">${label}${required ? html` <span class="required" aria-hidden="true">*</span><span class="sr-only"> (obligatoire)</span>` : ''}</label>
    </div>
    ${hint ? html`<p class="hint hint--checkbox" id="${id}-hint">${hint}</p>` : ''}
  </div>`;
}

function csrfField(token) { return html`<input type="hidden" name="_csrf" value="${token}">`; }

/** Récapitulatif d'erreurs placé en tête de formulaire, focalisé au chargement. */
function errorSummary(errors, labels = {}) {
  const entries = Object.entries(errors || {});
  if (!entries.length) return '';
  return html`<div class="error-summary" role="alert" tabindex="-1" data-autofocus aria-labelledby="error-summary-title">
    <h2 id="error-summary-title">${icon('alert')} ${entries.length === 1 ? 'Un point est à corriger' : `${entries.length} points sont à corriger`}</h2>
    <ul>${entries.map(([field, msg]) => html`<li><a href="#${fieldId(field)}">${labels[field] ? `${labels[field]} : ` : ''}${msg}</a></li>`)}</ul>
  </div>`;
}

/* ------------------------------------------------------------------ */
/* Statuts et progression                                               */
/* ------------------------------------------------------------------ */
function statusBadge(status) {
  const s = domain.STATUSES[status];
  return html`<span class="badge badge--${s ? s.tone : 'neutral'}">${s ? s.label : status}</span>`;
}

function toneBadge(map, key) {
  const s = map[key];
  return html`<span class="badge badge--${s ? s.tone : 'neutral'}">${s ? s.label : key}</span>`;
}

/** Barre de progression accessible + frise d'étapes lisible sans couleur. */
function progress(status, { detailed = false } = {}) {
  const s = domain.STATUSES[status];
  if (status === 'ANNULEE') {
    return html`<div class="progress progress--danger">
      <div class="progress__meta"><span>Statut : <strong>Annulée</strong></span></div>
      <p class="progress__alert progress__alert--danger">${icon('alert', { size: 20 })} ${s.clientHint}</p>
    </div>`;
  }
  const pct = domain.progressPercent(status);
  const steps = ['Demande reçue', 'Vérification', 'Dossier complet', 'À l\u2019administration', 'Déposé', 'Restitution', 'Clôturé'];
  return html`<div class="progress ${s && s.tone === 'warning' ? 'progress--warning' : ''}">
    <div class="progress__meta">
      <span>Étape ${s ? s.step : 0} sur ${domain.TOTAL_STEPS} : <strong>${s ? s.label : status}</strong></span>
      <span aria-hidden="true">${pct} %</span>
    </div>
    <div class="progress__track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"
         aria-valuetext="${`Étape ${s ? s.step : 0} sur ${domain.TOTAL_STEPS} : ${s ? s.label : status}`}" aria-label="Avancement du dossier">
      <div class="progress__bar" data-step="${s ? s.step : 0}"></div>
    </div>
    ${detailed ? html`<ol class="stepper">
      ${steps.map((label, i) => {
        const n = i + 1;
        const state = s && n < s.step ? 'done' : s && n === s.step ? 'current' : 'todo';
        return html`<li class="stepper__item stepper__item--${state}"${state === 'current' ? raw(' aria-current="step"') : ''}>
          <span class="stepper__dot" aria-hidden="true">${state === 'done' ? icon('check', { size: 16 }) : n}</span>
          <span class="stepper__label">${label}<span class="sr-only">${state === 'done' ? ' (terminé)' : state === 'current' ? ' (étape en cours)' : ' (à venir)'}</span></span>
        </li>`;
      })}
    </ol>` : ''}
    ${s && s.tone === 'warning' ? html`<p class="progress__alert">${icon('alert', { size: 20 })} ${s.clientHint}</p>` : ''}
  </div>`;
}

/** Bloc tarifaire distinguant honoraires, déplacements et frais administratifs. */
function priceBlock(service) {
  return html`<dl class="price">
    <div class="price__row"><dt>Honoraires Mandato</dt><dd><strong>${format.fcfa(service.fee_amount)}</strong></dd></div>
    ${service.express_fee_amount ? html`<div class="price__row"><dt>Supplément Express</dt><dd>+ ${format.fcfa(service.express_fee_amount)}</dd></div>` : ''}
    ${service.travel_fee_amount ? html`<div class="price__row"><dt>Déplacement / collecte <span class="price__sub">(si collecte à domicile)</span></dt><dd>≈ ${format.fcfa(service.travel_fee_amount)}</dd></div>` : ''}
    <div class="price__row price__row--fees"><dt>Frais administratifs <span class="price__sub">(timbres, débours — reversés à l\u2019administration)</span></dt>
      <dd>${service.admin_fees_amount ? html`≈ ${format.fcfa(service.admin_fees_amount)}` : 'Aucun'}</dd></div>
  </dl>
  ${service.admin_fees_note ? html`<p class="small muted">${service.admin_fees_note}</p>` : ''}`;
}

/** Affichage d'un devis (lecture). */
function invoiceTable(inv) {
  return html`<table class="table table--invoice">
    <caption class="sr-only">Détail du devis ${inv.number}</caption>
    <thead><tr><th scope="col">Poste</th><th scope="col" class="num">Montant</th></tr></thead>
    <tbody>
      <tr class="table__group"><th scope="rowgroup" colspan="2">Honoraires Mandato</th></tr>
      <tr><td>Prestation</td><td class="num">${format.fcfa(inv.fee_amount)}</td></tr>
      ${inv.express_fee_amount ? html`<tr><td>Supplément Express</td><td class="num">${format.fcfa(inv.express_fee_amount)}</td></tr>` : ''}
      ${inv.travel_fee_amount ? html`<tr><td>Frais de déplacement / collecte</td><td class="num">${format.fcfa(inv.travel_fee_amount)}</td></tr>` : ''}
      <tr class="table__group"><th scope="rowgroup" colspan="2">Frais administratifs officiels (débours)</th></tr>
      ${inv.disbursementLines.length ? inv.disbursementLines.map((l) => html`<tr><td>${l.label}</td><td class="num">${format.fcfa(l.amount)}</td></tr>`)
        : html`<tr><td>Aucun débours</td><td class="num">${format.fcfa(0)}</td></tr>`}
    </tbody>
    <tfoot><tr><th scope="row">Total</th><td class="num"><strong>${format.fcfa(inv.total_amount)}</strong></td></tr></tfoot>
  </table>`;
}

function emptyState(text, action = '') {
  return html`<div class="empty">${icon('doc', { size: 40 })}<p>${text}</p>${action}</div>`;
}

/**
 * Carte repliable accessible nativement via <details>/<summary>.
 */
function cardCollapsible({ id, titleId, title, iconName = '', badge = '', open = true, className = '', body }) {
  return html`<details class="card card--collapsible ${className}"${id ? attrs({ id }) : ''} tabindex="-1"${open ? raw(' open') : ''} data-collapsible-card>
    <summary class="card__summary">
      <h2 class="card__summary-title h3"${titleId ? attrs({ id: titleId }) : ''}>
        ${iconName ? icon(iconName, { size: 20 }) : ''}
        <span>${title}</span>
      </h2>
      <span class="card__summary-meta">
        ${badge}
        <span class="card__chevron" aria-hidden="true"></span>
      </span>
    </summary>
    <div class="card__body">${body}</div>
  </details>`;
}

/**
 * Barre d'actions pour tout agrandir ou tout rétracter sur la page.
 */
function cardsControls() {
  return html`<div class="cards-controls" data-cards-controls hidden>
    <button type="button" class="btn btn--ghost btn--sm" data-cards-expand>${icon('plus', { size: 16 })} Tout agrandir</button>
    <button type="button" class="btn btn--ghost btn--sm" data-cards-collapse>${icon('x', { size: 16 })} Tout rétracter</button>
  </div>`;
}

module.exports = {
  icon, input, textarea, select, radioCards, checkbox, csrfField, errorSummary, fieldId,
  statusBadge, toneBadge, progress, priceBlock, invoiceTable, emptyState,
  cardCollapsible, cardsControls,
};
