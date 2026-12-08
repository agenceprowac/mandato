/**
 * Formulaire de demande en 4 étapes + page de confirmation.
 * Amélioration progressive : sans JavaScript, les 4 étapes s'affichent à la suite
 * et le formulaire reste entièrement utilisable ; avec JavaScript, un assistant
 * pas à pas valide chaque étape et annonce les changements aux lecteurs d'écran.
 */
'use strict';

const { html, raw } = require('../html');
const c = require('../components');
const domain = require('../../lib/domain');
const format = require('../../lib/format');
const config = require('../../config');
const { DEFAULT_SETTINGS } = require('../../services/settings');
const { isoDayOffset } = require('../../lib/validation');

const STEP_FIELDS = {
  1: ['beneficiary_type', 'beneficiary_name', 'beneficiary_relation', 'accessibility_notes'],
  2: ['service_id', 'target_administration', 'urgency', 'description'],
  3: ['delivery_mode', 'collection_address', 'collection_date', 'collection_slot', 'files'],
  4: ['contact_name', 'contact_phone', 'contact_email', 'consent', 'password', 'password_confirm'],
};

const FIELD_LABELS = {
  beneficiary_type: 'Bénéficiaire', beneficiary_name: 'Nom du proche', beneficiary_relation: 'Lien avec le proche',
  service_id: 'Service', target_administration: 'Administration', urgency: 'Urgence', description: 'Description',
  delivery_mode: 'Remise des pièces', collection_address: 'Adresse de collecte', collection_date: 'Date de collecte',
  collection_slot: 'Créneau', files: 'Fichiers', contact_name: 'Nom', contact_phone: 'Téléphone', contact_email: 'E-mail',
  consent: 'Consentement', password: 'Mot de passe', password_confirm: 'Confirmation du mot de passe',
};

function firstErrorStep(errors) {
  for (const [step, fields] of Object.entries(STEP_FIELDS)) {
    if (fields.some((f) => errors[f])) return Number(step);
  }
  return 1;
}

function stepHeader(n, title, intro) {
  return html`<header class="wizard-panel__header">
    <p class="wizard-panel__count">Étape ${n} sur 4</p>
    <h2 id="step-${n}-title" tabindex="-1">${title}</h2>
    ${intro ? html`<p class="muted">${intro}</p>` : ''}
  </header>`;
}

function nav(n) {
  return html`<div class="wizard-nav" data-wizard-nav hidden>
    ${n > 1 ? html`<button type="button" class="btn btn--secondary" data-prev>← Retour</button>` : html`<a class="btn btn--link" href="/">← Accueil</a>`}
    ${n < 4 ? html`<button type="button" class="btn btn--primary" data-next>Continuer →</button>` : ''}
  </div>`;
}

/** Liste des services groupés par catégorie (optgroup) avec données tarifaires pour l'aperçu dynamique. */
function serviceSelect(services, value, error) {
  const id = c.fieldId('service_id');
  const groups = Object.entries(domain.CATEGORIES).map(([key, cat]) => ({ label: cat.label, items: services.filter((s) => s.category === key) }));
  return html`<div class="field ${error ? 'field--error' : ''}" data-field="service_id">
    <label class="label" for="${id}">Service souhaité <span class="required" aria-hidden="true">*</span><span class="sr-only"> (obligatoire)</span></label>
    <p class="hint" id="${id}-hint">Le tarif et les pièces requises s\u2019affichent après votre choix.</p>
    <p class="field-error" id="${id}-error"${error ? '' : raw(' hidden')}>${c.icon('alert', { size: 18 })}<span>${error || ''}</span></p>
    <select class="input" id="${id}" name="service_id" required aria-describedby="${id}-hint ${id}-error"${error ? raw(' aria-invalid="true"') : ''} data-service-select>
      <option value="">Choisir un service…</option>
      ${groups.map((g) => html`<optgroup label="${g.label}">
        ${g.items.map((s) => html`<option value="${s.id}"${String(s.id) === String(value) ? raw(' selected') : ''}
          data-fee="${format.fcfa(s.fee_amount)}" data-express="${format.fcfa(s.express_fee_amount)}"
          data-travel="${s.travel_fee_amount ? format.fcfa(s.travel_fee_amount) : ''}"
          data-admin-fees="${s.admin_fees_amount ? format.fcfa(s.admin_fees_amount) : 'Aucun'}"
          data-admin-fees-note="${s.admin_fees_note || ''}"
          data-delay="${s.delay_standard}" data-delay-express="${s.delay_express || ''}"
          data-docs="${s.requiredDocuments.join('|')}">${s.name}</option>`)}
      </optgroup>`)}
    </select>
    <div class="service-preview" data-service-preview aria-live="polite"></div>
  </div>`;
}

