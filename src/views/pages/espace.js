/**
 * Vues de l'espace client (clients et aidants).
 */
'use strict';

const { html, raw } = require('../html');
const c = require('../components');
const domain = require('../../lib/domain');
const format = require('../../lib/format');

// Sélection de fichiers uniquement (sans image/* pour éviter l'option appareil photo sur mobile)
const FILE_ACCEPT = 'application/pdf,.pdf,.jpg,.jpeg,.png,.webp';

/** Actions attendues du client pour un dossier (affichées en priorité). */
function pendingActions(request, mandate, invoice) {
  const actions = [];
  const terminal = request.status === 'CLOTUREE' || request.status === 'ANNULEE';
  if (request.status === 'PIECES_MANQUANTES') actions.push({ text: 'Déposer les pièces manquantes', href: '#coffre-fort' });
  if (mandate && ['A_SIGNER', 'REFUSE'].includes(mandate.status) && !terminal) {
    actions.push({ text: mandate.status === 'REFUSE' ? 'Redéposer votre mandat signé' : 'Signer et déposer votre mandat', href: '#mandat' });
  }
  if (invoice && invoice.status === 'ENVOYE' && !terminal) actions.push({ text: 'Consulter et accepter votre devis / proforma', href: '#devis' });
  return actions;
}

function guestDossiers() {
  return html`
  <div class="page-header page-header--compact"><div class="container">
    <h1>Mes dossiers</h1>
    <p class="lead">Suivez vos démarches, signez votre mandat et récupérez vos documents en sécurité.</p>
  </div></div>
  <div class="container section narrow">
    <div class="card">
      <h2 class="h3">Accéder à vos dossiers</h2>
      <p>Connectez-vous pour retrouver l\u2019ensemble de vos démarches, ou suivez un dossier avec son code unique.</p>
      <div class="actions">
        <a class="btn btn--primary" href="/connexion?retour=/dossiers">${c.icon('user', { size: 20 })} Se connecter</a>
        <a class="btn btn--secondary" href="/suivi">${c.icon('search', { size: 20 })} Suivre avec un code</a>
        <a class="btn btn--link" href="/nouvelle-demande">${c.icon('plus', { size: 20 })} Nouvelle démarche</a>
      </div>
    </div>
  </div>`;
}

