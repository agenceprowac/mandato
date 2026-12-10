/**
 * Tests d'intégration de bout en bout (node:test, sans dépendance).
 * Chaque exécution utilise une base et un coffre-fort temporaires.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mandato-test-'));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.STORAGE_DIR = path.join(tmp, 'storage');
process.env.NODE_ENV = 'test';

const app = require('../server');
const { clearRateLimits } = require('../src/middleware/security');
const { REFERENCE_PATTERN, generateRequestReference } = require('../src/lib/reference');
const { createPdf } = require('../src/lib/pdf');

test.beforeEach(() => clearRateLimits());

let server;
let base;

/** Petit client HTTP avec gestion des cookies. */
function client() {
  const jar = new Map();
  async function req(url, opts = {}) {
    const headers = { ...(opts.headers || {}) };
    if (jar.size) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(base + url, { ...opts, headers, redirect: 'manual' });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      const i = pair.indexOf('=');
      const k = pair.slice(0, i); const v = pair.slice(i + 1);
      if (/Max-Age=0/.test(c)) jar.delete(k); else jar.set(k, v);
    }
    res.text_ = await res.text();
    return res;
  }
  const csrfOf = (html) => (html.match(/name="_csrf" value="([^"]+)"/) || [])[1];
  async function login(email, password = 'Mandato2026!') {
    const page = await req('/connexion');
    const res = await req('/connexion', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ _csrf: csrfOf(page.text_), email, password }) });
    assert.strictEqual(res.status, 303, 'connexion attendue');
    return res;
  }
  async function postForm(url, fields, pageUrl) {
    const page = await req(pageUrl || url);
    return req(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ _csrf: csrfOf(page.text_), ...fields }) });
  }
  return { req, login, csrfOf, postForm, jar };
}

test.before(async () => {
  await app.ensureReady();
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => {
  server.close();
  const db = require('../src/db/database');
  try { await db.close(); } catch { /* déjà fermée */ }
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* nettoyage Windows différé */ }
});

test('références de dossier au format REQ-AAAA-XXXX et distinctes des dossiers existants', async () => {
  const { all } = require('../src/db/database');
  const existing = new Set((await all('SELECT reference FROM requests')).map((r) => r.reference));
  for (let i = 0; i < 50; i += 1) {
    const r = await generateRequestReference();
    assert.match(r, REFERENCE_PATTERN);
    assert.ok(!existing.has(r));
  }
});

test('pages publiques et PWA accessibles avec en-têtes de sécurité', async () => {
  const c = client();
  for (const url of ['/', '/home', '/services', '/services?categorie=LEGALISATION', '/services?q=naissance', '/fonctionnement-securite', '/demande', '/nouvelle-demande', '/suivi', '/dossiers', '/profil', '/accessibilite', '/hors-ligne']) {
    const res = await c.req(url);
    assert.strictEqual(res.status, 200, url);
    assert.match(res.text_, /<html lang="fr">/);
    assert.match(res.text_, /Aller au contenu principal/);
  }
  assert.strictEqual((await c.req('/manifest.webmanifest')).status, 200);
  assert.strictEqual((await c.req('/sw.js')).status, 200);
  const home = await c.req('/');
  assert.match(home.headers.get('content-security-policy'), /script-src 'self'/);
  assert.strictEqual(home.headers.get('x-frame-options'), 'DENY');
  assert.match(home.text_, /Nouvelle démarche/);
  assert.match(home.text_, /Comment ça marche/);
  assert.match(home.text_, /bottom-nav/);
});

test('POST sans jeton CSRF refusé', async () => {
  const res = await client().req('/suivi', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'reference=x&email=y' });
  assert.strictEqual(res.status, 403);
  assert.match(res.text_, /Revenir et actualiser/);

  // Tolère l'en-tête Origin correspondant à x-forwarded-host derrière un proxy Vercel
  const c = client();
  const page = await c.req('/suivi');
  const csrf = c.csrfOf(page.text_);
  const proxied = await c.req('/suivi', {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      origin: 'https://mandato-blue.vercel.app',
      'x-forwarded-host': 'mandato-blue.vercel.app',
    },
    body: new URLSearchParams({ _csrf: csrf, reference: 'REQ-2026-NONE', email: 'test@exemple.com' }),
  });
  assert.strictEqual(proxied.status, 404);

  const csrfApi = await c.req('/api/csrf');
  assert.strictEqual(csrfApi.status, 200);
  assert.strictEqual(JSON.parse(csrfApi.text_).csrfToken, csrf);
});

test('demande incomplète : erreurs explicites et code 422', async () => {
  const c = client();
  const page = await c.req('/demande');
  const fd = new FormData();
  fd.set('_csrf', c.csrfOf(page.text_));
  fd.set('beneficiary_type', 'PROCHE');
  const res = await c.req('/demande', { method: 'POST', body: fd });
  assert.strictEqual(res.status, 422);
  assert.match(res.text_, /error-summary/);
  assert.match(res.text_, /nom complet de votre proche/);
});

