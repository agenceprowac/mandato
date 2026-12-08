/**
 * Coffre-fort documentaire : chiffrement AES-256-GCM côté serveur.
 * - Chaque fichier reçoit un IV aléatoire unique ; le tag GCM garantit l'intégrité.
 * - En mode Supabase (SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY), les octets chiffrés
 *   sont stockés dans un bucket privé Supabase Storage.
 * - Sinon, stockage sur disque local (storage/*.bin) avec écrasement aléatoire à la purge.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const config = require('../config');

const ALGO = 'aes-256-gcm';

let supabaseClient = null;
function getSupabase() {
  if (!supabaseClient) {
    const { createClient } = require('@supabase/supabase-js');
    supabaseClient = createClient(config.supabaseUrl, config.supabaseServiceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return supabaseClient;
}

/** Détecte le type MIME réel à partir des premiers octets. */
function detectMime(buffer) {
  if (!buffer || buffer.length < 12) return null;
  if (buffer.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buffer.subarray(0, 4).toString('latin1') === 'RIFF' && buffer.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

/** Nettoie un nom de fichier pour l'affichage et l'en-tête Content-Disposition. */
function sanitizeFilename(name) {
  const base = path.basename(String(name || 'document')).normalize('NFC');
  const cleaned = base.replace(/[^\p{L}\p{N}._\- ()]/gu, '_').replace(/\s+/g, ' ').trim();
  return (cleaned || 'document').slice(0, 120);
}

let bucketReady = false;
/** Crée le bucket privé Supabase s'il n'existe pas encore (sans erreur s'il existe déjà). */
async function ensureBucket() {
  if (!config.useSupabaseStorage || bucketReady) return;
  const { error } = await getSupabase().storage.createBucket(config.supabaseBucket, { public: false });
  if (error && !/already exists|duplicate/i.test(error.message || '')) {
    throw new Error(`Bucket Supabase inaccessible (${config.supabaseBucket}) : ${error.message}`);
  }
  bucketReady = true;
}

/**
 * Chiffre et stocke un buffer.
 * @returns {Promise<{storageKey, iv, authTag, sha256, size}>}
 */
async function storeEncrypted(buffer) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGO, config.documentKey, iv);
  const encrypted = Buffer.concat([cipher.update(buffer), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const storageKey = `${crypto.randomUUID()}.bin`;

  if (config.useSupabaseStorage) {
    await ensureBucket();
    const { error } = await getSupabase().storage
      .from(config.supabaseBucket)
      .upload(storageKey, encrypted, { contentType: 'application/octet-stream', upsert: false });
    if (error) throw new Error(`Échec de l'envoi vers le coffre-fort Supabase : ${error.message}`);
  } else {
    fs.writeFileSync(path.join(config.storageDir, storageKey), encrypted, { mode: 0o600 });
  }

  return {
    storageKey,
    iv: iv.toString('hex'),
    authTag: authTag.toString('hex'),
    sha256: crypto.createHash('sha256').update(buffer).digest('hex'),
    size: buffer.length,
  };
}

/** Déchiffre un document ; lève une erreur si le fichier a été altéré ou est introuvable. */
async function readDecrypted(doc) {
  if (!doc.storage_key) throw new Error('Document purgé ou indisponible');
  const key = path.basename(doc.storage_key);
  let encrypted;

  if (config.useSupabaseStorage) {
    const { data, error } = await getSupabase().storage.from(config.supabaseBucket).download(key);
    if (error || !data) throw new Error('Impossible de télécharger le document chiffré');
    encrypted = Buffer.from(await data.arrayBuffer());
  } else {
    encrypted = fs.readFileSync(path.join(config.storageDir, key));
  }

  const decipher = crypto.createDecipheriv(ALGO, config.documentKey, Buffer.from(doc.iv, 'hex'));
  decipher.setAuthTag(Buffer.from(doc.auth_tag, 'hex'));
  return Buffer.concat([decipher.update(encrypted), decipher.final()]);
}

/** Purge sécurisée : suppression du bucket Supabase ou écrasement aléatoire + suppression disque. */
async function secureDelete(storageKey) {
  if (!storageKey) return;
  const key = path.basename(storageKey);

  if (config.useSupabaseStorage) {
    await getSupabase().storage.from(config.supabaseBucket).remove([key]);
    return;
  }

  const file = path.join(config.storageDir, key);
  if (!fs.existsSync(file)) return;
  const { size } = fs.statSync(file);
  const fd = fs.openSync(file, 'r+');
  try {
    fs.writeSync(fd, crypto.randomBytes(Math.max(size, 1)), 0, Math.max(size, 1), 0);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.unlinkSync(file);
}

module.exports = { detectMime, sanitizeFilename, storeEncrypted, readDecrypted, secureDelete };