/* ================================================================== */
/* Tableau de bord (Mes dossiers)                                      */
/* ================================================================== */
function dashboard({ user, items, filter = '', notifications, csrfToken, claimError }) {
  const filters = [
    { key: '', label: 'Tous' },
    { key: 'EN_COURS', label: 'En cours' },
    { key: 'EN_ATTENTE', label: 'En attente' },
    { key: 'TERMINES', label: 'Terminés' },
  ];
  return html`
  <div class="page-header page-header--compact"><div class="container">
    <h1>Mes dossiers</h1>
    <p class="lead">Bonjour ${user.full_name}${user.role === 'aidant' ? ' — espace aidant' : ''}.</p>
  </div></div>
  <div class="container section">
    <div class="toolbar">
      <h2 class="toolbar__title">Suivi de vos démarches <span class="count">(${items.length})</span></h2>
      <a class="btn btn--primary" href="/nouvelle-demande">${c.icon('plus')} Nouvelle démarche</a>
    </div>

    <nav class="filters" aria-label="Filtrer mes dossiers par statut">
      <ul class="filters__list">
        ${filters.map((f) => html`<li><a class="chip" href="/dossiers${f.key ? `?statut=${f.key}` : ''}"${filter === f.key ? raw(' aria-current="true"') : ''}>${f.label}</a></li>`)}
      </ul>
    </nav>

    ${items.length ? html`<ul class="dossier-list list-plain">
      ${items.map(({ request: r, actions }) => html`<li class="dossier-card ${actions.length ? 'dossier-card--action' : ''}">
        <article aria-labelledby="dossier-${r.id}">
          <div class="dossier-card__head">
            <div>
              <p class="dossier-card__ref">${r.reference}</p>
              <h3 id="dossier-${r.id}" class="dossier-card__title">${r.service_name}</h3>
              ${r.beneficiary_type === 'PROCHE' ? html`<p class="small">${c.icon('users', { size: 18 })} Pour ${r.beneficiary_name}</p>` : ''}
            </div>
            ${c.statusBadge(r.status)}
          </div>
          ${c.progress(r.status)}
          ${actions.length ? html`<div class="action-required">
            <p><strong>${c.icon('alert', { size: 20 })} Action requise :</strong></p>
            <ul>${actions.map((a) => html`<li><a href="/dossiers/${r.reference}${a.href}">${a.text}</a></li>`)}</ul>
          </div>` : ''}
          <p class="dossier-card__foot">
            <span class="small muted">Mis à jour le ${format.dateTime(r.updated_at)}</span>
            <a class="btn btn--secondary btn--sm" href="/dossiers/${r.reference}">Ouvrir le dossier<span class="sr-only"> ${r.reference}</span></a>
          </p>
        </article>
      </li>`)}
    </ul>` : c.emptyState(filter ? 'Aucun dossier dans cette catégorie.' : 'Vous n\u2019avez pas encore de dossier.', html`<a class="btn btn--primary" href="/nouvelle-demande">Démarrer une démarche</a>`)}

    <div class="grid grid--2 section">
      <section class="card" aria-labelledby="notif-title">
        <h2 id="notif-title" class="h3">${c.icon('info')} Derniers messages</h2>
        ${notifications.length ? html`<ul class="notif-list list-plain">
          ${notifications.map((n) => html`<li><p class="small muted">${format.dateTime(n.created_at)} · ${n.channel === 'WHATSAPP' ? 'WhatsApp' : n.channel === 'EMAIL' ? 'E-mail' : n.channel === 'APPEL' ? 'Appel' : 'SMS'}</p><p><strong>${n.subject}</strong></p><p>${n.body}</p></li>`)}
        </ul>` : html`<p class="muted">Aucun message pour le moment.</p>`}
      </section>
      <section class="card" aria-labelledby="claim-title">
        <h2 id="claim-title" class="h3">${c.icon('search')} Rattacher un dossier</h2>
        <p class="small">Vous avez fait une demande sans être connecté ? Rattachez-la à votre espace (l\u2019e-mail de la demande doit être celui de votre compte).</p>
        ${claimError ? html`<div class="error-summary" role="alert" tabindex="-1" data-autofocus><p>${claimError}</p></div>` : ''}
        <form method="post" action="/dossiers/rattacher" class="form" novalidate data-validate>
          ${c.csrfField(csrfToken)}
          ${c.input({ name: 'reference', label: 'Code de suivi', required: true, hint: 'Ex. : REQ-2026-K7P4', extra: { autocapitalize: 'characters', spellcheck: 'false' } })}
          ${c.input({ name: 'phone', label: 'Téléphone indiqué lors de la demande', type: 'tel', required: true, autocomplete: 'tel', extra: { 'data-phone': 'true' } })}
          <button type="submit" class="btn btn--secondary">Rattacher</button>
        </form>
      </section>
    </div>
  </div>`;
}

/* ================================================================== */
/* Détail d'un dossier                                                 */
/* ================================================================== */
function documentRows(docs, emptyText) {
  if (!docs.length) return html`<p class="muted">${emptyText}</p>`;
  return html`<ul class="doc-list list-plain">
    ${docs.map((d) => html`<li class="doc-item ${d.purged_at ? 'doc-item--purged' : ''}">
      ${c.icon(d.purged_at ? 'trash' : 'doc')}
      <div class="doc-item__body">
        <p class="doc-item__name">${d.original_name}</p>
        <p class="small muted">${domain.DOCUMENT_CATEGORIES[d.category]} · ${d.purged_at ? `détruit le ${format.date(d.purged_at)}` : `${format.fileSize(d.size_bytes)} · ${format.date(d.created_at)}`}</p>
      </div>
      ${d.purged_at ? html`<span class="badge badge--neutral">Détruit</span>`
        : html`<a class="btn btn--secondary btn--sm" href="/documents/${d.id}/telecharger">${c.icon('download', { size: 20 })} Télécharger<span class="sr-only"> ${d.original_name}</span></a>`}
    </li>`)}
  </ul>`;
}