test('parcours complet de demande avec téléversement chiffré et création de compte', async () => {
  const c = client();
  const page = await c.req('/demande?service=extrait-acte-naissance');
  const fd = new FormData();
  const fields = {
    _csrf: c.csrfOf(page.text_), beneficiary_type: 'SELF', needs_reduced_mobility: 'on', service_id: '1',
    target_administration: 'Mairie de Thiès', urgency: 'EXPRESS', description: 'Extrait de naissance pour passeport.',
    delivery_mode: 'UPLOAD', contact_name: 'Test Utilisateur', contact_phone: '+221 77 000 11 22', contact_email: 'test@exemple.com',
    consent: 'on', create_account: 'on', password: 'MotDePasse123', password_confirm: 'MotDePasse123',
  };
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  fd.append('piece_identite', new Blob([createPdf([{ text: 'CNI test' }])], { type: 'application/pdf' }), 'cni.pdf');
  const res = await c.req('/demande', { method: 'POST', body: fd });
  assert.strictEqual(res.status, 303, res.text_.slice(0, 300));
  const confirm = await c.req('/demande/confirmation');
  const ref = (confirm.text_.match(/REQ-\d{4}-[A-Z0-9]{4,6}/) || [])[0];
  assert.ok(ref, 'code de suivi affiché');

  const dossier = await c.req(`/mon-espace/dossiers/${ref}`);
  assert.strictEqual(dossier.status, 200);
  assert.match(dossier.text_, /cni\.pdf/);
  const docId = dossier.text_.match(/\/documents\/(\d+)\/telecharger/)[1];
  const dl = await c.req(`/documents/${docId}/telecharger`);
  assert.strictEqual(dl.status, 200);
  assert.ok(dl.text_.startsWith('%PDF-'), 'document déchiffré correctement');

  const mandat = await c.req(`/mon-espace/dossiers/${ref}/mandat/modele.pdf`);
  assert.strictEqual(mandat.headers.get('content-type'), 'application/pdf');
  assert.match(mandat.text_, /MANDAT DE REPR/);
});

test('fichier au faux format rejeté (contrôle des magic bytes)', async () => {
  const c = client();
  await c.login('awa.diallo@exemple.com');
  const page = await c.req('/mon-espace/dossiers/REQ-2026-K7P4');
  const fd = new FormData();
  fd.set('_csrf', c.csrfOf(page.text_));
  fd.set('category', 'PIECE_IDENTITE');
  fd.append('fichiers', new Blob(['<script>alert(1)</script>'], { type: 'application/pdf' }), 'faux.pdf');
  const res = await c.req('/mon-espace/dossiers/REQ-2026-K7P4/documents', { method: 'POST', body: fd });
  assert.strictEqual(res.status, 303);
  const after = await c.req('/mon-espace/dossiers/REQ-2026-K7P4');
  assert.match(after.text_, /n.{1,10}est pas accepté/);
});

test('cloisonnement : un client ne voit pas le dossier d\u2019un autre', async () => {
  const c = client();
  await c.login('awa.diallo@exemple.com');
  const own = await c.req('/mon-espace');
  assert.match(own.text_, /REQ-2026-K7P4/);
  assert.doesNotMatch(own.text_, /REQ-2026-M3XR/);
  assert.strictEqual((await c.req('/mon-espace/dossiers/REQ-2026-M3XR')).status, 404);
  assert.strictEqual((await c.req('/admin')).status, 403);
});

test('client : dépôt de pièce manquante -> retour automatique en validation', async () => {
  const c = client();
  await c.login('awa.diallo@exemple.com');
  const page = await c.req('/mon-espace/dossiers/REQ-2026-K7P4');
  const fd = new FormData();
  fd.set('_csrf', c.csrfOf(page.text_));
  fd.set('category', 'PIECE_IDENTITE');
  fd.append('fichiers', new Blob([createPdf([{ text: 'CNI lisible' }])], { type: 'application/pdf' }), 'cni-lisible.pdf');
  await c.req('/mon-espace/dossiers/REQ-2026-K7P4/documents', { method: 'POST', body: fd });
  const after = await c.req('/mon-espace/dossiers/REQ-2026-K7P4');
  assert.match(after.text_, /Étape 2 sur 7 : <strong>En attente de validation/);
});

test('admin : règles de transition, mandat, devis et purge sécurisée', async () => {
  const c = client();
  await c.login('admin@mandato.demo');
  const ref = 'REQ-2026-K7P4';
  // Mandat non validé -> passage refusé
  await c.postForm(`/admin/dossiers/${ref}/statut`, { to_status: 'PRET_POUR_EXECUTION', public_comment: '' }, `/admin/dossiers/${ref}`);
  let fiche = await c.req(`/admin/dossiers/${ref}`);
  assert.match(fiche.text_, /mandat de représentation doit être validé/);
  // Validation du mandat puis passage autorisé
  await c.postForm(`/admin/dossiers/${ref}/mandat`, { decision: 'VALIDE' }, `/admin/dossiers/${ref}`);
  await c.postForm(`/admin/dossiers/${ref}/statut`, { to_status: 'PRET_POUR_EXECUTION', public_comment: 'Dossier complet.', internal_note: 'RAS' }, `/admin/dossiers/${ref}`);
  fiche = await c.req(`/admin/dossiers/${ref}`);
  assert.match(fiche.text_, /Statut mis à jour/);
  // Devis
  const page = await c.req(`/admin/dossiers/${ref}`);
  const body = new URLSearchParams({ _csrf: c.csrfOf(page.text_), fee_amount: '5 000', express_fee_amount: '0', status: 'ENVOYE', notes: '' });
  body.append('disb_label', 'Timbre communal'); body.append('disb_amount', '1500');
  body.append('disb_label', ''); body.append('disb_amount', '');
  await c.req(`/admin/dossiers/${ref}/devis`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body });
  fiche = await c.req(`/admin/dossiers/${ref}`);
  assert.match(fiche.text_, /6\u00a0500\u00a0FCFA/);

  // Purge sur dossier clôturé
  const closed = 'REQ-2026-B9TQ';
  const before = await c.req(`/admin/dossiers/${closed}`);
  const idDoc = before.text_.match(/\/documents\/(\d+)\/telecharger[^>]*>[\s\S]*?passeport/);
  await c.postForm(`/admin/dossiers/${closed}/purge`, { confirm_reference: closed }, `/admin/dossiers/${closed}`);
  const afterPurge = await c.req(`/admin/dossiers/${closed}`);
  assert.match(afterPurge.text_, /Purge effectuée/);
  assert.match(afterPurge.text_, /détruite/);
  void idDoc;
});

