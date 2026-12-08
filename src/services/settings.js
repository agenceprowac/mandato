/**
 * Gestion des paramètres généraux du site (coordonnées d'assistance, horaires,
 * explication des frais) et du catalogue des services souhaités (tarifs & pièces requises).
 */
'use strict';

const config = require('../config');
const domain = require('../lib/domain');
const { all, one, run, now } = require('../db/database');
const { str, amount, bool, isEmail, isPhone } = require('../lib/validation');

const DEFAULT_SETTINGS = Object.freeze({
  contact_phone: config.contact.phone,
  contact_whatsapp: config.contact.whatsapp,
  contact_email: config.contact.email,
  opening_hours: 'Du lundi au samedi, 8 h – 19 h',
  fees_details: 'Honoraires : rémunération de Mandato pour la prise en charge complète de votre démarche (constitution, attente au guichet, suivi). Frais administratifs (débours) : timbres fiscaux, droits officiels et éventuels frais de déplacement lors d\u2019une collecte à domicile, refacturés à l\u2019identique, justificatif à l\u2019appui.',
});

const SETTING_KEYS = Object.keys(DEFAULT_SETTINGS);

/** Retourne les paramètres généraux fusionnés avec les valeurs par défaut. */
async function getSiteSettings() {
  const rows = await all('SELECT key, value FROM site_settings');
  const map = { ...DEFAULT_SETTINGS };
  for (const row of rows) {
    if (SETTING_KEYS.includes(row.key) && row.value) {
      map[row.key] = row.value;
    }
  }
  return map;
}

/** Valide puis enregistre les paramètres d'assistance, d'horaires et de frais. */
function validateSiteSettings(body) {
  const data = {
    contact_phone: str(body.contact_phone, 30),
    contact_whatsapp: str(body.contact_whatsapp, 30),
    contact_email: str(body.contact_email, 160).toLowerCase(),
    opening_hours: str(body.opening_hours, 140),
    fees_details: str(body.fees_details, 1000),
  };
  const errors = {};
  if (!isPhone(data.contact_phone)) errors.contact_phone = 'Indiquez un numéro de téléphone valide (8 chiffres minimum).';
  if (!isPhone(data.contact_whatsapp)) errors.contact_whatsapp = 'Indiquez un numéro WhatsApp valide (8 chiffres minimum).';
  if (!isEmail(data.contact_email)) errors.contact_email = 'Indiquez une adresse e-mail valide.';
  if (data.opening_hours.length < 3) errors.opening_hours = 'Indiquez les heures d\u2019ouverture (3 caractères minimum).';
  if (data.fees_details.length < 10) errors.fees_details = 'Décrivez les frais de prestation (10 caractères minimum).';
  return { data, errors };
}