function timelineList(timeline, { staff = false } = {}) {
  if (!timeline.length) return html`<p class="muted">Aucun événement.</p>`;
  return html`<ol class="timeline">
    ${timeline.map((t) => html`<li class="timeline__item">
      <span class="timeline__dot" aria-hidden="true"></span>
      <div class="timeline__content">
        <p class="timeline__meta"><time datetime="${t.created_at}">${format.dateTime(t.created_at)}</time>
          · ${t.author_name ? (staff || !['agent', 'admin'].includes(t.author_role) ? t.author_name : `${t.author_name}, votre conseiller`) : 'Système'}</p>
        ${t.from_status !== t.to_status ? html`<p class="timeline__status">${t.from_status ? html`${c.statusBadge(t.from_status)} <span aria-hidden="true">→</span><span class="sr-only">devient</span> ` : ''}${c.statusBadge(t.to_status)}</p>` : ''}
        ${t.public_comment ? html`<p>${staff ? html`<span class="badge badge--info badge--sm">Public</span> ` : ''}${t.public_comment}</p>` : ''}
        ${staff && t.internal_note ? html`<p class="internal-note"><span class="badge badge--neutral badge--sm">Note interne</span> ${t.internal_note}</p>` : ''}
      </div>
    </li>`)}
  </ol>`;
}

function requestDetails(r, { showContact = true } = {}) {
  return html`<dl class="details-list">
    <div><dt>Service</dt><dd>${r.service_name}</dd></div>
    <div><dt>Bénéficiaire</dt><dd>${r.beneficiary_name}${r.beneficiary_type === 'PROCHE' ? ` (demande faite par ${r.contact_name}, ${r.beneficiary_relation})` : ''}</dd></div>
    <div><dt>Administration</dt><dd>${r.target_administration}</dd></div>
    <div><dt>Urgence</dt><dd>${r.urgency === 'EXPRESS' ? 'Express' : 'Standard'}</dd></div>
    <div><dt>Description</dt><dd>${r.description}</dd></div>
    <div><dt>Remise des pièces</dt><dd>${r.delivery_mode === 'COLLECTE'
      ? `Collecte le ${format.date(r.collection_date)}, ${domain.COLLECTION_SLOTS[r.collection_slot] || ''} — ${r.collection_address}`
      : 'Téléversement sécurisé'}</dd></div>
    <div><dt>Accessibilité</dt><dd>${[
      r.needs_reduced_mobility && 'Mobilité réduite / handicap',
      r.needs_home_collection && 'Collecte à domicile',
      r.prefers_phone_call && 'Préfère être appelé',
    ].filter(Boolean).join(', ') || 'Aucun besoin spécifique'}${r.accessibility_notes ? ` — ${r.accessibility_notes}` : ''}</dd></div>
    ${showContact
      ? html`<div><dt>Contact</dt><dd>${r.contact_name} · ${r.contact_phone}${r.contact_whatsapp ? ' (WhatsApp)' : ''} · ${r.contact_email}</dd></div>`
      : html`<div><dt>Demandeur</dt><dd>${r.contact_name} <span class="small muted">(coordonnées réservées à l\u2019administrateur)</span></dd></div>`}
    <div><dt>Créée le</dt><dd>${format.dateTime(r.created_at)}</dd></div>
  </dl>`;
}

