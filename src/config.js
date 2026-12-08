/**
 * Configuration centralisée de l'application.
 * Prend en charge :
 * - le mode local (SQLite + disque chiffré dans data/ et storage/)
 * - le mode cloud Vercel + Supabase (PostgreSQL via DATABASE_URL + Supabase Storage privé)
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT_DIR = path.resolve(__dirname, '..');
const isProduction = process.env.NODE_ENV === 'production';
const isVercel = Boolean(process.env.VERCEL);

const databaseUrl = process.env.DATABASE_URL || '';
const rawSupabaseUrl = process.env.SUPABASE_URL || '';
const supabaseUrl = rawSupabaseUrl.replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, '');
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '';
const supabaseBucket = process.env.SUPABASE_STORAGE_BUCKET || 'mandato-vault';

// En environnement serverless Vercel (/var/task en lecture seule), repli vers /tmp si aucun répertoire local n'est fourni
const defaultDataDir = isVercel ? '/tmp/mandato-data' : path.join(ROOT_DIR, 'data');
const defaultStorageDir = isVercel ? '/tmp/mandato-storage' : path.join(ROOT_DIR, 'storage');

const DATA_DIR = process.env.DATA_DIR || defaultDataDir;
const STORAGE_DIR = process.env.STORAGE_DIR || defaultStorageDir;

if (!databaseUrl) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (!supabaseUrl || !supabaseServiceKey) {
  fs.mkdirSync(STORAGE_DIR, { recursive: true });
}

/**
 * Récupère un secret depuis l'environnement ; à défaut (développement uniquement),
 * génère une clé aléatoire stockée dans data/.secrets.json.
 */
function loadSecret(name, bytes = 32) {
  if (process.env[name]) return process.env[name];
  if (isProduction) {
    throw new Error(`Variable d'environnement obligatoire manquante en production : ${name}`);
  }
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const file = path.join(DATA_DIR, '.secrets.json');
  let secrets = {};
  if (fs.existsSync(file)) secrets = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!secrets[name]) {
    secrets[name] = crypto.randomBytes(bytes).toString('hex');
    fs.writeFileSync(file, JSON.stringify(secrets, null, 2), { mode: 0o600 });
  }
  return secrets[name];
}

const encryptionKeyHex = loadSecret('DOCUMENT_ENCRYPTION_KEY', 32);
if (!/^[0-9a-f]{64}$/i.test(encryptionKeyHex)) {
  throw new Error('DOCUMENT_ENCRYPTION_KEY doit contenir 64 caractères hexadécimaux (32 octets).');
}

// Plafond Vercel serverless : 4,5 Mo par requête ; on fixe 4 Mo par fichier sur Vercel, 10 Mo ailleurs
const maxFileSize = Number(process.env.MAX_FILE_SIZE_BYTES) || (isVercel ? 4 * 1024 * 1024 : 10 * 1024 * 1024);

module.exports = Object.freeze({
  appName: 'Mandato',
  baseline: 'Conciergerie administrative accessible',
  isProduction,
  isVercel,
  port: Number(process.env.PORT) || 3000,
  rootDir: ROOT_DIR,
  dataDir: DATA_DIR,
  storageDir: STORAGE_DIR,
  dbFile: process.env.DB_FILE || path.join(DATA_DIR, 'mandato.db'),
  databaseUrl,
  databaseSsl: process.env.DATABASE_SSL !== 'false',
  supabaseUrl,
  supabaseServiceKey,
  supabaseBucket,
  usePostgres: Boolean(databaseUrl),
  useSupabaseStorage: Boolean(supabaseUrl && supabaseServiceKey),
  sessionSecret: loadSecret('SESSION_SECRET', 32),
  documentKey: Buffer.from(encryptionKeyHex, 'hex'),
  sessionTtlMs: 1000 * 60 * 60 * 8, // 8 heures
  upload: {
    maxFileSize,
    maxFiles: 8,
    allowedMime: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
  },
  consentVersion: '2026-01',
  contact: {
    phone: '+221 33 000 00 00',
    whatsapp: '+221 77 000 00 00',
    email: 'contact@mandato.demo',
  },
});
