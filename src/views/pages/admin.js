/**
 * Vues du back-office (agents et administrateurs).
 */
'use strict';

const { html, raw } = require('../html');
const c = require('../components');
const domain = require('../../lib/domain');
const format = require('../../lib/format');
const espace = require('./espace');

function accessIcons(r) {
  const items = [];
  if (r.needs_reduced_mobility) items.push(html`<span class="a11y-flag" title="Mobilité réduite / handicap">${c.icon('access', { size: 18 })}<span class="sr-only">Mobilité réduite</span></span>`);
  if (r.needs_home_collection || r.delivery_mode === 'COLLECTE') items.push(html`<span class="a11y-flag" title="Collecte physique">${c.icon('home', { size: 18 })}<span class="sr-only">Collecte physique</span></span>`);
  if (r.prefers_phone_call) items.push(html`<span class="a11y-flag" title="Préfère être appelé">${c.icon('phone', { size: 18 })}<span class="sr-only">Préfère être appelé</span></span>`);
  return items.length ? html`<span class="a11y-flags">${items}</span>` : '';
}

function adminNav(user, current) {
  return html`<nav class="admin-nav" aria-label="Back-office">
    <ul class="list-plain">
      <li><a href="/agent"${current === 'agent' ? raw(' aria-current="page"') : ''}>${c.icon('mapPin', { size: 18 })}<span>Missions<span class="mobile-sr-only"> terrain</span></span></a></li>
      <li><a href="/admin"${current === 'dossiers' ? raw(' aria-current="page"') : ''}>${c.icon('folder', { size: 18 })}<span><span class="mobile-sr-only">Tous les </span>Dossiers</span></a></li>
      ${user.role === 'admin' ? html`<li><a href="/admin/services"${current === 'services' ? raw(' aria-current="page"') : ''}>${c.icon('grid', { size: 18 })}<span>Services<span class="mobile-sr-only"> & tarifs</span></span></a></li>` : ''}
      ${user.role === 'admin' ? html`<li><a href="/admin/parametres"${current === 'parametres' ? raw(' aria-current="page"') : ''}>${c.icon('settings', { size: 18 })}<span>Paramètres<span class="mobile-sr-only"> & assistance</span></span></a></li>` : ''}
      ${user.role === 'admin' ? html`<li><a href="/admin/utilisateurs"${current === 'users' ? raw(' aria-current="page"') : ''}>${c.icon('users', { size: 18 })}<span>Utilisateurs<span class="mobile-sr-only"> & rôles</span></span></a></li>` : ''}
    </ul>
    <p class="small muted">Connecté en tant que <strong>${user.full_name}</strong> (${domain.ROLES[user.role]})</p>
  </nav>`;
}