function dossier({ request: r, mandate, documents, invoice, timeline, notifications = [], csrfToken }) {
  const actions = pendingActions(r, mandate, invoice);
  const teamDocs = documents.filter((d) => d.direction === 'EQUIPE_VERS_CLIENT');
  const myDocs = documents.filter((d) => d.direction === 'CLIENT_VERS_EQUIPE');
  const closed = r.status === 'CLOTUREE' || r.status === 'ANNULEE';
  const canDepositMandate = mandate && mandate.status !== 'VALIDE' && !closed;

  return html`
  <div class="page-header page-header--compact"><div class="container">
    <nav aria-label="Fil d\u2019Ariane" class="breadcrumb"><ol><li><a href="/dossiers">Mes dossiers</a></li><li aria-current="page">Dossier ${r.reference}</li></ol></nav>
    <div class="toolbar">
      <div>
        <h1>Dossier ${r.reference}</h1>
        <p class="lead">${r.service_name}${r.beneficiary_type === 'PROCHE' ? ` — pour ${r.beneficiary_name}` : ''}</p>
      </div>
      ${c.statusBadge(r.status)}
    </div>
  </div></div>

  <div class="container section">
    ${c.cardCollapsible({
      titleId: 'avancement-title',
      title: 'Avancement',
      open: true,
      body: html`
      ${c.progress(r.status, { detailed: true })}
      <p>${domain.STATUSES[r.status].clientHint}</p>
      ${r.agent_name ? html`<p class="small">${c.icon('user', { size: 18 })} Votre agent : <strong>${r.agent_name}</strong></p>` : ''}`,
    })}

    ${actions.length ? html`<section class="callout callout--warning" aria-labelledby="actions-title">
      <h2 id="actions-title" class="h3">${c.icon('alert')} Ce que nous attendons de vous</h2>
      <ul>${actions.map((a) => html`<li><a href="${a.href}">${a.text}</a></li>`)}</ul>
    </section>` : ''}

    <nav class="tabs-nav" aria-label="Sections du dossier">
      <ul class="list-plain">
        <li><a href="#mandat">Mandat</a></li>
        <li><a href="#coffre-fort">Coffre-fort</a></li>
        <li><a href="#devis">Devis</a></li>
        <li><a href="#echanges">Échanges</a></li>
        <li><a href="#historique">Timeline</a></li>
        <li><a href="#infos">Demande</a></li>
      </ul>
    </nav>

    ${c.cardsControls()}

    <div class="grid grid--2-1">
      <div>
        <!-- Mandat -->
        ${c.cardCollapsible({
          id: 'mandat',
          titleId: 'mandat-title',
          iconName: 'pen',
          title: 'Mandat de représentation',
          badge: mandate ? c.toneBadge(domain.MANDATE_STATUSES, mandate.status) : '',
          open: !mandate || mandate.status !== 'VALIDE',
          body: html`
          ${mandate && mandate.status === 'REFUSE' ? html`<div class="callout callout--danger" role="note"><p><strong>Motif du refus :</strong> ${mandate.rejection_reason}</p></div>` : ''}
          ${mandate && mandate.status === 'VALIDE' ? html`<p>${c.icon('check')} Votre mandat a été validé le ${format.date(mandate.reviewed_at)}. Nous sommes autorisés à agir en votre nom pour cette démarche.</p>` : html`
          <ol class="mandate-steps">
            <li>
              <p><strong>Téléchargez le modèle pré-rempli</strong> à votre nom (${mandate ? mandate.mandator_name : ''}).</p>
              <a class="btn btn--secondary" href="/dossiers/${r.reference}/mandat/modele.pdf">${c.icon('download')} Télécharger le modèle (PDF)</a>
            </li>
            <li><p><strong>Imprimez et signez</strong> avec la mention « Bon pour mandat ». Impossible de signer ? Une empreinte ou la signature du représentant légal est acceptée.</p></li>
            <li>
              <p><strong>Déposez le mandat signé</strong> (fichier PDF ou image).</p>
              ${canDepositMandate ? html`<form method="post" action="/dossiers/${r.reference}/mandat" enctype="multipart/form-data" class="form form--inline-upload" novalidate>
                ${c.csrfField(csrfToken)}
                <div class="field">
                  <label class="label" for="f-mandat">Fichier du mandat signé</label>
                  <input class="input input--file" id="f-mandat" name="mandat" type="file" accept="${FILE_ACCEPT}" required aria-describedby="f-mandat-hint" data-file-input data-max-files="1">
                  <p class="hint" id="f-mandat-hint">Sélectionnez un fichier PDF, JPG, PNG ou WEBP (10 Mo max).</p>
                  <ul class="file-list" data-file-list aria-live="polite"></ul>
                </div>
                <button type="submit" class="btn btn--primary">${c.icon('upload')} Déposer mon mandat</button>
              </form>` : ''}
              ${mandate && mandate.status === 'DEPOSE' ? html`<p class="small">${c.icon('clock', { size: 18 })} Mandat déposé : notre équipe le vérifie. Vous pouvez le remplacer si besoin.</p>` : ''}
            </li>
          </ol>`}`,
        })}

        <!-- Coffre-fort -->
        ${c.cardCollapsible({
          id: 'coffre-fort',
          titleId: 'vault-title',
          iconName: 'lock',
          title: `Coffre-fort documentaire (${documents.length})`,
          open: r.status === 'PIECES_MANQUANTES' || !closed,
          body: html`
          <p class="small muted">Tous les fichiers sont chiffrés (AES-256-GCM). Les copies de pièces d\u2019identité sont détruites après la clôture.</p>
          <h3 class="h4">Documents remis par notre équipe</h3>
          ${documentRows(teamDocs, 'Les récépissés et documents finaux apparaîtront ici.')}
          <h3 class="h4">Pièces que vous avez transmises</h3>
          ${documentRows(myDocs, 'Aucune pièce transmise pour le moment.')}
          ${!closed ? html`<form method="post" action="/dossiers/${r.reference}/documents" enctype="multipart/form-data" class="form upload-zone" novalidate>
            ${c.csrfField(csrfToken)}
            <h3 class="h4">${c.icon('upload')} Ajouter des pièces${r.status === 'PIECES_MANQUANTES' ? ' manquantes' : ''}</h3>
            ${c.select({ name: 'category', label: 'Type de document', required: true, value: r.status === 'PIECES_MANQUANTES' ? '' : 'JUSTIFICATIF',
              options: domain.CLIENT_UPLOAD_CATEGORIES.map((k) => ({ value: k, label: domain.DOCUMENT_CATEGORIES[k] })) })}
            <div class="field">
              <label class="label" for="f-fichiers">Fichiers</label>
              <input class="input input--file" id="f-fichiers" name="fichiers" type="file" multiple accept="${FILE_ACCEPT}" required aria-describedby="f-fichiers-hint" data-file-input data-max-files="8">
              <p class="hint" id="f-fichiers-hint">Sélectionnez jusqu\u2019à 8 fichiers (PDF, JPG, PNG, WEBP — 10 Mo max chacun).</p>
              <ul class="file-list" data-file-list aria-live="polite"></ul>
            </div>
            <button type="submit" class="btn btn--primary">${c.icon('upload')} Envoyer de manière sécurisée</button>
          </form>` : ''}`,
        })}

        <!-- Fil d'échanges -->
        ${c.cardCollapsible({
          id: 'echanges',
          titleId: 'echanges-title',
          iconName: 'info',
          title: `Fil d\u2019échanges & notifications (${notifications.length})`,
          open: false,
          body: notifications.length ? html`<ul class="notif-list list-plain">
            ${notifications.map((n) => html`<li><p class="small muted">${format.dateTime(n.created_at)} · ${n.channel}</p><p><strong>${n.subject}</strong></p><p>${n.body}</p></li>`)}
          </ul>` : html`<p class="muted">Aucune notification envoyée pour ce dossier pour le moment.</p>`,
        })}

        <!-- Historique -->
        ${c.cardCollapsible({
          id: 'historique',
          titleId: 'history-title',
          iconName: 'clock',
          title: `Timeline du dossier (${timeline.length})`,
          open: false,
          body: timelineList(timeline),
        })}
      </div>

      <div>
        <!-- Devis / Proforma & Facture -->
        ${c.cardCollapsible({
          id: 'devis',
          titleId: 'devis-title',
          iconName: 'doc',
          title: invoice && invoice.status === 'PAYE' ? 'Facture acquittée' : 'Devis / Proforma',
          badge: invoice && invoice.status !== 'BROUILLON' ? c.toneBadge(domain.INVOICE_STATUSES, invoice.status) : '',
          open: Boolean(invoice && (invoice.status === 'ENVOYE' || invoice.status === 'PAYE')),
          body: invoice && invoice.status !== 'BROUILLON' ? html`
            <p class="small muted">N° ${invoice.number}</p>
            ${c.invoiceTable(invoice)}
            ${invoice.notes ? html`<p class="small">${invoice.notes}</p>` : ''}
            <p class="actions">
              <a class="btn btn--secondary btn--sm" href="/dossiers/${r.reference}/devis/pdf">${c.icon('download', { size: 18 })} Télécharger ${invoice.status === 'PAYE' ? 'la facture (PDF)' : 'le devis / proforma (PDF)'}</a>
            </p>
            ${invoice.status === 'PAYE' ? html`<p class="small callout callout--sage">${c.icon('check', { size: 18 })} Paiement enregistré${invoice.paid_at ? ` le ${format.date(invoice.paid_at)}` : ''} : votre facture acquittée est disponible ci-dessus.</p>` : ''}
            ${invoice.status === 'ENVOYE' && !closed ? html`<form method="post" action="/dossiers/${r.reference}/devis/accepter">
              ${c.csrfField(csrfToken)}
              <button type="submit" class="btn btn--success btn--block">${c.icon('check')} J\u2019accepte ce devis / proforma</button>
              <p class="small muted">Votre facture acquittée vous sera envoyée dès l\u2019enregistrement du paiement.</p>
            </form>` : ''}`
          : html`<p class="muted">Votre devis / proforma est en préparation : il vous sera automatiquement envoyé après la validation de votre mandat de représentation.</p>`,
        })}

        ${c.cardCollapsible({
          id: 'infos',
          titleId: 'infos-title',
          iconName: 'folder',
          title: 'Ma demande',
          open: false,
          body: requestDetails(r),
        })}
      </div>
    </div>
  </div>`;
}