test('suivi public : bonne combinaison code + e-mail uniquement', async () => {
  const c = client();
  let res = await c.postForm('/suivi', { reference: 'REQ-2026-M3XR', email: 'koffi.mensah@exemple.com' });
  assert.strictEqual(res.status, 200);
  assert.match(res.text_, /En cours à l/);
  res = await c.postForm('/suivi', { reference: 'REQ-2026-M3XR', email: 'intrus@exemple.com' });
  assert.strictEqual(res.status, 404);
});

test('demande avec collecte à domicile pour un proche et vues back-office (kanban, agent, utilisateurs)', async () => {
  const c = client();
  const page = await c.req('/demande');
  // Date future qui ne soit pas un dimanche
  const d = new Date(Date.now() + 3 * 86400_000);
  if (d.getUTCDay() === 0) d.setUTCDate(d.getUTCDate() + 1);
  const dateStr = d.toISOString().slice(0, 10);

  const fd = new FormData();
  const fields = {
    _csrf: c.csrfOf(page.text_), beneficiary_type: 'PROCHE', beneficiary_name: 'Ousmane Diop',
    beneficiary_relation: 'Père', needs_home_collection: 'on', prefers_phone_call: 'on',
    service_id: '3', target_administration: 'Tribunal d\u2019instance', urgency: 'STANDARD',
    description: 'Certificat de nationalité avec collecte à domicile.',
    delivery_mode: 'COLLECTE', collection_address: 'Point E, rue 12, Dakar',
    collection_date: dateStr, collection_slot: 'MATIN',
    contact_name: 'Fatou Diop', contact_phone: '+221 77 555 44 33', contact_email: 'fatou.diop@exemple.com',
    consent: 'on',
  };
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  const res = await c.req('/demande', { method: 'POST', body: fd });
  assert.strictEqual(res.status, 303);

  const admin = client();
  await admin.login('admin@mandato.demo');
  const kanban = await admin.req('/admin?vue=kanban');
  assert.strictEqual(kanban.status, 200);
  assert.match(kanban.text_, /Tableau Kanban/);
  const usersPage = await admin.req('/admin/utilisateurs');
  assert.strictEqual(usersPage.status, 200);
  assert.match(usersPage.text_, /Koffi Mensah/);

  const agent = client();
  await agent.login('agent@mandato.demo');
  assert.strictEqual((await agent.req('/admin')).status, 200);
  const agentMission = await agent.req('/agent');
  assert.strictEqual(agentMission.status, 200);
  assert.match(agentMission.text_, /Mode Agent Terrain/);
  assert.match(agentMission.text_, /Itinéraire/);
  assert.strictEqual((await agent.req('/admin/utilisateurs')).status, 403);
});

test('mobile : /dossiers filtrés, /profil préférences et devis avec frais de déplacement + ANNULEE', async () => {
  const c = client();
  await c.login('awa.diallo@exemple.com');
  const dCours = await c.req('/dossiers?statut=EN_COURS');
  assert.strictEqual(dCours.status, 200);
  assert.match(dCours.text_, /REQ-2026-K7P4/);
  const dTerm = await c.req('/dossiers?statut=TERMINES');
  assert.strictEqual(dTerm.status, 200);
  assert.match(dTerm.text_, /Aucun dossier dans cette catégorie/);

  await c.postForm('/profil/preferences', {
    phone: '+221 77 412 33 21', notif_email: 'on', notif_whatsapp: 'on', notif_call: 'on',
    default_reduced_mobility: 'on', default_accessibility_notes: 'Sonner 2 fois',
  }, '/profil');
  const profil = await c.req('/profil');
  assert.match(profil.text_, /Sonner 2 fois/);

  // Frais de déplacement + transition vers ANNULEE côté admin
  const admin = client();
  await admin.login('admin@mandato.demo');
  const page = await admin.req('/agent/dossiers/REQ-2026-K7P4');
  assert.strictEqual(page.status, 200);
  const body = new URLSearchParams({ _csrf: admin.csrfOf(page.text_), fee_amount: '5000', express_fee_amount: '0', travel_fee_amount: '1500', status: 'ENVOYE', notes: '' });
  await admin.req('/admin/dossiers/REQ-2026-K7P4/devis', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body });
  const updated = await admin.req('/agent/dossiers/REQ-2026-K7P4');
  assert.match(updated.text_, /6\u00a0500\u00a0FCFA/);

  await admin.postForm('/admin/dossiers/REQ-2026-K7P4/statut', { to_status: 'ANNULEE', public_comment: 'Annulée à la demande du client.' }, '/admin/dossiers/REQ-2026-K7P4');
  const dTermAfter = await c.req('/dossiers?statut=TERMINES');
  assert.match(dTermAfter.text_, /Annulée/);
});