function demandeForm({ services, values = {}, errors = {}, user, csrfToken, uploadNotice, settings }) {
  const site = settings || DEFAULT_SETTINGS;
  const v = values;
  const hasErrors = Object.keys(errors).length > 0;
  const initialStep = hasErrors ? firstErrorStep(errors) : 1;
  const tomorrow = isoDayOffset(1);
  const maxDate = isoDayOffset(60);

  return html`
  <div class="page-header page-header--compact"><div class="container">
    <h1>Nouvelle démarche</h1>
    <p class="lead">4 étapes simples. Besoin d\u2019aide ? <a href="tel:${site.contact_phone.replace(/\s/g, '')}">Appelez le ${site.contact_phone}</a>.</p>
  </div></div>

  <div class="container section wizard-layout">
    <form method="post" action="/nouvelle-demande" enctype="multipart/form-data" class="wizard" novalidate data-wizard data-draft-key="mandato-demande-draft" data-initial-step="${initialStep}" aria-labelledby="wizard-title">
      <h2 id="wizard-title" class="sr-only">Formulaire de demande</h2>
      ${c.csrfField(csrfToken)}
      <!-- Anti-spam accessible (pot de miel) : invisible et ignoré des technologies d'assistance -->
      <div class="hp" aria-hidden="true">
        <label for="f-website">Laissez ce champ vide</label>
        <input id="f-website" name="website" type="text" tabindex="-1" autocomplete="off">
      </div>

      <div class="callout callout--sage draft-banner" data-draft-banner hidden role="status">
        <p><strong>Brouillon repris :</strong> vos réponses précédentes ont été restaurées automatiquement.</p>
        <button type="button" class="btn btn--link btn--sm" data-draft-clear>Effacer le brouillon</button>
      </div>

      <ol class="wizard-steps" data-wizard-steps hidden aria-label="Progression du formulaire">
        ${['Bénéficiaire', 'Service', 'Pièces', 'Coordonnées'].map((label, i) => html`<li class="wizard-steps__item" data-step-indicator="${i + 1}">
          <span class="wizard-steps__num" aria-hidden="true">${i + 1}</span><span class="wizard-steps__label">${label}</span><span class="sr-only" data-step-state></span>
        </li>`)}
      </ol>
      <p class="sr-only" aria-live="polite" data-wizard-live></p>

      ${c.errorSummary(errors, FIELD_LABELS)}
      ${uploadNotice ? html`<div class="callout callout--warning" role="note">${c.icon('info')} <p>${uploadNotice}</p></div>` : ''}

      <!-- ============ ÉTAPE 1 ============ -->
      <section class="wizard-panel" data-step="1" aria-labelledby="step-1-title">
        ${stepHeader(1, 'Pour qui est cette demande ?', 'Nous adaptons notre accompagnement à votre situation.')}
        ${c.radioCards({
          name: 'beneficiary_type', legend: 'Bénéficiaire de la démarche', value: v.beneficiary_type || 'SELF', error: errors.beneficiary_type,
          options: [
            { value: 'SELF', label: 'Moi-même', hint: 'La démarche me concerne directement.', icon: 'user' },
            { value: 'PROCHE', label: 'Pour un proche', hint: 'J\u2019agis en tant qu\u2019aidant (parent, enfant, tuteur…).', icon: 'users' },
          ],
        })}
        <div class="conditional" data-show-when="beneficiary_type=PROCHE">
          <div class="grid grid--2">
            ${c.input({ name: 'beneficiary_name', label: 'Nom complet du proche', value: v.beneficiary_name, error: errors.beneficiary_name, required: true, autocomplete: 'off', extra: { 'data-required-when': 'beneficiary_type=PROCHE', minlength: 2 } })}
            ${c.input({ name: 'beneficiary_relation', label: 'Votre lien avec cette personne', value: v.beneficiary_relation, error: errors.beneficiary_relation, required: true, hint: 'Ex. : fils, fille, conjoint, tuteur légal', extra: { 'data-required-when': 'beneficiary_type=PROCHE', minlength: 2 } })}
          </div>
        </div>
        <fieldset class="fieldset field">
          <legend class="label">Besoins d\u2019accessibilité <span class="optional">(facultatif)</span></legend>
          <p class="hint">Ces informations restent confidentielles et servent uniquement à adapter notre service.</p>
          ${c.checkbox({ name: 'needs_reduced_mobility', label: 'Le bénéficiaire est à mobilité réduite ou en situation de handicap', checked: v.needs_reduced_mobility ?? (user && user.default_reduced_mobility) })}
          ${c.checkbox({ name: 'needs_home_collection', label: 'Je souhaite une collecte des documents à domicile', checked: v.needs_home_collection ?? (user && user.default_home_collection), hint: 'Un agent viendra chercher et rapporter vos pièces.' })}
          ${c.checkbox({ name: 'prefers_phone_call', label: 'Je préfère être appelé par téléphone plutôt que par écrit', checked: v.prefers_phone_call ?? (user && user.notif_call) })}
          ${c.textarea({ name: 'accessibility_notes', label: 'Précisions utiles', value: v.accessibility_notes ?? (user ? user.default_accessibility_notes : ''), rows: 3, hint: 'Ex. : fauteuil roulant, étage sans ascenseur, besoin d\u2019un interprète LSF, horaires à éviter…', extra: { maxlength: 500 } })}
        </fieldset>
        ${nav(1)}
      </section>

      <!-- ============ ÉTAPE 2 ============ -->
      <section class="wizard-panel" data-step="2" aria-labelledby="step-2-title">
        ${stepHeader(2, 'Quelle démarche souhaitez-vous ?')}
        ${serviceSelect(services, v.service_id, errors.service_id)}
        ${c.input({ name: 'target_administration', label: 'Administration concernée', value: v.target_administration, error: errors.target_administration, required: true, hint: 'Choisissez dans la liste ou saisissez librement (ex. : Mairie de Dakar-Plateau).', extra: { list: 'administrations', minlength: 2, maxlength: 120 } })}
        <datalist id="administrations">${domain.TARGET_ADMINISTRATIONS.map((a) => html`<option value="${a}"></option>`)}</datalist>
        ${c.radioCards({
          name: 'urgency', legend: 'Niveau d\u2019urgence', value: v.urgency || 'STANDARD', error: errors.urgency,
          options: [
            { value: 'STANDARD', label: 'Standard', hint: 'Délai habituel, sans supplément.', icon: 'clock' },
            { value: 'EXPRESS', label: 'Express', hint: 'Traitement prioritaire, supplément d\u2019honoraires (voir tarif).', icon: 'send' },
          ],
        })}
        ${c.textarea({ name: 'description', label: 'Décrivez votre besoin', value: v.description, error: errors.description, required: true, rows: 5, hint: 'Ex. : « Extrait d\u2019acte de naissance, né en 1985 à Thiès, pour un dossier de passeport. »', extra: { minlength: 10, maxlength: 2000 } })}
        ${nav(2)}
      </section>

      <!-- ============ ÉTAPE 3 ============ -->
      <section class="wizard-panel" data-step="3" aria-labelledby="step-3-title">
        ${stepHeader(3, 'Vos pièces justificatives')}
        <div class="callout callout--sage" data-required-checklist aria-live="polite" hidden>
          <p class="label">${c.icon('doc', { size: 20 })} Pièces à préparer pour cette démarche :</p>
          <ul data-required-checklist-list></ul>
        </div>
        ${c.radioCards({
          name: 'delivery_mode', legend: 'Mode de remise des pièces', value: v.delivery_mode || ((v.needs_home_collection ?? (user && user.default_home_collection)) ? 'COLLECTE' : 'UPLOAD'), error: errors.delivery_mode,
          options: [
            { value: 'UPLOAD', label: 'Photo ou téléversement sécurisé', hint: 'Prenez une photo ou choisissez des fichiers PDF/image.', icon: 'camera' },
            { value: 'COLLECTE', label: 'Collecte physique sur créneau', hint: 'Un agent passe à domicile ou au bureau.', icon: 'home' },
          ],
        })}
        <div class="conditional" data-show-when="delivery_mode=UPLOAD">
          <div class="upload-zone field ${errors.files ? 'field--error' : ''}" data-field="files" id="f-files">
            <p class="upload-zone__title">${c.icon('lock')} Envoi sécurisé et chiffré</p>
            <p class="hint" id="f-files-hint">Sur mobile, touchez le champ pour prendre une photo ou choisir un fichier (PDF, JPG, PNG, WEBP — photos optimisées automatiquement, 3,8 Mo max au total par envoi).</p>
            <p class="field-error" id="f-files-error"${errors.files ? '' : raw(' hidden')}>${c.icon('alert', { size: 18 })}<span>${errors.files || ''}</span></p>
            <div class="field">
              <label class="label" for="f-piece_identite">Pièce d\u2019identité du bénéficiaire <span class="optional">(1 à 2 photos ou PDF, recto/verso)</span></label>
              <input class="input input--file" id="f-piece_identite" name="piece_identite" type="file" multiple accept="image/*,application/pdf,.pdf,.jpg,.jpeg,.png,.webp" aria-describedby="f-files-hint f-files-error" data-file-input data-max-files="2">
              <ul class="file-list" data-file-list aria-live="polite"></ul>
            </div>
            <div class="field">
              <label class="label" for="f-justificatifs">Autres justificatifs <span class="optional">(jusqu\u2019à 6 photos ou fichiers)</span></label>
              <input class="input input--file" id="f-justificatifs" name="justificatifs" type="file" multiple accept="image/*,application/pdf,.pdf,.jpg,.jpeg,.png,.webp" aria-describedby="f-files-hint f-files-error" data-file-input data-max-files="6">
              <ul class="file-list" data-file-list aria-live="polite"></ul>
            </div>
          </div>
        </div>
        <div class="conditional" data-show-when="delivery_mode=COLLECTE">
          ${c.textarea({ name: 'collection_address', label: 'Adresse de collecte', value: v.collection_address, error: errors.collection_address, required: true, rows: 2, hint: 'Quartier, rue, numéro, point de repère, étage, digicode.', extra: { 'data-required-when': 'delivery_mode=COLLECTE', minlength: 8, maxlength: 300, autocomplete: 'street-address' } })}
          <div class="grid grid--2">
            ${c.input({ name: 'collection_date', label: 'Date souhaitée', type: 'date', value: v.collection_date, error: errors.collection_date, required: true, hint: 'Du lundi au samedi, à partir de demain.', extra: { min: tomorrow, max: maxDate, 'data-required-when': 'delivery_mode=COLLECTE', 'data-no-sunday': 'true' } })}
            ${c.select({ name: 'collection_slot', label: 'Créneau horaire', value: v.collection_slot, error: errors.collection_slot, required: true, options: Object.entries(domain.COLLECTION_SLOTS).map(([value, label]) => ({ value, label })), extra: { 'data-required-when': 'delivery_mode=COLLECTE' } })}
          </div>
        </div>
        ${nav(3)}
      </section>

      <!-- ============ ÉTAPE 4 ============ -->
      <section class="wizard-panel" data-step="4" aria-labelledby="step-4-title">
        ${stepHeader(4, 'Vos coordonnées et validation')}
        <div class="grid grid--2">
          ${c.input({ name: 'contact_name', label: 'Votre nom complet', value: v.contact_name ?? (user ? user.full_name : ''), error: errors.contact_name, required: true, autocomplete: 'name', extra: { minlength: 2 } })}
          ${c.input({ name: 'contact_phone', label: 'Téléphone', type: 'tel', value: v.contact_phone ?? (user ? user.phone : ''), error: errors.contact_phone, required: true, autocomplete: 'tel', hint: 'Ex. : +221 77 123 45 67', extra: { inputmode: 'tel', 'data-phone': 'true' } })}
        </div>
        ${c.checkbox({ name: 'contact_whatsapp', label: 'Ce numéro est joignable sur WhatsApp (recevoir les notifications)', checked: v.contact_whatsapp ?? (user && user.notif_whatsapp) })}
        ${c.input({ name: 'contact_email', label: 'Adresse e-mail', type: 'email', value: v.contact_email ?? (user ? user.email : ''), error: errors.contact_email, required: true, autocomplete: 'email', hint: 'Vous y recevrez votre code de suivi.' })}

        <section class="recap" aria-labelledby="recap-title">
          <h3 id="recap-title">Récapitulatif de votre demande</h3>
          <div data-recap><p class="muted">Vérifiez les informations saisies dans les étapes ci-dessus avant d\u2019envoyer.</p></div>
        </section>

        ${!user ? html`<fieldset class="fieldset field account-box">
          <legend class="label">Espace client <span class="optional">(recommandé)</span></legend>
          ${c.checkbox({ name: 'create_account', label: 'Créer mon espace client pour suivre ce dossier, signer le mandat et déposer mes pièces', checked: v.create_account })}
          <div class="conditional" data-show-when="create_account=on">
            <div class="grid grid--2">
              ${c.input({ name: 'password', label: 'Mot de passe', type: 'password', error: errors.password, required: true, autocomplete: 'new-password', hint: '10 caractères minimum, avec au moins une lettre et un chiffre.', extra: { 'data-required-when': 'create_account=on', minlength: 10 } })}
              ${c.input({ name: 'password_confirm', label: 'Confirmer le mot de passe', type: 'password', error: errors.password_confirm, required: true, autocomplete: 'new-password', extra: { 'data-required-when': 'create_account=on', 'data-match': 'password' } })}
            </div>
          </div>
          <p class="small muted">Déjà client ? <a href="/connexion?retour=/demande">Connectez-vous</a> pour retrouver vos informations.</p>
        </fieldset>` : ''}

        <details class="disclosure">
          <summary>Résumé de notre politique de confidentialité</summary>
          <p>Vos données servent uniquement à exécuter la démarche demandée. Vos pièces sont chiffrées (AES-256) et les copies de pièces d\u2019identité sont détruites après la clôture du dossier. Vous pouvez demander l\u2019accès, la rectification ou l\u2019effacement de vos données à tout moment. <a href="/confidentialite">Lire la politique complète</a>.</p>
        </details>
        ${c.checkbox({ name: 'consent', required: true, checked: v.consent, error: errors.consent,
          label: 'J\u2019accepte que Mandato traite mes données et celles du bénéficiaire pour cette démarche, et je m\u2019engage à signer le mandat de représentation.' })}

        <div class="wizard-nav wizard-nav--final">
          <button type="button" class="btn btn--secondary" data-prev hidden>← Retour</button>
          <button type="submit" class="btn btn--primary btn--lg">${c.icon('send')} Envoyer ma demande</button>
        </div>
      </section>
    </form>

    <aside class="wizard-aside" aria-labelledby="aside-title">
      <h2 id="aside-title" class="h3">${c.icon('shield')} Vos garanties</h2>
      <ul class="check-list small">
        <li>Aucun engagement avant validation de votre devis</li>
        <li>Pièces chiffrées, accès limité à votre agent</li>
        <li>Mandat légal, limité à cette démarche</li>
        <li>Un interlocuteur unique joignable par téléphone</li>
      </ul>
    </aside>
  </div>`;
}