function mapUrlFor(r) {
  const dest = r.collection_address || r.target_administration;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(dest)}`;
}

/* ================================================================== */
/* Mode Agent Terrain Mobile (/agent)                                  */
/* ================================================================== */
function agentDashboard({ user, items, filter = '', counts = null }) {
  const isAdmin = user.role === 'admin';
  const filters = [
    { key: '', label: counts ? `Actives (${counts.active})` : 'Actives' },
    { key: 'collecte', label: counts ? `Collectes / terrain (${counts.collecte})` : 'Collectes / terrain' },
    { key: 'terminees', label: counts ? `Terminées (${counts.terminees})` : 'Terminées' },
  ];
  return html`
  <div class="page-header page-header--compact"><div class="container container--wide">
    <h1>Mode Agent Terrain</h1>
    ${adminNav(user, 'agent')}
  </div></div>
  <div class="container container--wide section">
    <nav class="filters" aria-label="Filtrer les missions">
      <ul class="filters__list">
        ${filters.map((f) => html`<li><a class="chip" href="/agent${f.key ? `?filtre=${f.key}` : ''}"${filter === f.key ? raw(' aria-current="true"') : ''}>${f.label}</a></li>`)}
      </ul>
    </nav>
    <p class="small muted" role="status">${items.length} mission(s)${filter === 'collecte' ? ' — affiche uniquement les dossiers avec collecte à domicile (voir « Actives » pour toutes les demandes).' : ''}</p>

    ${items.length ? html`<ul class="dossier-list list-plain">
      ${items.map((r) => {
        const address = r.collection_address || r.target_administration;
        const isCollecte = r.delivery_mode === 'COLLECTE' || r.needs_home_collection;
        return html`<li class="dossier-card ${r.urgency === 'EXPRESS' ? 'dossier-card--action' : ''}">
          <article aria-labelledby="mission-${r.id}">
            <div class="dossier-card__head">
              <div>
                <p class="dossier-card__ref">${r.reference} ${r.urgency === 'EXPRESS' ? html`<span class="badge badge--danger badge--sm">Express</span>` : ''} <span class="badge badge--neutral badge--sm">${isCollecte ? 'Collecte' : 'En ligne'}</span> ${accessIcons(r)}</p>
                <h2 id="mission-${r.id}" class="dossier-card__title">${r.service_name}</h2>
                <p class="small"><strong>${r.beneficiary_name}</strong>${r.beneficiary_type === 'PROCHE' ? ` (aidant : ${r.contact_name})` : ''}${r.agent_name ? ` · Agent : ${r.agent_name}` : ' · Non affecté'}</p>
              </div>
              ${c.statusBadge(r.status)}
            </div>
            <p class="mission-address">${c.icon('mapPin', { size: 18 })} <span>${address}${r.collection_date ? ` · ${format.date(r.collection_date)} (${domain.COLLECTION_SLOTS[r.collection_slot] || ''})` : ''}</span></p>
            ${r.accessibility_notes ? html`<p class="small callout callout--sage">${r.accessibility_notes}</p>` : ''}
            <div class="mission-actions mission-actions--compact">
              ${isAdmin && r.contact_phone ? html`<a class="btn btn--secondary btn--sm" href="tel:${r.contact_phone.replace(/\s/g, '')}" title="Appeler ${r.contact_name}" aria-label="Appeler ${r.contact_name} au ${r.contact_phone}">${c.icon('phone', { size: 18 })}<span class="mobile-sr-only"> Appeler</span></a>` : ''}
              <a class="btn btn--secondary btn--sm" href="${mapUrlFor(r)}" target="_blank" rel="noopener noreferrer" title="Itinéraire vers ${address}" aria-label="Itinéraire vers ${address}">${c.icon('mapPin', { size: 18 })}<span class="mobile-sr-only"> Itinéraire</span></a>
              <a class="btn btn--primary btn--sm mission-actions__main" href="/agent/dossiers/${r.reference}">${c.icon('edit', { size: 18 })}<span>Traiter<span class="mobile-sr-only"> le dossier</span></span></a>
            </div>
          </article>
        </li>`;
      })}
    </ul>` : c.emptyState('Aucune mission dans cette catégorie.')}
  </div>`;
}

/* ================================================================== */
/* Liste / Kanban                                                      */
/* ================================================================== */
function dashboard({ user, items, filters, counts, agents, view }) {
  const qs = (extra) => {
    const p = new URLSearchParams({ ...filters, ...extra });
    for (const [k, v] of [...p.entries()]) if (!v) p.delete(k);
    const s = p.toString();
    return s ? `?${s}` : '';
  };
  return html`
  <div class="page-header page-header--compact"><div class="container container--wide">
    <h1>Back-office — Dossiers</h1>
    ${adminNav(user, 'dossiers')}
  </div></div>
  <div class="container container--wide section">
    <ul class="stat-grid list-plain" aria-label="Répartition des dossiers par statut">
      ${domain.STATUS_KEYS.map((k) => html`<li><a class="stat ${filters.status === k ? 'stat--active' : ''} stat--${domain.STATUSES[k].tone}" href="/admin${qs({ status: filters.status === k ? '' : k })}"${filters.status === k ? raw(' aria-current="true"') : ''}>
        <span class="stat__value">${counts[k] || 0}</span><span class="stat__label">${domain.STATUSES[k].label}</span></a></li>`)}
    </ul>

    <form method="get" action="/admin" class="filter-bar" role="search" aria-label="Filtrer les dossiers">
      <input type="hidden" name="vue" value="${view}">
      ${c.input({ name: 'q', label: 'Recherche', value: filters.q, hint: user.role === 'admin' ? 'Référence, nom ou e-mail' : 'Référence ou nom', extra: { type: 'search' } })}
      ${c.select({ name: 'status', label: 'Statut', value: filters.status, placeholder: 'Tous', options: domain.STATUS_KEYS.map((k) => ({ value: k, label: domain.STATUSES[k].label })) })}
      ${c.select({ name: 'category', label: 'Catégorie', value: filters.category, placeholder: 'Toutes', options: Object.entries(domain.CATEGORIES).map(([value, cat]) => ({ value, label: cat.label })) })}
      ${c.select({ name: 'urgency', label: 'Urgence', value: filters.urgency, placeholder: 'Toutes', options: [{ value: 'EXPRESS', label: 'Express' }, { value: 'STANDARD', label: 'Standard' }] })}
      ${user.role === 'admin' ? c.select({ name: 'agent', label: 'Agent', value: filters.agent, placeholder: 'Tous', options: [{ value: 'none', label: 'Non affecté' }, ...agents.map((a) => ({ value: a.id, label: a.full_name }))] }) : ''}
      ${c.select({ name: 'accessibility', label: 'Accessibilité', value: filters.accessibility, placeholder: 'Tous les dossiers', options: [{ value: '1', label: 'Avec besoins spécifiques' }] })}
      <div class="filter-bar__actions">
        <button type="submit" class="btn btn--primary">${c.icon('search', { size: 20 })} Filtrer</button>
        <a class="btn btn--ghost btn--sm" href="/admin?vue=${view}" title="Réinitialiser les filtres" aria-label="Réinitialiser les filtres">${c.icon('x', { size: 18 })}<span class="mobile-sr-only"> Réinitialiser</span></a>
      </div>
    </form>

    <div class="toolbar">
      <p role="status" class="toolbar__title">${items.length} dossier(s)</p>
      <div class="segmented" role="group" aria-label="Mode d\u2019affichage">
        <a class="segmented__btn" href="/admin${qs({ vue: 'liste' })}"${view === 'liste' ? raw(' aria-current="true"') : ''}>${c.icon('list', { size: 18 })} Liste</a>
        <a class="segmented__btn" href="/admin${qs({ vue: 'kanban' })}"${view === 'kanban' ? raw(' aria-current="true"') : ''}>${c.icon('grid', { size: 18 })} Kanban</a>
      </div>
    </div>

    ${view === 'kanban' ? kanban(items) : listTable(items)}
  </div>`;
}

function listTable(items) {
  if (!items.length) return c.emptyState('Aucun dossier ne correspond à ces filtres.');
  return html`<div class="table-wrap table-wrap--cards" role="region" aria-labelledby="table-caption" tabindex="0">
    <table class="table table--responsive">
      <caption id="table-caption" class="sr-only">Liste des dossiers</caption>
      <thead><tr>
        <th scope="col">Référence</th><th scope="col">Bénéficiaire</th><th scope="col">Service</th>
        <th scope="col">Statut</th><th scope="col">Urgence</th><th scope="col">Agent</th><th scope="col">Besoins</th><th scope="col">Mis à jour</th>
      </tr></thead>
      <tbody>
        ${items.map((r) => html`<tr>
          <th scope="row" data-label="Référence"><a href="/admin/dossiers/${r.reference}">${r.reference}</a></th>
          <td data-label="Bénéficiaire"><span>${r.beneficiary_name}${r.beneficiary_type === 'PROCHE' ? html`<br><span class="small muted">via ${r.contact_name} (aidant)</span>` : ''}</span></td>
          <td data-label="Service"><span>${r.service_name}</span></td>
          <td data-label="Statut">${c.statusBadge(r.status)}</td>
          <td data-label="Urgence">${r.urgency === 'EXPRESS' ? html`<span class="badge badge--danger">Express</span>` : 'Standard'}</td>
          <td data-label="Agent">${r.agent_name || html`<span class="muted">Non affecté</span>`}</td>
          <td data-label="Besoins">${accessIcons(r) || html`<span class="muted">—</span>`}</td>
          <td data-label="Mis à jour"><time datetime="${r.updated_at}">${format.date(r.updated_at)}</time></td>
        </tr>`)}
      </tbody>
    </table>
  </div>`;
}

/** Kanban accessible : colonnes = listes titrées ; le changement de statut se fait dans la fiche (pas de glisser-déposer). */
function kanban(items) {
  return html`<div class="kanban" role="region" aria-label="Tableau Kanban des dossiers, défilement horizontal" tabindex="0">
    ${domain.STATUS_KEYS.map((k) => {
      const col = items.filter((r) => r.status === k);
      return html`<section class="kanban__col kanban__col--${domain.STATUSES[k].tone}" aria-labelledby="col-${k}">
        <h2 id="col-${k}" class="kanban__title">${domain.STATUSES[k].label} <span class="count">${col.length}</span></h2>
        ${col.length ? html`<ul class="list-plain kanban__list">
          ${col.map((r) => html`<li class="kanban__card">
            <a href="/admin/dossiers/${r.reference}" class="kanban__link"><strong>${r.reference}</strong><span class="sr-only"> — </span></a>
            <p>${r.beneficiary_name}</p>
            <p class="small muted">${r.service_name}</p>
            <p class="kanban__meta">${r.urgency === 'EXPRESS' ? html`<span class="badge badge--danger badge--sm">Express</span>` : ''} ${accessIcons(r)}</p>
            <p class="small">${r.agent_name ? `Agent : ${r.agent_name}` : 'Non affecté'}</p>
          </li>`)}
        </ul>` : html`<p class="small muted kanban__empty">Aucun dossier</p>`}
      </section>`;
    })}
  </div>`;
}

/* ================================================================== */
/* Fiche dossier                                                       */
/* ================================================================== */
function disbursementRows(lines) {
  const rows = [...lines];
  while (rows.length < 4) rows.push({ label: '', amount: '' });
  return rows.map((l, i) => html`<div class="disb-row">
    <div class="field"><label class="label" for="f-disb-label-${i}">Libellé du débours ${i + 1}</label>
      <input class="input" id="f-disb-label-${i}" name="disb_label" value="${l.label}" maxlength="120"></div>
    <div class="field"><label class="label" for="f-disb-amount-${i}">Montant (FCFA)</label>
      <input class="input" id="f-disb-amount-${i}" name="disb_amount" value="${l.amount}" inputmode="numeric" pattern="[0-9 ]*"></div>
  </div>`);
}

function dossier({ user, request: r, mandate, documents, invoice, timeline, agents, csrfToken }) {
  const isAdmin = user.role === 'admin';
  const transitions = domain.TRANSITIONS[r.status];
  const mandateValid = mandate && mandate.status === 'VALIDE';
  const signedDoc = mandate && mandate.signed_document_id ? documents.find((d) => d.id === mandate.signed_document_id) : null;
  const identityDocs = documents.filter((d) => d.category === 'PIECE_IDENTITE' && !d.purged_at);
  const canPurge = r.status === 'CLOTUREE' || r.status === 'ANNULEE';

  return html`
  <div class="page-header page-header--compact"><div class="container container--wide">
    <nav aria-label="Fil d\u2019Ariane" class="breadcrumb"><ol><li><a href="/agent">Missions</a></li><li><a href="/admin">Back-office</a></li><li aria-current="page">${r.reference}</li></ol></nav>
    <div class="toolbar">
      <div>
        <h1>${r.reference} ${r.urgency === 'EXPRESS' ? html`<span class="badge badge--danger">Express</span>` : ''}</h1>
        <p class="lead">${r.service_name} — ${r.beneficiary_name} ${accessIcons(r)}</p>
      </div>
      ${c.statusBadge(r.status)}
    </div>
    <div class="mission-actions mission-actions--compact">
      ${isAdmin && r.contact_phone ? html`<a class="btn btn--secondary btn--sm" href="tel:${r.contact_phone.replace(/\s/g, '')}" title="Appeler ${r.contact_name}" aria-label="Appeler ${r.contact_name} au ${r.contact_phone}">${c.icon('phone', { size: 18 })}<span>Appeler<span class="mobile-sr-only"> ${r.contact_name}</span></span></a>` : ''}
      <a class="btn btn--secondary btn--sm" href="${mapUrlFor(r)}" target="_blank" rel="noopener noreferrer" title="Itinéraire" aria-label="Itinéraire">${c.icon('mapPin', { size: 18 })}<span>Itinéraire</span></a>
    </div>
  </div></div>

  <div class="container container--wide section">
    ${c.progress(r.status, { detailed: true })}
    ${(r.needs_reduced_mobility || r.prefers_phone_call || r.accessibility_notes) ? html`<div class="callout callout--sage" role="note">
      <p><strong>${c.icon('access')} Besoins d\u2019accessibilité :</strong>
      ${[r.needs_reduced_mobility && 'mobilité réduite / handicap', r.needs_home_collection && 'collecte à domicile', r.prefers_phone_call && 'préfère être appelé par téléphone'].filter(Boolean).join(', ')}.
      ${r.accessibility_notes || ''}</p></div>` : ''}

    ${c.cardsControls()}

    <div class="grid grid--2-1">
      <div>
        <!-- Changement de statut -->
        ${c.cardCollapsible({
          id: 'admin-statut',
          titleId: 'status-title',
          iconName: 'edit',
          title: 'Mettre à jour le dossier',
          open: true,
          body: html`
          ${!mandateValid && transitions.some((t) => domain.REQUIRES_VALID_MANDATE.includes(t)) ? html`<p class="callout callout--warning small">${c.icon('alert', { size: 18 })} Le mandat doit être validé avant de passer « Prêt pour exécution ».</p>` : ''}
          <form method="post" action="/admin/dossiers/${r.reference}/statut" class="form" novalidate>
            ${c.csrfField(csrfToken)}
            ${c.select({ name: 'to_status', label: 'Nouveau statut', placeholder: null, value: r.status, hint: 'Seules les transitions autorisées sont proposées.',
              options: [{ value: r.status, label: `${domain.statusLabel(r.status)} (inchangé — ajouter un commentaire)` },
                ...transitions.map((t) => ({ value: t, label: `${domain.statusLabel(t)}${!mandateValid && domain.REQUIRES_VALID_MANDATE.includes(t) ? ' — mandat requis' : ''}` }))] })}
            ${c.textarea({ name: 'public_comment', label: 'Commentaire public (notifié au client)', rows: 3, hint: isAdmin ? `Envoyé par e-mail${r.contact_whatsapp ? ', WhatsApp' : ''}${r.prefers_phone_call ? ' + tâche d\u2019appel (le client préfère l\u2019oral)' : ''}. Obligatoire pour « Pièces manquantes ».` : 'Notifié au client par la plateforme (sans exposer ses coordonnées). Obligatoire pour « Pièces manquantes ».', extra: { maxlength: 1000 } })}
            ${c.textarea({ name: 'internal_note', label: 'Note interne (équipe uniquement)', rows: 2, extra: { maxlength: 1000 } })}
            <button type="submit" class="btn btn--primary">${c.icon('check', { size: 18 })} Enregistrer<span class="mobile-sr-only"> la mise à jour</span></button>
          </form>`,
        })}

        <!-- Mandat -->
        ${c.cardCollapsible({
          id: 'admin-mandat',
          titleId: 'mandate-title',
          iconName: 'pen',
          title: 'Mandat de représentation',
          badge: mandate ? c.toneBadge(domain.MANDATE_STATUSES, mandate.status) : '',
          open: Boolean(signedDoc && mandate.status === 'DEPOSE'),
          body: html`
          <p>Mandant : <strong>${mandate ? mandate.mandator_name : '—'}</strong></p>
          ${signedDoc ? html`<p><a class="btn btn--secondary btn--sm" href="/documents/${signedDoc.id}/telecharger">${c.icon('download', { size: 20 })} Consulter le mandat signé</a></p>` : html`<p class="muted">Aucun mandat signé déposé pour l\u2019instant.</p>`}
          ${mandate && mandate.status === 'REFUSE' ? html`<p class="small">Motif du dernier refus : ${mandate.rejection_reason}</p>` : ''}
          ${signedDoc && mandate.status === 'DEPOSE' ? html`<form method="post" action="/admin/dossiers/${r.reference}/mandat" class="form" novalidate>
            ${c.csrfField(csrfToken)}
            ${c.textarea({ name: 'reason', label: 'Motif en cas de refus (visible du client)', rows: 2, extra: { maxlength: 500 } })}
            <div class="btn-row">
              <button type="submit" name="decision" value="VALIDE" class="btn btn--success">${c.icon('check', { size: 20 })} Valider<span class="mobile-sr-only"> le mandat</span></button>
              <button type="submit" name="decision" value="REFUSE" class="btn btn--danger-outline">${c.icon('x', { size: 20 })} Refuser</button>
            </div>
          </form>` : ''}`,
        })}

        <!-- Documents -->
        ${c.cardCollapsible({
          id: 'admin-documents',
          titleId: 'docs-title',
          iconName: 'lock',
          title: `Documents du dossier (${documents.length})`,
          open: false,
          body: html`
          ${espace.documentRows(documents, 'Aucun document.')}
          ${html`<form method="post" action="/admin/dossiers/${r.reference}/documents" enctype="multipart/form-data" class="form upload-zone" novalidate>
            ${c.csrfField(csrfToken)}
            <h3 class="h4">Ajouter un document</h3>
            ${c.select({ name: 'category', label: 'Type', required: true, value: 'RECEPISSE', options: [
              { value: 'RECEPISSE', label: 'Récépissé (visible du client)' },
              { value: 'DOCUMENT_FINAL', label: 'Document final (visible du client)' },
              { value: 'PIECE_IDENTITE', label: 'Pièce d\u2019identité collectée (scan)' },
              { value: 'JUSTIFICATIF', label: 'Justificatif collecté (scan)' },
              { value: 'MANDAT_SIGNE', label: 'Mandat signé collecté' },
              { value: 'AUTRE', label: 'Autre' },
            ] })}
            <div class="field">
              <label class="label" for="f-team-files">Fichiers</label>
              <input class="input input--file" id="f-team-files" name="fichiers" type="file" multiple accept="${espace.FILE_ACCEPT}" required aria-describedby="f-team-files-hint" data-file-input data-max-files="8">
              <p class="hint" id="f-team-files-hint">Sélectionnez jusqu\u2019à 8 fichiers (PDF, JPG, PNG, WEBP).</p>
              <ul class="file-list" data-file-list aria-live="polite"></ul>
            </div>
            <button type="submit" class="btn btn--secondary">${c.icon('upload', { size: 20 })} Téléverser (chiffré)</button>
          </form>`}`,
        })}

        ${c.cardCollapsible({
          id: 'admin-historique',
          titleId: 'timeline-title',
          iconName: 'clock',
          title: `Historique complet (${timeline.length})`,
          open: false,
          body: espace.timelineList(timeline, { staff: true }),
        })}
      </div>

      <div>
        <!-- Affectation -->
        ${c.cardCollapsible({
          id: 'admin-affectation',
          titleId: 'assign-title',
          iconName: 'user',
          title: 'Agent de terrain',
          open: !r.assigned_agent_id,
          body: html`
          <p>${r.agent_name ? html`Affecté à <strong>${r.agent_name}</strong>${isAdmin && r.agent_phone ? ` (${r.agent_phone})` : ''}` : html`<span class="muted">Non affecté</span>`}</p>
          ${isAdmin ? html`<form method="post" action="/admin/dossiers/${r.reference}/affectation" class="form" novalidate>
            ${c.csrfField(csrfToken)}
            ${c.select({ name: 'agent_id', label: 'Affecter à', value: r.assigned_agent_id || '', placeholder: '— Aucun agent —', options: agents.map((a) => ({ value: a.id, label: `${a.full_name} (${domain.ROLES[a.role]})` })) })}
            <button type="submit" class="btn btn--secondary">${c.icon('check', { size: 18 })} Enregistrer<span class="mobile-sr-only"> l\u2019affectation</span></button>
          </form>` : ''}`,
        })}

        <!-- Devis / Proforma & Facture -->
        ${c.cardCollapsible({
          id: 'admin-devis',
          titleId: 'invoice-title',
          iconName: 'doc',
          title: invoice && invoice.status === 'PAYE' ? 'Facture' : 'Devis / Proforma',
          badge: invoice ? c.toneBadge(domain.INVOICE_STATUSES, invoice.status) : '',
          open: Boolean(invoice && invoice.status === 'BROUILLON'),
          body: html`
          ${invoice ? html`<p class="small muted">N° ${invoice.number}</p>${c.invoiceTable(invoice)}
            <div class="actions section-sm">
              <a class="btn btn--secondary btn--sm" href="/admin/dossiers/${r.reference}/devis/pdf">${c.icon('download', { size: 18 })} Télécharger ${invoice.status === 'PAYE' ? 'la facture (PDF)' : 'le devis / proforma (PDF)'}</a>
              ${isAdmin && ['ENVOYE', 'ACCEPTE'].includes(invoice.status) ? html`<form method="post" action="/admin/dossiers/${r.reference}/devis/payer" class="inline-form">
                ${c.csrfField(csrfToken)}
                <button type="submit" class="btn btn--success btn--sm">${c.icon('check', { size: 18 })} Enregistrer le paiement & envoyer la facture</button>
              </form>` : ''}
            </div>` : html`<p class="muted">Aucun devis.</p>`}
          ${isAdmin ? html`<details class="disclosure section-sm"${invoice && invoice.status === 'BROUILLON' ? raw(' open') : ''}>
            <summary>Modifier le devis / proforma ou la facture</summary>
            <form method="post" action="/admin/dossiers/${r.reference}/devis" class="form" novalidate>
              ${c.csrfField(csrfToken)}
              <fieldset class="fieldset"><legend class="label">Honoraires & déplacements</legend>
                <div class="grid grid--2">
                  ${c.input({ name: 'fee_amount', label: 'Prestation (FCFA)', value: invoice ? invoice.fee_amount : '', required: true, extra: { inputmode: 'numeric', pattern: '[0-9 ]*' } })}
                  ${c.input({ name: 'express_fee_amount', label: 'Supplément Express (FCFA)', value: invoice ? invoice.express_fee_amount : 0, required: true, extra: { inputmode: 'numeric', pattern: '[0-9 ]*' } })}
                </div>
                ${c.input({ name: 'travel_fee_amount', label: 'Frais de déplacement / collecte (FCFA)', value: invoice ? invoice.travel_fee_amount : 0, required: true, extra: { inputmode: 'numeric', pattern: '[0-9 ]*' } })}
              </fieldset>
              <fieldset class="fieldset"><legend class="label">Débours officiels (timbres, droits)</legend>
                <p class="hint">Refacturés à l\u2019identique, sur justificatif. Laissez vides les lignes inutiles.</p>
                ${disbursementRows(invoice ? invoice.disbursementLines : [])}
              </fieldset>
              ${c.select({ name: 'status', label: 'Statut (devis / proforma / facture)', value: invoice ? invoice.status : 'BROUILLON', placeholder: null, options: Object.entries(domain.INVOICE_STATUSES).map(([value, s]) => ({ value, label: s.label })) })}
              ${c.textarea({ name: 'notes', label: 'Note visible sur le document', value: invoice ? invoice.notes : '', rows: 2, extra: { maxlength: 500 } })}
              <button type="submit" class="btn btn--primary">${c.icon('check', { size: 18 })} Enregistrer<span class="mobile-sr-only"> le devis</span></button>
            </form>
          </details>` : ''}`,
        })}

        ${c.cardCollapsible({
          id: 'admin-demande',
          titleId: 'req-title',
          iconName: 'folder',
          title: 'Informations de la demande',
          open: false,
          body: espace.requestDetails(r, { showContact: isAdmin }),
        })}

        <!-- Purge sécurisée -->
        ${isAdmin ? c.cardCollapsible({
          id: 'admin-purge',
          titleId: 'purge-title',
          iconName: 'trash',
          title: 'Purge sécurisée des pièces d\u2019identité',
          className: 'card--danger',
          open: false,
          body: r.identity_purged_at ? html`<p>${c.icon('check')} Purge effectuée le ${format.dateTime(r.identity_purged_at)}.</p>`
            : !canPurge ? html`<p class="muted">Disponible uniquement une fois le dossier clôturé ou annulé.</p>`
            : html`<p>${identityDocs.length} fichier(s) seront <strong>écrasés puis supprimés définitivement</strong>.${r.purge_scheduled_at ? ` (Purge programmée au plus tard le ${format.date(r.purge_scheduled_at)}.)` : ''} Cette action est irréversible.</p>
              <form method="post" action="/admin/dossiers/${r.reference}/purge" class="form" novalidate data-confirm="Confirmer la destruction définitive des pièces d\u2019identité ?">
                ${c.csrfField(csrfToken)}
                ${c.input({ name: 'confirm_reference', label: `Pour confirmer, saisissez la référence ${r.reference}`, required: true, extra: { autocomplete: 'off', spellcheck: 'false' } })}
                <button type="submit" class="btn btn--danger">${c.icon('trash', { size: 20 })} Purger les pièces d\u2019identité</button>
              </form>`,
        }) : ''}
      </div>
    </div>
  </div>`;
}

/* ================================================================== */
/* Utilisateurs (ajout, coordonnées & rôles)                           */
/* ================================================================== */
const USER_FIELD_LABELS = {
  full_name: 'Nom complet',
  email: 'Adresse e-mail',
  phone: 'Téléphone',
  role: 'Rôle',
  password: 'Mot de passe',
};

function userFormFields({ prefix, v = {}, errors = {}, isNew = false, isSelf = false, submitLabel, cancelPanelId = '' }) {
  return html`
    <div class="grid grid--2">
      ${c.input({ id: `${prefix}-name`, name: 'full_name', label: 'Nom complet', value: v.full_name || '', error: errors.full_name, required: true, extra: { minlength: 2, maxlength: 120 } })}
      ${c.input({ id: `${prefix}-email`, name: 'email', label: 'Adresse e-mail', type: 'email', value: v.email || '', error: errors.email, required: true })}
    </div>
    <div class="grid grid--2">
      ${c.input({ id: `${prefix}-phone`, name: 'phone', label: 'Téléphone', type: 'tel', value: v.phone || '', error: errors.phone, hint: 'Ex. : +221 77 123 45 67', extra: { inputmode: 'tel', 'data-phone': 'true' } })}
      ${isSelf
        ? html`<div class="field"><p class="label">Rôle</p><p><strong>${domain.ROLES[v.role]}</strong> <span class="small muted">(votre compte — rôle protégé)</span></p><input type="hidden" name="role" value="${v.role}"></div>`
        : c.select({ id: `${prefix}-role`, name: 'role', label: 'Rôle', value: v.role || 'client', error: errors.role, required: true, placeholder: null, options: Object.entries(domain.ROLES).map(([value, label]) => ({ value, label })) })}
    </div>
    <div class="grid grid--2">
      ${c.input({ id: `${prefix}-pwd`, name: isNew ? 'password' : 'new_password', label: isNew ? 'Mot de passe initial' : 'Nouveau mot de passe', type: 'password', error: errors.password, required: isNew, hint: isNew ? '10 caractères min. (lettre + chiffre).' : 'Laissez vide pour conserver le mot de passe actuel.', extra: isNew ? { minlength: 10, autocomplete: 'new-password' } : { autocomplete: 'new-password' } })}
      ${isSelf
        ? html`<div class="field"><p class="label">Statut</p><p><span class="badge badge--success badge--sm">Actif</span> <span class="small muted">(votre session actuelle)</span></p><input type="hidden" name="is_active" value="on"></div>`
        : c.checkbox({ id: `${prefix}-active`, name: 'is_active', label: 'Compte actif', checked: v.is_active === undefined ? true : Boolean(v.is_active) })}
    </div>
    <div class="btn-row">
      <button type="submit" class="btn btn--primary">${c.icon('check', { size: 18 })} ${submitLabel}</button>
      ${cancelPanelId ? html`<button type="button" class="btn btn--ghost" data-panel-cancel="${cancelPanelId}">${c.icon('x', { size: 18 })} Annuler</button>` : ''}
    </div>
  `;
}

function userListGroup({ titleId, title, subtitle, usersList, emptyMessage, currentUser, csrfToken, editId, editValues, editErrors }) {
  return html`
  <section class="users-section" aria-labelledby="${titleId}">
    <div class="users-section__head">
      <div>
        <h2 id="${titleId}" class="h3">${title} <span class="badge badge--neutral badge--sm">${usersList.length}</span></h2>
        <p class="small muted">${subtitle}</p>
      </div>
    </div>
    ${usersList.length ? html`<ul class="user-list list-plain">
      ${usersList.map((u) => {
        const isEditingThis = editId === u.id;
        const isSelf = u.id === currentUser.id;
        const v = isEditingThis && editValues ? editValues : u;
        const errs = isEditingThis ? editErrors : {};
        const panelId = `edit-user-${u.id}`;
        return html`<li class="card user-row">
          <div class="user-row__top">
            <div class="user-row__info">
              <div class="user-row__heading">
                <h3 class="h4 user-row__name">${u.full_name}${isSelf ? html` <span class="small muted">(vous)</span>` : ''}</h3>
                <span class="badge badge--info badge--sm">${domain.ROLES[u.role]}</span>
                ${u.is_active ? '' : html`<span class="badge badge--neutral badge--sm">Désactivé</span>`}
              </div>
              <ul class="user-row__meta list-plain small muted">
                <li>${c.icon('mail', { size: 15 })} <span>${u.email}</span></li>
                <li>${c.icon('phone', { size: 15 })} <span>${u.phone || 'Téléphone non renseigné'}</span></li>
                <li>${c.icon('folder', { size: 15 })} <span>${u.request_count} dossier(s) · Connexion : ${u.last_login_at ? format.dateTime(u.last_login_at) : '—'}</span></li>
              </ul>
            </div>
            <div class="user-row__actions">
              <button type="button" class="btn btn--secondary btn--sm user-action-btn" data-panel-toggle="${panelId}" aria-expanded="${isEditingThis ? 'true' : 'false'}" aria-controls="${panelId}" title="Modifier ${u.full_name}" aria-label="Modifier ${u.full_name}">${c.icon('edit', { size: 18 })}<span class="mobile-sr-only"> Modifier</span></button>
              ${!isSelf ? html`<form method="post" action="/admin/utilisateurs/${u.id}/supprimer" class="inline-form" data-confirm="Supprimer définitivement le compte de ${u.full_name} ? Ses éventuels dossiers resteront conservés sans compte rattaché.">
                ${c.csrfField(csrfToken)}
                <button type="submit" class="btn btn--danger-outline btn--sm user-action-btn" title="Supprimer ${u.full_name}" aria-label="Supprimer ${u.full_name}">${c.icon('trash', { size: 18 })}<span class="mobile-sr-only"> Supprimer</span></button>
              </form>` : ''}
            </div>
          </div>
          <div class="user-row__panel" id="${panelId}" data-collapsible-panel="${isEditingThis ? 'open' : 'collapsed'}">
            ${Object.keys(errs).length ? c.errorSummary(errs, USER_FIELD_LABELS) : ''}
            <form method="post" action="/admin/utilisateurs/${u.id}" class="form" novalidate>
              ${c.csrfField(csrfToken)}
              ${userFormFields({ prefix: `usr-${u.id}`, v, errors: errs, isNew: false, isSelf, submitLabel: 'Enregistrer', cancelPanelId: panelId })}
            </form>
          </div>
        </li>`;
      })}
    </ul>` : html`<div class="card"><p class="muted">${emptyMessage}</p></div>`}
  </section>`;
}

function users({ user, list, csrfToken, createValues, createErrors = {}, openCreate = false, editId = null, editValues = null, editErrors = {} }) {
  // Sépare strictement les gérants/équipe (admin, agent) des clients/aidants
  const staffUsers = list.filter((u) => u.role === 'admin' || u.role === 'agent');
  const clientUsers = list.filter((u) => u.role !== 'admin' && u.role !== 'agent');
  const createPanelId = 'create-user-panel';

  return html`
  <div class="page-header page-header--compact"><div class="container container--wide">
    <h1>Utilisateurs & rôles</h1>
    ${adminNav(user, 'users')}
  </div></div>
  <div class="container container--wide section">
    <div class="toolbar users-toolbar">
      <div class="users-quick-links">
        <a class="chip" href="#section-gerants">Gérants & agents (${staffUsers.length})</a>
        <a class="chip" href="#section-clients">Clients & aidants (${clientUsers.length})</a>
      </div>
      <button type="button" class="btn btn--primary" data-panel-toggle="${createPanelId}" aria-expanded="${openCreate ? 'true' : 'false'}" aria-controls="${createPanelId}">
        ${c.icon('plus', { size: 18 })} Ajouter un utilisateur
      </button>
    </div>

    <section class="card user-create-card" id="${createPanelId}" data-collapsible-panel="${openCreate ? 'open' : 'collapsed'}" aria-labelledby="new-user-title">
      <div class="card__head">
        <h2 id="new-user-title" class="h3">${c.icon('user', { size: 20 })} Nouvel utilisateur</h2>
        <button type="button" class="btn btn--ghost btn--sm" data-panel-cancel="${createPanelId}" aria-label="Annuler l\u2019ajout">${c.icon('x', { size: 18 })} Annuler</button>
      </div>
      ${Object.keys(createErrors).length ? c.errorSummary(createErrors, USER_FIELD_LABELS) : ''}
      <form method="post" action="/admin/utilisateurs" class="form" novalidate data-validate>
        ${c.csrfField(csrfToken)}
        ${userFormFields({ prefix: 'new-user', v: createValues || { role: 'agent', is_active: true }, errors: createErrors, isNew: true, submitLabel: 'Créer l\u2019utilisateur', cancelPanelId: createPanelId })}
      </form>
    </section>

    <div id="section-gerants">
      ${userListGroup({
        titleId: 'gerants-title',
        title: 'Gérants & équipe terrain',
        subtitle: 'Administrateurs et agents terrain ayant accès au back-office et aux missions.',
        usersList: staffUsers,
        emptyMessage: 'Aucun administrateur ou agent terrain enregistré.',
        currentUser: user,
        csrfToken,
        editId,
        editValues,
        editErrors,
      })}
    </div>

    <div id="section-clients">
      ${userListGroup({
        titleId: 'clients-title',
        title: 'Clients & aidants',
        subtitle: 'Demandeurs et aidants familiaux disposant d\u2019un espace client.',
        usersList: clientUsers,
        emptyMessage: 'Aucun client ou aidant enregistré.',
        currentUser: user,
        csrfToken,
        editId,
        editValues,
        editErrors,
      })}
    </div>
  </div>`;
}

/* ================================================================== */
/* Services souhaités, détails des frais & pièces requises (admin)     */
/* ================================================================== */
const SERVICE_FIELD_LABELS = {
  category: 'Catégorie',
  name: 'Nom du service',
  summary: 'Description',
  fee_amount: 'Honoraires Mandato',
  express_fee_amount: 'Supplément Express',
  travel_fee_amount: 'Frais de déplacement',
  admin_fees_amount: 'Frais administratifs / débours',
  admin_fees_note: 'Détails des frais de prestation',
  delay_standard: 'Délai standard',
  delay_express: 'Délai Express',
  required_documents_text: 'Pièces requises',
  sort_order: 'Ordre d\u2019affichage',
};

function serviceFormFields({ prefix, v = {}, errors = {}, submitLabel }) {
  const docsText = v.required_documents_text !== undefined
    ? v.required_documents_text
    : (v.requiredDocuments || []).join('\n');
  return html`
    <div class="grid grid--2">
      ${c.input({ id: `${prefix}-name`, name: 'name', label: 'Nom du « service souhaité »', value: v.name || '', error: errors.name, required: true, extra: { minlength: 3, maxlength: 140 } })}
      ${c.select({ id: `${prefix}-category`, name: 'category', label: 'Catégorie', value: v.category || 'ETAT_CIVIL', error: errors.category, required: true, placeholder: null, options: Object.entries(domain.CATEGORIES).map(([value, cat]) => ({ value, label: cat.label })) })}
    </div>
    ${c.textarea({ id: `${prefix}-summary`, name: 'summary', label: 'Description affichée sur Services & tarifs', value: v.summary || '', error: errors.summary, required: true, rows: 2, extra: { minlength: 10, maxlength: 500 } })}
    <fieldset class="fieldset field">
      <legend class="label">Détails des frais de prestation (en FCFA)</legend>
      <div class="grid grid--2">
        ${c.input({ id: `${prefix}-fee`, name: 'fee_amount', label: 'Honoraires Mandato (FCFA)', value: v.fee_amount ?? 5000, error: errors.fee_amount, required: true, extra: { inputmode: 'numeric', pattern: '[0-9 ]*' } })}
        ${c.input({ id: `${prefix}-express`, name: 'express_fee_amount', label: 'Supplément Express (FCFA)', value: v.express_fee_amount ?? 0, error: errors.express_fee_amount, required: true, extra: { inputmode: 'numeric', pattern: '[0-9 ]*' } })}
        ${c.input({ id: `${prefix}-travel`, name: 'travel_fee_amount', label: 'Frais de déplacement / collecte (FCFA)', value: v.travel_fee_amount ?? 0, error: errors.travel_fee_amount, required: true, extra: { inputmode: 'numeric', pattern: '[0-9 ]*' } })}
        ${c.input({ id: `${prefix}-admin-fees`, name: 'admin_fees_amount', label: 'Frais administratifs / timbres estimés (FCFA)', value: v.admin_fees_amount ?? 0, error: errors.admin_fees_amount, required: true, extra: { inputmode: 'numeric', pattern: '[0-9 ]*' } })}
      </div>
      ${c.textarea({ id: `${prefix}-admin-note`, name: 'admin_fees_note', label: 'Détails & précisions sur les frais de prestation', value: v.admin_fees_note || '', error: errors.admin_fees_note, rows: 2, hint: 'Ex. : « Timbre communal reversé au réel sur justificatif. » Affiché sous le tarif sur Services et Nouvelle démarche.', extra: { maxlength: 400 } })}
    </fieldset>
    <div class="grid grid--2">
      ${c.input({ id: `${prefix}-delay-std`, name: 'delay_standard', label: 'Délai standard', value: v.delay_standard || '', error: errors.delay_standard, required: true, extra: { maxlength: 80 } })}
      ${c.input({ id: `${prefix}-delay-exp`, name: 'delay_express', label: 'Délai Express', value: v.delay_express || '', error: errors.delay_express, extra: { maxlength: 80 } })}
    </div>
    ${c.textarea({ id: `${prefix}-docs`, name: 'required_documents_text', label: 'Pièces requises (une pièce par ligne)', value: docsText, error: errors.required_documents_text, required: true, rows: 4, hint: 'Chaque ligne devient une puce dans la liste des pièces requises (page Services et étape 3 du formulaire).', extra: { maxlength: 3000 } })}
    <div class="grid grid--2">
      ${c.input({ id: `${prefix}-sort`, name: 'sort_order', label: 'Ordre d\u2019affichage', value: v.sort_order ?? 1, error: errors.sort_order, extra: { inputmode: 'numeric', pattern: '[0-9 ]*' } })}
      ${c.checkbox({ id: `${prefix}-active`, name: 'is_active', label: 'Service actif (proposé dans « Service souhaité » et sur le site)', checked: v.is_active === undefined ? true : Boolean(v.is_active) })}
    </div>
    <button type="submit" class="btn btn--primary">${c.icon('check', { size: 20 })} ${submitLabel}</button>
  `;
}

function services({ user, list, csrfToken, createValues, createErrors = {}, openCreate = false, editId = null, editValues = null, editErrors = {} }) {
  return html`
  <div class="page-header page-header--compact"><div class="container container--wide">
    <h1>Back-office — Services souhaités, frais & pièces requises</h1>
    ${adminNav(user, 'services')}
  </div></div>
  <div class="container container--wide section">
    <p class="lead">Ajoutez ou modifiez les démarches proposées dans la liste <strong>« Service souhaité »</strong>, leurs <strong>détails des frais de prestation</strong> et leurs <strong>pièces requises</strong>.</p>

    <section class="card" aria-labelledby="new-service-title">
      <details class="disclosure"${openCreate ? raw(' open') : ''}>
        <summary id="new-service-title">${c.icon('plus', { size: 20 })} Ajouter un nouveau « service souhaité »</summary>
        ${Object.keys(createErrors).length ? c.errorSummary(createErrors, SERVICE_FIELD_LABELS) : ''}
        <form method="post" action="/admin/services" class="form" novalidate>
          ${c.csrfField(csrfToken)}
          ${serviceFormFields({ prefix: 'new-svc', v: createValues || { is_active: true, sort_order: list.length + 1 }, errors: createErrors, submitLabel: 'Créer le service' })}
        </form>
      </details>
    </section>

    <ul class="list-plain">
      ${list.map((s) => {
        const isEditingThis = editId === s.id;
        const v = isEditingThis && editValues ? editValues : s;
        const errs = isEditingThis ? editErrors : {};
        return html`<li class="card">
          <details class="disclosure"${isEditingThis ? raw(' open') : ''}>
            <summary>
              <strong>${s.name}</strong>
              <span class="badge badge--${s.is_active ? 'info' : 'neutral'} badge--sm">${s.is_active ? 'Actif' : 'Masqué'}</span>
              <span class="small muted"> — ${domain.CATEGORIES[s.category].label} · Honoraires : ${format.fcfa(s.fee_amount)} · ${s.requiredDocuments.length} pièce(s) requise(s)</span>
            </summary>
            ${Object.keys(errs).length ? c.errorSummary(errs, SERVICE_FIELD_LABELS) : ''}
            <form method="post" action="/admin/services/${s.id}" class="form" novalidate>
              ${c.csrfField(csrfToken)}
              ${serviceFormFields({ prefix: `svc-${s.id}`, v, errors: errs, submitLabel: 'Enregistrer ce service' })}
            </form>
          </details>
        </li>`;
      })}
    </ul>
  </div>`;
}

/* ================================================================== */
/* Paramètres généraux (assistance, horaires, détails frais)           */
/* ================================================================== */
const SETTINGS_LABELS = {
  contact_phone: 'Numéro de téléphone de l\u2019assistance',
  contact_whatsapp: 'Numéro WhatsApp',
  contact_email: 'Adresse e-mail de contact',
  opening_hours: 'Heures d\u2019ouverture',
  fees_details: 'Détails généraux des frais de prestation',
};

function settingsPage({ user, values = {}, errors = {}, csrfToken }) {
  return html`
  <div class="page-header page-header--compact"><div class="container container--wide">
    <h1>Back-office — Assistance, horaires & détails des frais</h1>
    ${adminNav(user, 'parametres')}
  </div></div>
  <div class="container container--wide section">
    <div class="card narrow">
      <p class="muted">Ces informations sont affichées immédiatement dans la barre d\u2019assistance, le pied de page, l\u2019espace client et la page <strong>Services & tarifs</strong>.</p>
      ${c.errorSummary(errors, SETTINGS_LABELS)}
      <form method="post" action="/admin/parametres" class="form" novalidate data-validate>
        ${c.csrfField(csrfToken)}
        <fieldset class="fieldset field">
          <legend class="label">Coordonnées de l\u2019assistance & horaires</legend>
          ${c.input({ name: 'contact_phone', label: 'Numéro de téléphone de l\u2019assistance', type: 'tel', value: values.contact_phone || '', error: errors.contact_phone, required: true, hint: 'Ex. : +221 33 000 00 00', extra: { inputmode: 'tel', 'data-phone': 'true' } })}
          ${c.input({ name: 'contact_whatsapp', label: 'Numéro WhatsApp', type: 'tel', value: values.contact_whatsapp || '', error: errors.contact_whatsapp, required: true, hint: 'Ex. : +221 77 000 00 00', extra: { inputmode: 'tel', 'data-phone': 'true' } })}
          ${c.input({ name: 'contact_email', label: 'Adresse e-mail de contact', type: 'email', value: values.contact_email || '', error: errors.contact_email, required: true, hint: 'Ex. : contact@mandato.demo' })}
          ${c.input({ name: 'opening_hours', label: 'Heures d\u2019ouverture', value: values.opening_hours || '', error: errors.opening_hours, required: true, hint: 'Ex. : Du lundi au samedi, 8 h – 19 h', extra: { minlength: 3, maxlength: 140 } })}
        </fieldset>
        <fieldset class="fieldset field">
          <legend class="label">Frais de prestation</legend>
          ${c.textarea({ name: 'fees_details', label: 'Explication générale des frais de prestation (page Services & tarifs)', value: values.fees_details || '', error: errors.fees_details, required: true, rows: 4, hint: 'Affichée dans l\u2019encadré « Honoraires ou frais administratifs : quelle différence ? ».', extra: { minlength: 10, maxlength: 1000 } })}
          <p class="small muted">Pour modifier les tarifs et les pièces requises de chaque démarche individuellement, rendez-vous dans <a href="/admin/services">Services & tarifs</a>.</p>
        </fieldset>
        <button type="submit" class="btn btn--primary">${c.icon('check', { size: 20 })} Enregistrer les paramètres</button>
      </form>
    </div>
  </div>`;
}

module.exports = { dashboard, agentDashboard, dossier, users, services, settingsPage };