test('parsePostgresConnection : tolère caractères spéciaux, guillemets, préfixe DATABASE_URL= et détecte les placeholders', () => {
  const { parsePostgresConnection } = require('../src/db/database');

  // 1. URI Supabase standard avec sslmode=require
  const std = parsePostgresConnection('postgresql://postgres.oghxhab:MonPass123@aws-1-eu-west-1.pooler.supabase.com:6543/postgres?sslmode=require', true);
  assert.strictEqual(std.host, 'aws-1-eu-west-1.pooler.supabase.com');
  assert.strictEqual(std.port, 6543);
  assert.strictEqual(std.user, 'postgres.oghxhab');
  assert.strictEqual(std.password, 'MonPass123');
  assert.strictEqual(std.database, 'postgres');
  assert.deepStrictEqual(std.ssl, { rejectUnauthorized: false });

  // 2. Caractères spéciaux bruts non encodés (#, @, ?, /, :, espace) + guillemets + préfixe DATABASE_URL=
  const tricky = parsePostgresConnection('  DATABASE_URL="postgresql://postgres.oghxhab:p@ss#1?2/3:4%5@aws-1-eu-west-1.pooler.supabase.com:6543/postgres" \n ', true);
  assert.strictEqual(tricky.host, 'aws-1-eu-west-1.pooler.supabase.com');
  assert.strictEqual(tricky.port, 6543);
  assert.strictEqual(tricky.user, 'postgres.oghxhab');
  assert.strictEqual(tricky.password, 'p@ss#1?2/3:4%5');
  assert.strictEqual(tricky.database, 'postgres');

  // 3. Placeholder non remplacé rejeté avec un message explicite
  assert.throws(
    () => parsePostgresConnection('postgresql://postgres.oghxhab:[YOUR-DATABASE-PASSWORD]@aws-1-eu-west-1.pooler.supabase.com:6543/postgres', true),
    /YOUR-DATABASE-PASSWORD/
  );
});