function confirmation({ request, accountCreated }) {
  return html`<div class="container section narrow" data-clear-draft="mandato-demande-draft">
    <div class="confirm card" role="status" aria-labelledby="confirm-title">
      <span class="confirm__icon">${c.icon('check', { size: 48 })}</span>
      <h1 id="confirm-title" tabindex="-1" data-autofocus>Votre demande est bien enregistrée</h1>
      <p class="lead">Merci ${request.contact_name}. Un conseiller vous contacte sous 24 h ouvrées${request.prefers_phone_call ? ' par téléphone' : ''}.</p>
      <div class="tracking-code">
        <p class="tracking-code__label" id="code-label">Votre code de suivi</p>
        <p class="tracking-code__value" aria-labelledby="code-label"><strong>${request.reference}</strong></p>
        <button type="button" class="btn btn--secondary btn--sm" data-copy="${request.reference}" hidden>Copier le code</button>
      </div>
      <p>Conservez ce code : il vous a aussi été envoyé à <strong>${request.contact_email}</strong>.</p>
      <h2 class="h3">Prochaines étapes</h2>
      <ol class="next-steps">
        <li><strong>Signez le mandat de représentation</strong> ${accountCreated ? html`: téléchargez le modèle pré-rempli dans votre espace.` : html`: votre conseiller vous l\u2019envoie, ou notre agent l\u2019apporte lors de la collecte.`}</li>
        <li><strong>Validez le devis</strong> détaillant nos honoraires et les frais administratifs.</li>
        <li><strong>Suivez l\u2019avancement</strong> en temps réel, notifications à l\u2019appui.</li>
      </ol>
      <div class="actions">
        ${accountCreated
          ? html`<a class="btn btn--primary" href="/dossiers/${request.reference}">Accéder à mon dossier</a>`
          : html`<a class="btn btn--primary" href="/suivi">Suivre mon dossier</a> <a class="btn btn--secondary" href="/inscription">Créer mon espace client</a>`}
      </div>
    </div>
  </div>`;
}

module.exports = { demandeForm, confirmation, FIELD_LABELS };