async function saveSiteSettings(data) {
  const ts = now();
  for (const key of SETTING_KEYS) {
    await run(
      `INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      key, data[key], ts,
    );
  }
}

/** Génère un slug lisible et unique à partir du nom d'un service. */
function slugify(text) {
  return String(text || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'service';
}

async function uniqueServiceSlug(baseName) {
  const base = slugify(baseName);
  let slug = base;
  let n = 2;
  while (await one('SELECT 1 FROM services WHERE slug = ?', slug)) {
    slug = `${base}-${n}`;
    n += 1;
  }
  return slug;
}

/** Retourne tous les services (actifs et masqués) pour le back-office. */
async function listAllServices() {
  return (await all('SELECT * FROM services ORDER BY sort_order, id'))
    .map((s) => ({
      ...s,
      requiredDocuments: JSON.parse(s.required_documents || '[]'),
    }));
}

/** Découpe le champ texte « pièces requises » (une pièce par ligne). */
function parseRequiredDocuments(rawText) {
  return String(rawText || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 20)
    .map((line) => line.slice(0, 180));
}

/** Valide les champs d'un service (création ou mise à jour). */
function validateServiceForm(body) {
  const category = str(body.category, 30);
  const name = str(body.name, 140);
  const summary = str(body.summary, 500);
  const feeAmount = amount(body.fee_amount);
  const expressFeeAmount = body.express_fee_amount !== undefined && String(body.express_fee_amount).trim() !== ''
    ? amount(body.express_fee_amount) : 0;
  const travelFeeAmount = body.travel_fee_amount !== undefined && String(body.travel_fee_amount).trim() !== ''
    ? amount(body.travel_fee_amount) : 0;
  const adminFeesAmount = body.admin_fees_amount !== undefined && String(body.admin_fees_amount).trim() !== ''
    ? amount(body.admin_fees_amount) : 0;
  const adminFeesNote = str(body.admin_fees_note, 400);
  const delayStandard = str(body.delay_standard, 80);
  const delayExpress = str(body.delay_express, 80);
  const requiredDocsText = String(body.required_documents_text || '').slice(0, 3000);
  const requiredDocuments = parseRequiredDocuments(requiredDocsText);
  const sortOrderRaw = String(body.sort_order ?? '').trim();
  const sortOrder = sortOrderRaw === '' ? 0 : amount(sortOrderRaw);
  const isActive = bool(body.is_active);

  const errors = {};
  if (!domain.CATEGORIES[category]) errors.category = 'Choisissez une catégorie valide.';
  if (name.length < 3) errors.name = 'Indiquez le nom du service (3 caractères minimum).';
  if (summary.length < 10) errors.summary = 'Décrivez brièvement le service (10 caractères minimum).';
  if (feeAmount === null) errors.fee_amount = 'Indiquez un montant d\u2019honoraires entier positif (FCFA).';
  if (expressFeeAmount === null) errors.express_fee_amount = 'Supplément Express invalide (entier positif ou 0).';
  if (travelFeeAmount === null) errors.travel_fee_amount = 'Frais de déplacement invalides (entier positif ou 0).';
  if (adminFeesAmount === null) errors.admin_fees_amount = 'Frais administratifs invalides (entier positif ou 0).';
  if (delayStandard.length < 2) errors.delay_standard = 'Indiquez le délai standard.';
  if (sortOrder === null) errors.sort_order = 'L\u2019ordre d\u2019affichage doit être un entier positif.';
  if (requiredDocuments.length === 0) errors.required_documents_text = 'Ajoutez au moins une pièce requise (une par ligne).';

  return {
    data: {
      category,
      name,
      summary,
      fee_amount: feeAmount ?? 0,
      express_fee_amount: expressFeeAmount ?? 0,
      travel_fee_amount: travelFeeAmount ?? 0,
      admin_fees_amount: adminFeesAmount ?? 0,
      admin_fees_note: adminFeesNote || null,
      delay_standard: delayStandard,
      delay_express: delayExpress || null,
      required_documents: JSON.stringify(requiredDocuments),
      requiredDocuments,
      required_documents_text: requiredDocsText,
      sort_order: sortOrder ?? 0,
      is_active: isActive,
    },
    errors,
  };
}

async function createService(data) {
  const slug = await uniqueServiceSlug(data.name);
  const res = await run(
    `INSERT INTO services (slug, category, name, summary, fee_amount, express_fee_amount, travel_fee_amount,
                           admin_fees_amount, admin_fees_note, delay_standard, delay_express, required_documents, is_active, sort_order)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    slug, data.category, data.name, data.summary, data.fee_amount, data.express_fee_amount, data.travel_fee_amount,
    data.admin_fees_amount, data.admin_fees_note, data.delay_standard, data.delay_express, data.required_documents,
    data.is_active, data.sort_order,
  );
  return res.lastInsertRowid;
}

async function updateService(id, data) {
  await run(
    `UPDATE services
        SET category = ?, name = ?, summary = ?, fee_amount = ?, express_fee_amount = ?, travel_fee_amount = ?,
            admin_fees_amount = ?, admin_fees_note = ?, delay_standard = ?, delay_express = ?,
            required_documents = ?, is_active = ?, sort_order = ?
      WHERE id = ?`,
    data.category, data.name, data.summary, data.fee_amount, data.express_fee_amount, data.travel_fee_amount,
    data.admin_fees_amount, data.admin_fees_note, data.delay_standard, data.delay_express,
    data.required_documents, data.is_active, data.sort_order, id,
  );
}

module.exports = {
  DEFAULT_SETTINGS,
  getSiteSettings,
  validateSiteSettings,
  saveSiteSettings,
  listAllServices,
  validateServiceForm,
  createService,
  updateService,
};