test('back-office : gestion des services souhaités, frais de prestation, pièces requises et assistance', async () => {
  const admin = client();
  await admin.login('admin@mandato.demo');

  const agent = client();
  await agent.login('agent@mandato.demo');
  assert.strictEqual((await agent.req('/admin/services')).status, 403);
  assert.strictEqual((await agent.req('/admin/parametres')).status, 403);

  // 1. Mise à jour des coordonnées d'assistance, horaires et détails des frais généraux
  assert.strictEqual((await admin.req('/admin/parametres')).status, 200);
  await admin.postForm('/admin/parametres', {
    contact_phone: '+221 33 888 77 66',
    contact_whatsapp: '+221 77 999 88 77',
    contact_email: 'assistance@mandato.sn',
    opening_hours: 'Du lundi au vendredi, 8 h 30 – 18 h',
    fees_details: 'Honoraires transparents incluant suivi complet ; débours officiels facturés sur reçu.',
  }, '/admin/parametres');

  const homeRes = await client().req('/');
  assert.match(homeRes.text_, /\+221 33 888 77 66/);
  assert.match(homeRes.text_, /assistance@mandato\.sn/);
  assert.match(homeRes.text_, /Du lundi au vendredi, 8 h 30 – 18 h/);

  const profilRes = await admin.req('/profil');
  assert.match(profilRes.text_, /\+221 77 999 88 77/);

  // 2. Ajout et édition d'un service souhaité + pièces requises + détails des frais de prestation
  assert.strictEqual((await admin.req('/admin/services')).status, 200);
  await admin.postForm('/admin/services', {
    name: 'Casier judiciaire bulletin n°3',
    category: 'ETAT_CIVIL',
    summary: 'Demande et retrait rapide de votre extrait de casier judiciaire au greffe.',
    fee_amount: '8500',
    express_fee_amount: '4000',
    travel_fee_amount: '1500',
    admin_fees_amount: '500',
    admin_fees_note: 'Timbre judiciaire officiel de 500 FCFA inclus sur justificatif.',
    delay_standard: '3 à 4 jours ouvrés',
    delay_express: '24 h',
    required_documents_text: 'Copie CNI en cours de validité\nExtrait de naissance récent\nMandat signé',
    sort_order: '7',
    is_active: 'on',
  }, '/admin/services');

  const servicesPublic = await client().req('/services');
  assert.match(servicesPublic.text_, /Casier judiciaire bulletin n°3/);
  assert.match(servicesPublic.text_, /Timbre judiciaire officiel de 500 FCFA/);
  assert.match(servicesPublic.text_, /Honoraires transparents incluant suivi complet/);
  assert.match(servicesPublic.text_, /Extrait de naissance récent/);

  const demandePage = await client().req('/nouvelle-demande');
  assert.match(demandePage.text_, /Casier judiciaire bulletin n°3/);
  assert.match(demandePage.text_, /data-admin-fees-note="Timbre judiciaire officiel de 500 FCFA/);
  assert.match(demandePage.text_, /Copie CNI en cours de validité\|Extrait de naissance récent\|Mandat signé/);

  // Modification d'un service existant (id 1)
  await admin.postForm('/admin/services/1', {
    name: 'Extrait d\u2019acte de naissance (mis à jour)',
    category: 'ETAT_CIVIL',
    summary: 'Retrait complet auprès de la mairie ou centre d\u2019état civil compétent.',
    fee_amount: '5500',
    express_fee_amount: '5000',
    travel_fee_amount: '1500',
    admin_fees_amount: '1000',
    admin_fees_note: 'Timbre communal mis à jour selon la commune.',
    delay_standard: '2 à 4 jours ouvrés',
    delay_express: '24 h',
    required_documents_text: 'Pièce d\u2019identité recto-verso\nMandat signé',
    sort_order: '1',
    is_active: 'on',
  }, '/admin/services');

  const servicesUpdated = await client().req('/services');
  assert.match(servicesUpdated.text_, /Extrait d\u2019acte de naissance \(mis à jour\)/);
  assert.match(servicesUpdated.text_, /Timbre communal mis à jour/);
  assert.match(servicesUpdated.text_, /Pièce d\u2019identité recto-verso/);
});

test('back-office : ajout utilisateur, modification coordonnées et rôle', async () => {
  const admin = client();
  await admin.login('admin@mandato.demo');

  const agent = client();
  await agent.login('agent@mandato.demo');
  assert.strictEqual((await agent.req('/admin/utilisateurs')).status, 403);

  // Ajout d'un nouvel utilisateur agent
  await admin.req('/admin/utilisateurs');
  await admin.postForm('/admin/utilisateurs', {
    full_name: 'Ndeye Kouyaté',
    email: 'ndeye.kouyate@mandato.demo',
    phone: '+221 77 555 00 11',
    role: 'agent',
    password: 'AgentUser2026!',
    is_active: 'on',
  }, '/admin/utilisateurs');

  const afterCreate = await admin.req('/admin/utilisateurs');
  assert.match(afterCreate.text_, /Ndeye Kouyaté/);
  assert.match(afterCreate.text_, /\+221 77 555 00 11/);

  // Le nouvel utilisateur peut se connecter
  const ndeye = client();
  await ndeye.login('ndeye.kouyate@mandato.demo', 'AgentUser2026!');
  assert.strictEqual((await ndeye.req('/agent')).status, 200);

  // Récupération de son id via le formulaire généré dans /admin/utilisateurs
  const m = afterCreate.text_.match(/action="\/admin\/utilisateurs\/(\d+)"(?:(?!<\/form>)[\s\S])*?ndeye\.kouyate@mandato\.demo/);
  assert.ok(m, 'Formulaire utilisateur introuvable');
  const userId = m[1];

  // Modification de ses coordonnées et promotion au rôle admin
  await admin.postForm(`/admin/utilisateurs/${userId}`, {
    full_name: 'Ndeye Kouyaté-Diouf',
    email: 'ndeye.diouf@mandato.demo',
    phone: '+221 78 666 11 22',
    role: 'admin',
    new_password: '',
    is_active: 'on',
  }, '/admin/utilisateurs');

  const afterEdit = await admin.req('/admin/utilisateurs');
  assert.match(afterEdit.text_, /Ndeye Kouyaté-Diouf/);
  assert.match(afterEdit.text_, /ndeye\.diouf@mandato\.demo/);
  assert.match(afterEdit.text_, /\+221 78 666 11 22/);

  // Connexion avec le nouvel e-mail et accès admin accordé
  const ndeyeAdmin = client();
  await ndeyeAdmin.login('ndeye.diouf@mandato.demo', 'AgentUser2026!');
  assert.strictEqual((await ndeyeAdmin.req('/admin/services')).status, 200);
});

test('mobile : centre de notifications, API non-lues, notification staff et lecture', async () => {
  const koffi = client();
  await koffi.login('koffi.mensah@exemple.com');
  const admin = client();
  await admin.login('admin@mandato.demo');

  // Envoi d'un commentaire public par l'admin sur le dossier de Koffi
  const fiche = await admin.req('/admin/dossiers/REQ-2026-M3XR');
  assert.strictEqual(fiche.status, 200);
  await admin.postForm('/admin/dossiers/REQ-2026-M3XR/statut', {
    to_status: 'EN_COURS_ADMINISTRATION',
    public_comment: 'Document prêt au greffe, retrait demain.',
  }, '/admin/dossiers/REQ-2026-M3XR');

  const apiKoffi = await koffi.req('/api/notifications/non-lues');
  assert.strictEqual(apiKoffi.status, 200);
  const dataKoffi = JSON.parse(apiKoffi.text_);
  assert.ok(dataKoffi.count >= 1);
  assert.strictEqual(dataKoffi.items[0].url, '/dossiers/REQ-2026-M3XR');

  const notifPage = await koffi.req('/notifications');
  assert.strictEqual(notifPage.status, 200);
  assert.match(notifPage.text_, /Alertes sur votre téléphone/);
  assert.match(notifPage.text_, /data-enable-mobile-notif/);
  assert.match(notifPage.text_, /Document prêt au greffe, retrait demain\./);

  // Marquer une notification comme lue puis tout marquer comme lu
  await koffi.postForm(`/notifications/${dataKoffi.items[0].id}/lu`, {}, '/notifications');
  await koffi.postForm('/notifications/tout-lu', {}, '/notifications');

  const apiAfterRead = await koffi.req('/api/notifications/non-lues');
  const afterData = JSON.parse(apiAfterRead.text_);
  assert.strictEqual(afterData.count, 0);
});

test('PostgreSQL preparePgRunSql : pas de RETURNING id sur site_settings et sessions, et compteurs /agent', async () => {
  const { preparePgRunSql } = require('../src/db/database');
  assert.ok(!/RETURNING id/i.test(preparePgRunSql('INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value')));
  assert.ok(!/RETURNING id/i.test(preparePgRunSql('INSERT INTO sessions (token_hash, user_id, csrf_token, expires_at) VALUES (?, ?, ?, ?)')));
  assert.match(preparePgRunSql('INSERT INTO requests (reference) VALUES (?)'), /RETURNING id$/);

  const agent = client();
  await agent.login('agent@mandato.demo');
  const agentView = await agent.req('/agent');
  assert.strictEqual(agentView.status, 200);
  assert.match(agentView.text_, /Actives \(\d+\)/);
  assert.match(agentView.text_, /Collectes \/ terrain \(\d+\)/);
  assert.match(agentView.text_, /Terminées \(\d+\)/);
});

test('PWA : bannière d\u2019installation mobile, réinitialisation locale et Clear-Site-Data à la déconnexion', async () => {
  const guest = client();
  const home = await guest.req('/');
  assert.match(home.text_, /data-install-banner/);
  assert.match(home.text_, /data-install-trigger/);

  const profil = await guest.req('/profil');
  assert.match(profil.text_, /data-reset-pwa/);

  const c = client();
  await c.login('awa.diallo@exemple.com');
  const logout = await c.postForm('/deconnexion', {}, '/profil');
  assert.strictEqual(logout.status, 303);
  assert.strictEqual(logout.headers.get('clear-site-data'), '"cache"');
});

test('mobile UI : en-tête icônes recherche/suivi/aide sans Agent, grille services + popup, et Profil épuré', async () => {
  const admin = client();
  await admin.login('admin@mandato.demo');

  const home = await admin.req('/');
  assert.strictEqual(home.status, 200);
  assert.match(home.text_, /data-mobile-search-toggle/);
  assert.match(home.text_, /data-mobile-search-drawer/);
  assert.match(home.text_, /href="\/suivi"/);
  assert.match(home.text_, /data-help-open/);
  assert.match(home.text_, /data-help-dialog/);
  assert.match(home.text_, /service-tiles/);
  assert.match(home.text_, /data-service-tile/);
  assert.match(home.text_, /data-service-dialog/);

  // Pas de bouton Agent dans header-mobile-actions (déjà dans le menu du bas)
  const mobileHeaderMatch = home.text_.match(/class="header-mobile-actions">[\s\S]*?<\/div>/);
  assert.ok(mobileHeaderMatch);
  assert.ok(!/Mode agent terrain/.test(mobileHeaderMatch[0]));

  // Sur /profil, la rubrique d'aide n'est plus dans <main> (déplacée dans la popup d'aide)
  const profil = await admin.req('/profil');
  const mainMatch = profil.text_.match(/<main[\s\S]*?<\/main>/);
  assert.ok(mainMatch);
  assert.match(mainMatch[0], /Mon profil/);
  assert.ok(!/Assistance directe/.test(mainMatch[0]));
});

test('cartes rétractables (agrandir / rétracter) sur les détails de dossier et le profil', async () => {
  const admin = client();
  await admin.login('admin@mandato.demo');

  // 1. Page Profil connecté : contrôles globaux + cartes <details data-collapsible-card>
  const profil = await admin.req('/profil');
  assert.strictEqual(profil.status, 200);
  assert.match(profil.text_, /data-cards-controls/);
  assert.match(profil.text_, /Tout agrandir/);
  assert.match(profil.text_, /Tout rétracter/);
  assert.match(profil.text_, /data-collapsible-card/);
  assert.match(profil.text_, /id="profil-infos"[^>]*open/);
  assert.match(profil.text_, /id="profil-preferences"/);
  assert.match(profil.text_, /id="profil-app"/);

  // 2. Détails d'un dossier back-office : cartes rétractables présentes
  const adminDossier = await admin.req('/admin/dossiers/REQ-2026-M3XR');
  assert.strictEqual(adminDossier.status, 200);
  assert.match(adminDossier.text_, /data-cards-controls/);
  assert.match(adminDossier.text_, /id="admin-statut"[^>]*open/);
  assert.match(adminDossier.text_, /id="admin-documents"/);
  assert.match(adminDossier.text_, /id="admin-historique"/);

  // 3. Détails d'un dossier client : cartes rétractables avec ancres préservées
  const awa = client();
  await awa.login('awa.diallo@exemple.com');
  const clientDossier = await awa.req('/dossiers/REQ-2026-K7P4');
  assert.strictEqual(clientDossier.status, 200);
  assert.match(clientDossier.text_, /data-cards-controls/);
  assert.match(clientDossier.text_, /id="mandat"/);
  assert.match(clientDossier.text_, /id="coffre-fort"/);
  assert.match(clientDossier.text_, /id="devis"/);
  assert.match(clientDossier.text_, /id="echanges"/);
  assert.match(clientDossier.text_, /id="historique"/);
  assert.match(clientDossier.text_, /id="infos"/);
});

test('mobile/web : fichiers sans capture photo, icône de déconnexion et confidentialité des contacts client/agent', async () => {
  // 1. Pas d'option caméra (capture / image/*) sur les champs d'ajout de document
  const koffi = client();
  await koffi.login('koffi.mensah@exemple.com');
  const clientDossier = await koffi.req('/dossiers/REQ-2026-M3XR');
  assert.strictEqual(clientDossier.status, 200);
  assert.ok(!/capture="environment"/.test(clientDossier.text_));
  assert.ok(!/accept="image\/\*/.test(clientDossier.text_));
  assert.match(clientDossier.text_, /accept="application\/pdf,\.pdf,\.jpg,\.jpeg,\.png,\.webp"/);

  const demandePage = await koffi.req('/nouvelle-demande');
  assert.ok(!/accept="image\/\*/.test(demandePage.text_));

  // Le client ne voit pas les coordonnées de l'agent terrain (Moussa Sarr : +221 77 100 00 02)
  assert.ok(!/\+221 77 100 00 02/.test(clientDossier.text_));
  assert.ok(!/agent@mandato\.demo/.test(clientDossier.text_));

  // 2. Icône de déconnexion présente dans les en-têtes mobile et web pour tout utilisateur connecté
  assert.match(clientDossier.text_, /header-mobile-actions[\s\S]*?header-logout-btn/);
  assert.match(clientDossier.text_, /site-nav__actions[\s\S]*?header-logout-btn/);

  // 3. L'agent terrain ne voit pas les coordonnées du client ni la recherche par e-mail
  const agent = client();
  await agent.login('agent@mandato.demo');
  const agentHome = await agent.req('/agent');
  assert.ok(!/\+221 76 220 45 10/.test(agentHome.text_));
  assert.ok(!/tel:\+221762204510/.test(agentHome.text_));

  const agentDossier = await agent.req('/agent/dossiers/REQ-2026-M3XR');
  assert.strictEqual(agentDossier.status, 200);
  assert.ok(!/capture="environment"/.test(agentDossier.text_));
  assert.ok(!/accept="image\/\*/.test(agentDossier.text_));
  assert.match(agentDossier.text_, /accept="application\/pdf,\.pdf,\.jpg,\.jpeg,\.png,\.webp"/);
  assert.ok(!/\+221 76 220 45 10/.test(agentDossier.text_));
  assert.ok(!/koffi\.mensah@exemple\.com/.test(agentDossier.text_));
  assert.ok(!/\+221 77 100 00 02/.test(agentDossier.text_));
  assert.match(agentDossier.text_, /coordonnées réservées à l\u2019administrateur/);

  const agentSearchByEmail = await agent.req('/admin?q=koffi.mensah@exemple.com');
  assert.ok(!/REQ-2026-M3XR/.test(agentSearchByEmail.text_));

  // 4. L'administrateur voit bien tous les contacts (client + agent)
  const admin = client();
  await admin.login('admin@mandato.demo');
  const adminDossier = await admin.req('/admin/dossiers/REQ-2026-M3XR');
  assert.strictEqual(adminDossier.status, 200);
  assert.match(adminDossier.text_, /\+221 76 220 45 10/);
  assert.match(adminDossier.text_, /koffi\.mensah@exemple\.com/);
  assert.match(adminDossier.text_, /\+221 77 100 00 02/);

  // 5. En-tête fixe (.site-top-bar) et classe .demande-lead sur /nouvelle-demande
  assert.match(demandePage.text_, /class="site-top-bar"/);
  assert.match(demandePage.text_, /class="lead demande-lead"/);
});

test('utilisateurs séparés (gérants vs clients), suppression et recherche fusionnée /services', async () => {
  // 1. Barre de recherche fusionnée sur /services
  const svcPage = await client().req('/services');
  assert.strictEqual(svcPage.status, 200);
  assert.match(svcPage.text_, /search-bar--merged/);
  assert.match(svcPage.text_, /search-bar__input/);
  assert.match(svcPage.text_, /search-bar__btn/);

  // 2. Séparation gérants / clients, boutons Modifier / Supprimer / Annuler dans /admin/utilisateurs
  const admin = client();
  await admin.login('admin@mandato.demo');
  const usersPage = await admin.req('/admin/utilisateurs');
  assert.strictEqual(usersPage.status, 200);

  const gerantsSection = usersPage.text_.match(/id="section-gerants"[\s\S]*?(?=id="section-clients")/);
  const clientsSection = usersPage.text_.match(/id="section-clients"[\s\S]*$/);
  assert.ok(gerantsSection && clientsSection);
  assert.match(gerantsSection[0], /admin@mandato\.demo/);
  assert.match(gerantsSection[0], /agent@mandato\.demo/);
  assert.ok(!/awa\.diallo@exemple\.com/.test(gerantsSection[0]));
  assert.match(clientsSection[0], /awa\.diallo@exemple\.com/);
  assert.ok(!/agent@mandato\.demo/.test(clientsSection[0]));

  assert.match(usersPage.text_, /data-panel-toggle="create-user-panel"/);
  assert.match(usersPage.text_, /data-panel-cancel="create-user-panel"/);
  assert.match(usersPage.text_, /data-panel-toggle="edit-user-/);
  assert.match(usersPage.text_, /\/supprimer/);

  // 3. Création puis suppression d'un utilisateur (hors soi-même)
  await admin.postForm('/admin/utilisateurs', {
    full_name: 'Compte Temporaire',
    email: 'temp.delete@mandato.demo',
    phone: '+221 77 999 11 22',
    role: 'client',
    password: 'TempPassword2026!',
    is_active: 'on',
  }, '/admin/utilisateurs');

  const afterCreate = await admin.req('/admin/utilisateurs');
  const delMatch = afterCreate.text_.match(/action="\/admin\/utilisateurs\/(\d+)\/supprimer"(?:(?!<\/form>)[\s\S])*?aria-label="Supprimer Compte Temporaire"/);
  assert.ok(delMatch);
  await admin.postForm(`/admin/utilisateurs/${delMatch[1]}/supprimer`, {}, '/admin/utilisateurs');

  const afterDelete = await admin.req('/admin/utilisateurs');
  assert.ok(!/temp\.delete@mandato\.demo/.test(afterDelete.text_));
});

test('palette 60/30/10 (#F8F9FA, #0F2A4A, #D49A2A) appliquée dans CSS, gabarit et manifeste', async () => {
  const c = client();
  const [home, cssRes, manifestRes] = await Promise.all([
    c.req('/'),
    c.req('/css/app.css'),
    c.req('/manifest.webmanifest'),
  ]);
  assert.match(home.text_, /name="theme-color" content="#0F2A4A"/);
  assert.match(cssRes.text_, /--cream:\s*#F8F9FA/i);
  assert.match(cssRes.text_, /--blue-900:\s*#0F2A4A/i);
  assert.match(cssRes.text_, /--mint-500:\s*#D49A2A/i);
  const manifest = JSON.parse(manifestRes.text_);
  assert.strictEqual(manifest.theme_color, '#0F2A4A');
  assert.strictEqual(manifest.background_color, '#F8F9FA');
});

test('afficher/masquer présent sur tous les champs mot de passe', async () => {
  const guest = client();
  const [login, reg, demande] = await Promise.all([
    guest.req('/connexion'),
    guest.req('/inscription'),
    guest.req('/nouvelle-demande'),
  ]);
  assert.match(login.text_, /data-toggle-password="f-password"/);
  assert.match(reg.text_, /data-toggle-password="f-password"/);
  assert.match(reg.text_, /data-toggle-password="f-password_confirm"/);
  assert.match(demande.text_, /data-toggle-password="f-password"/);
  assert.match(demande.text_, /data-toggle-password="f-password_confirm"/);

  const admin = client();
  await admin.login('admin@mandato.demo');
  const usersPage = await admin.req('/admin/utilisateurs');
  assert.match(usersPage.text_, /data-toggle-password="new-user-pwd"/);
  assert.match(usersPage.text_, /data-toggle-password="usr-\d+-pwd"/);
});

test('cycle proforma après validation du mandat et facture acquittée après paiement', async () => {
  const c = client();
  await c.login('awa.diallo@exemple.com');
  const page = await c.req('/demande');

  const fd = new FormData();
  fd.set('_csrf', c.csrfOf(page.text_));
  fd.set('beneficiary_type', 'SELF');
  fd.set('service_id', '1');
  fd.set('target_administration', 'Mairie');
  fd.set('urgency', 'STANDARD');
  fd.set('description', 'Extrait pour test cycle proforma et facture.');
  fd.set('delivery_mode', 'UPLOAD');
  fd.set('piece_identite', new Blob([createPdf([{ text: 'CNI test' }])], { type: 'application/pdf' }), 'cni.pdf');
  fd.set('contact_name', 'Awa Diallo');
  fd.set('contact_phone', '+221 77 412 33 21');
  fd.set('contact_email', 'awa.diallo@exemple.com');
  fd.set('consent', 'on');

  const res = await c.req('/nouvelle-demande', { method: 'POST', body: fd });
  assert.strictEqual(res.status, 303, res.text_.slice(0, 300));
  const confirm = await c.req('/demande/confirmation');
  const ref = (confirm.text_.match(/REQ-\d{4}-[A-Z0-9]{4,6}/) || [])[0];
  assert.ok(ref);

  // Tant que le devis est BROUILLON, le PDF client est indisponible (404)
  assert.strictEqual((await c.req(`/dossiers/${ref}/devis/pdf`)).status, 404);

  // Dépôt du mandat signé par la cliente
  const dos = await c.req(`/dossiers/${ref}`);
  const mfd = new FormData();
  mfd.set('_csrf', c.csrfOf(dos.text_));
  mfd.set('mandat', new Blob([createPdf([{ text: 'Mandat signé' }])], { type: 'application/pdf' }), 'mandat.pdf');
  await c.req(`/dossiers/${ref}/mandat`, { method: 'POST', body: mfd });

  // Validation du mandat par l'admin -> envoi automatique du devis / proforma
  const admin = client();
  await admin.login('admin@mandato.demo');
  await admin.postForm(`/admin/dossiers/${ref}/mandat`, { decision: 'VALIDE' }, `/admin/dossiers/${ref}`);

  const afterVal = await c.req(`/dossiers/${ref}`);
  assert.match(afterVal.text_, /Devis \/ Proforma envoyé/);
  assert.match(afterVal.text_, /Votre devis \/ proforma est disponible/);

  const proformaPdf = await c.req(`/dossiers/${ref}/devis/pdf`);
  assert.strictEqual(proformaPdf.status, 200);
  assert.strictEqual(proformaPdf.headers.get('content-type'), 'application/pdf');
  assert.match(proformaPdf.text_, /PROFORMA/);

  // Paiement enregistré par l'admin -> envoi automatique de la facture acquittée
  await admin.postForm(`/admin/dossiers/${ref}/devis/payer`, {}, `/admin/dossiers/${ref}`);

  const afterPay = await c.req(`/dossiers/${ref}`);
  assert.match(afterPay.text_, /Payé — Facture envoyée/);
  assert.match(afterPay.text_, /Facture acquittée/);
  assert.match(afterPay.text_, /Votre facture acquittée est disponible/);

  const facturePdf = await c.req(`/dossiers/${ref}/devis/pdf`);
  assert.strictEqual(facturePdf.status, 200);
  assert.match(facturePdf.text_, /FACTURE ACQUITT/);
});