/* ================================================================== */
/* Onglet 4 — Profil & Aide                                            */
/* ================================================================== */
function profil({ user, csrfToken, unreadCount = 0 }) {
  return html`
  <div class="page-header page-header--compact"><div class="container">
    <h1>Mon profil</h1>
    <p class="lead">${user ? `Connecté en tant que ${user.full_name} (${domain.ROLES[user.role]}).` : 'Gérez votre compte et vos préférences d\u2019accessibilité.'}</p>
  </div></div>
  <div class="container section">
    ${c.cardsControls()}
    <div class="grid grid--2">
      <div>
        ${user ? html`${c.cardCollapsible({
          id: 'profil-infos',
          titleId: 'profile-info-title',
          iconName: 'user',
          title: 'Mon profil',
          badge: html`<span class="badge badge--info">${domain.ROLES[user.role]}</span>`,
          open: true,
          body: html`
          <dl class="details-list">
            <div><dt>Nom complet</dt><dd>${user.full_name}</dd></div>
            <div><dt>E-mail</dt><dd>${user.email}</dd></div>
            <div><dt>Téléphone</dt><dd>${user.phone || 'Non renseigné'}</dd></div>
          </dl>
          ${user.isStaff ? html`<div class="actions section-sm">
            <a class="btn btn--primary" href="/agent">${c.icon('mapPin')} Mode Agent Terrain</a>
            <a class="btn btn--secondary" href="/admin">${c.icon('users')} Back-office complet</a>
          </div>` : ''}
          <div class="actions section-sm">
            <a class="btn btn--secondary" href="/notifications">${c.icon('bell', { size: 20 })} Centre de notifications mobiles${unreadCount ? ` (${unreadCount})` : ''}</a>
          </div>`,
        })}

        ${c.cardCollapsible({
          id: 'profil-preferences',
          titleId: 'prefs-title',
          iconName: 'access',
          title: 'Préférences & accessibilité',
          open: false,
          body: html`
          <p class="small muted">Ces options pré-remplissent vos prochaines demandes et guident nos agents.</p>
          <form method="post" action="/profil/preferences" class="form" novalidate data-validate>
            ${c.csrfField(csrfToken)}
            ${c.input({ name: 'phone', label: 'Téléphone principal', type: 'tel', value: user.phone || '', autocomplete: 'tel', extra: { 'data-phone': 'true' } })}
            <fieldset class="fieldset field">
              <legend class="label">Canaux de notification préférés</legend>
              ${c.checkbox({ name: 'notif_email', label: 'E-mail', checked: user.notif_email })}
              ${c.checkbox({ name: 'notif_whatsapp', label: 'WhatsApp', checked: user.notif_whatsapp })}
              ${c.checkbox({ name: 'notif_sms', label: 'SMS', checked: user.notif_sms })}
              ${c.checkbox({ name: 'notif_call', label: 'Appel vocal / téléphonique prioritaire', checked: user.notif_call })}
            </fieldset>
            <fieldset class="fieldset field">
              <legend class="label">Accessibilité par défaut</legend>
              ${c.checkbox({ name: 'default_reduced_mobility', label: 'Mobilité réduite ou situation de handicap', checked: user.default_reduced_mobility })}
              ${c.checkbox({ name: 'default_home_collection', label: 'Collecte des pièces à domicile souhaitée', checked: user.default_home_collection })}
              ${c.textarea({ name: 'default_accessibility_notes', label: 'Précisions habituelles', value: user.default_accessibility_notes || '', rows: 2, extra: { maxlength: 500 } })}
            </fieldset>
            <button type="submit" class="btn btn--primary">Enregistrer mes préférences</button>
          </form>`,
        })}

        <div class="card">
          <form method="post" action="/deconnexion">
            ${c.csrfField(csrfToken)}
            <button type="submit" class="btn btn--danger-outline btn--block">Se déconnecter</button>
          </form>
        </div>`
        : c.cardCollapsible({
          id: 'profil-compte',
          titleId: 'auth-card-title',
          iconName: 'user',
          title: 'Mon compte',
          open: true,
          body: html`
          <p>Connectez-vous pour suivre vos démarches, accéder à votre coffre-fort chiffré et enregistrer vos préférences d\u2019accessibilité.</p>
          <div class="actions">
            <a class="btn btn--primary" href="/connexion?retour=/profil">Se connecter</a>
            <a class="btn btn--secondary" href="/inscription">Créer mon espace</a>
          </div>`,
        })}
      </div>

      <div>
        ${c.cardCollapsible({
          id: 'profil-app',
          titleId: 'pwa-card-title',
          iconName: 'download',
          title: 'Application mobile & fichiers locaux',
          open: false,
          body: html`<div data-pwa-card>
          <p class="small">Installez Mandato sur votre téléphone ou supprimez à tout moment tous les fichiers hors-ligne et données stockées sur cet appareil.</p>
          <div class="actions">
            <button type="button" class="btn btn--primary btn--sm" data-install-trigger hidden>${c.icon('download', { size: 18 })} Installer l\u2019application</button>
            <button type="button" class="btn btn--danger-outline btn--sm" data-reset-pwa>${c.icon('trash', { size: 18 })} Supprimer fichiers & réinitialiser l\u2019app</button>
          </div>
          <p class="small muted" role="status" aria-live="polite" data-pwa-reset-status></p>
          </div>`,
        })}
      </div>
    </div>
  </div>`;
}

