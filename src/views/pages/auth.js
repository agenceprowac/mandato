/**
 * Vues d'authentification : connexion et inscription.
 */
'use strict';

const { html } = require('../html');
const c = require('../components');

function login({ values = {}, error, retour, csrfToken }) {
  return html`<div class="container section narrow">
    <div class="card">
      <h1>Se connecter</h1>
      <p class="muted">Accédez à vos dossiers, à votre mandat et à votre coffre-fort documentaire.</p>
      ${error ? html`<div class="error-summary" role="alert" tabindex="-1" data-autofocus><p>${c.icon('alert')} ${error}</p></div>` : ''}
      <form method="post" action="/connexion" class="form" novalidate data-validate>
        ${c.csrfField(csrfToken)}
        <input type="hidden" name="retour" value="${retour || ''}">
        ${c.input({ name: 'email', label: 'Adresse e-mail', type: 'email', value: values.email, required: true, autocomplete: 'username' })}
        ${c.input({ name: 'password', label: 'Mot de passe', type: 'password', required: true, autocomplete: 'current-password' })}
        <button type="submit" class="btn btn--primary btn--block">Se connecter</button>
      </form>
      <p class="center">Pas encore de compte ? <a href="/inscription">Créer mon espace client</a></p>
      <p class="center small muted">Mot de passe oublié ? Appelez-nous : un conseiller vérifiera votre identité et réinitialisera votre accès.</p>
    </div>
  </div>`;
}

function register({ values = {}, errors = {}, csrfToken }) {
  return html`<div class="container section narrow">
    <div class="card">
      <h1>Créer mon espace client</h1>
      <p class="muted">Gratuit et sans engagement. Votre espace vous permet de suivre vos dossiers et d\u2019échanger vos documents en sécurité.</p>
      ${c.errorSummary(errors, { full_name: 'Nom', email: 'E-mail', phone: 'Téléphone', password: 'Mot de passe', password_confirm: 'Confirmation' })}
      <form method="post" action="/inscription" class="form" novalidate data-validate>
        ${c.csrfField(csrfToken)}
        ${c.radioCards({ name: 'role', legend: 'Vous êtes', value: values.role || 'client', options: [
          { value: 'client', label: 'Particulier', hint: 'Je fais des démarches pour moi.', icon: 'user' },
          { value: 'aidant', label: 'Aidant', hint: 'J\u2019accompagne un ou plusieurs proches.', icon: 'users' },
        ] })}
        ${c.input({ name: 'full_name', label: 'Nom complet', value: values.full_name, error: errors.full_name, required: true, autocomplete: 'name', extra: { minlength: 2 } })}
        ${c.input({ name: 'email', label: 'Adresse e-mail', type: 'email', value: values.email, error: errors.email, required: true, autocomplete: 'email' })}
        ${c.input({ name: 'phone', label: 'Téléphone', type: 'tel', value: values.phone, error: errors.phone, autocomplete: 'tel', extra: { inputmode: 'tel', 'data-phone': 'true' } })}
        ${c.input({ name: 'password', label: 'Mot de passe', type: 'password', error: errors.password, required: true, autocomplete: 'new-password', hint: '10 caractères minimum, avec au moins une lettre et un chiffre.', extra: { minlength: 10 } })}
        ${c.input({ name: 'password_confirm', label: 'Confirmer le mot de passe', type: 'password', error: errors.password_confirm, required: true, autocomplete: 'new-password', extra: { 'data-match': 'password' } })}
        <button type="submit" class="btn btn--primary btn--block">Créer mon espace</button>
      </form>
      <p class="center">Déjà inscrit ? <a href="/connexion">Se connecter</a></p>
    </div>
  </div>`;
}

module.exports = { login, register };