function notificationsPage({ user, list, csrfToken }) {
  const unreadCount = list.filter((n) => n.unread).length;
  return html`
  <div class="page-header page-header--compact"><div class="container">
    <div class="toolbar">
      <div>
        <h1>Notifications mobiles</h1>
        <p class="lead">${unreadCount ? `${unreadCount} notification(s) non lue(s)` : 'Toutes vos notifications sont à jour.'}</p>
      </div>
      ${unreadCount ? html`<form method="post" action="/notifications/tout-lu">
        ${c.csrfField(csrfToken)}
        <button type="submit" class="btn btn--secondary btn--sm">${c.icon('check', { size: 18 })} Tout marquer comme lu</button>
      </form>` : ''}
    </div>
  </div></div>
  <div class="container section narrow">
    <section class="card callout--sage" aria-labelledby="mobile-push-title" data-mobile-notif-box>
      <div class="card__head">
        <h2 id="mobile-push-title" class="h3">${c.icon('bell')} Alertes sur votre téléphone</h2>
        <span class="badge badge--neutral badge--sm" data-mobile-notif-status>Vérification…</span>
      </div>
      <p class="small">Activez les notifications mobiles pour recevoir une alerte sur votre téléphone dès qu\u2019un dossier change de statut, qu\u2019un devis arrive ou qu\u2019une pièce est attendue${user.isStaff ? ' (ou dès qu\u2019un client dépose une demande)' : ''}.</p>
      <div class="actions">
        <button type="button" class="btn btn--primary" data-enable-mobile-notif hidden>${c.icon('bell', { size: 20 })} Activer sur cet appareil</button>
        <button type="button" class="btn btn--secondary btn--sm" data-test-mobile-notif hidden>${c.icon('send', { size: 18 })} Tester une notification</button>
      </div>
      <p class="small muted" data-mobile-notif-hint></p>
    </section>

    ${list.length ? html`<ul class="notif-list list-plain">
      ${list.map((n) => html`<li class="card notif-item ${n.unread ? 'notif-item--unread' : ''}">
        <div class="dossier-card__head">
          <p class="small muted"><time datetime="${n.created_at}">${format.dateTime(n.created_at)}</time> · ${n.channels.join(', ')}</p>
          ${n.unread ? html`<span class="badge badge--info badge--sm">Nouveau</span>` : html`<span class="small muted">Lu</span>`}
        </div>
        <h2 class="h4">${n.subject}</h2>
        <p>${n.body}</p>
        <div class="actions">
          ${n.request_reference ? html`<a class="btn btn--secondary btn--sm" href="${n.url}">Ouvrir ${n.request_reference}</a>` : ''}
          ${n.unread ? html`<form method="post" action="/notifications/${n.id}/lu" class="inline-form">
            ${c.csrfField(csrfToken)}
            <button type="submit" class="btn btn--ghost btn--sm">${c.icon('check', { size: 18 })} Marquer comme lu</button>
          </form>` : ''}
        </div>
      </li>`)}
    </ul>` : c.emptyState('Aucune notification pour le moment.')}
  </div>`;
}

module.exports = { dashboard, guestDossiers, dossier, profil, notificationsPage, pendingActions, documentRows, timelineList, requestDetails, FILE_ACCEPT };
