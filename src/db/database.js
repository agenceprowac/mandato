/**
 * Couche d'accès à la base de données (asynchrone unifiée).
 * - Si DATABASE_URL est défini : PostgreSQL (Supabase) via le pilote `pg`.
 * - Sinon : SQLite natif (`node:sqlite`) en local / tests.
 * Expose : migrate(), one(), all(), run(), transaction(), resetDatabase(), close(), now().
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { AsyncLocalStorage } = require('node:async_hooks');
const config = require('../config');

/** Normalise les paramètres : `undefined` -> NULL, booléens -> 0/1. */
function normalize(params) {
  return params.map((p) => {
    if (p === undefined) return null;
    if (typeof p === 'boolean') return p ? 1 : 0;
    return p;
  });
}

/** Horodatage ISO UTC sans millisecondes. */
function now() {
  return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/**
 * Nettoie et analyse une chaîne de connexion PostgreSQL (Supabase / standard).
 * Tolère les espaces/guillemets accidentels, le préfixe `DATABASE_URL=`
 * ainsi que les caractères spéciaux non encodés dans le mot de passe (`#`, `@`, `?`, `/`, `%`, `[`, `]`, etc.).
 */
function parsePostgresConnection(rawUrl, useSsl = true) {
  let cleaned = String(rawUrl || '').trim();
  while (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  if (/^DATABASE_URL\s*=/i.test(cleaned)) {
    cleaned = cleaned.replace(/^DATABASE_URL\s*=\s*/i, '').trim();
    while (
      (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
      (cleaned.startsWith("'") && cleaned.endsWith("'"))
    ) {
      cleaned = cleaned.slice(1, -1).trim();
    }
  }

  if (!cleaned) {
    throw new Error('DATABASE_URL est vide.');
  }
  if (/\[(YOUR-DATABASE-PASSWORD|PASSWORD|MOT_DE_PASSE)\]|TON_MOT_DE_PASSE|VOTRE_MOT_DE_PASSE/i.test(cleaned)) {
    throw new Error(
      'DATABASE_URL contient encore le texte indicatif [YOUR-DATABASE-PASSWORD] ; remplacez-le (sans crochets) par votre mot de passe PostgreSQL Supabase.'
    );
  }

  let parsed = null;
  try {
    const candidate = new URL(cleaned);
    // N'accepte l'analyse directe que s'il n'y a ni fragment '#' ni '@' résiduel dans le chemin/la requête
    if (
      candidate.hostname &&
      !candidate.hash &&
      !candidate.pathname.includes('@') &&
      !candidate.search.includes('@') &&
      !(candidate.username === '' && cleaned.includes('@'))
    ) {
      parsed = candidate;
    }
  } catch { /* tente l'encodage automatique des identifiants ci-dessous */ }

  if (!parsed) {
    const schemeMatch = cleaned.match(/^(postgres(?:ql)?:\/\/)(.+)$/i);
    if (!schemeMatch) {
      const prefix = cleaned.slice(0, 18).replace(/:\/\/.*/, '://...');
      throw new Error(
        `DATABASE_URL doit commencer par postgresql:// ou postgres:// (reçu : "${prefix}", longueur ${cleaned.length}).`
      );
    }

    const [, scheme, rest] = schemeMatch;
    // Recherche le '@' séparant identifiants et hôte (en partant de la droite au cas où le mot de passe contiendrait '@')
    let atIdx = -1;
    for (let i = rest.length - 1; i >= 0; i -= 1) {
      if (rest[i] !== '@') continue;
      const after = rest.slice(i + 1);
      if (/^([a-zA-Z0-9._-]+|\[[0-9a-fA-F:]+\])(:\d{1,5})?(\/[^?#]*)?(\?.*)?$/.test(after)) {
        atIdx = i;
        break;
      }
    }

    if (atIdx <= 0) {
      throw new Error(
        'DATABASE_URL invalide : séparateur "@" ou nom d’hôte introuvable après les identifiants.'
      );
    }

    const creds = rest.slice(0, atIdx);
    const hostAndPath = rest.slice(atIdx + 1);
    const colonIdx = creds.indexOf(':');
    const rawUser = colonIdx === -1 ? creds : creds.slice(0, colonIdx);
    const rawPass = colonIdx === -1 ? '' : creds.slice(colonIdx + 1);

    if (rawPass.startsWith('[') && rawPass.endsWith(']')) {
      console.warn(
        "[db] Attention : le mot de passe dans DATABASE_URL est entouré de crochets '[' ']'. Retirez-les si vous avez gardé ceux du modèle Supabase."
      );
    }

    const rebuilt = `${scheme}${encodeURIComponent(rawUser)}:${encodeURIComponent(rawPass)}@${hostAndPath}`;
    try {
      parsed = new URL(rebuilt);
    } catch {
      throw new Error(
        `DATABASE_URL reste invalide même après encodage du mot de passe (hôte détecté : "${hostAndPath.split(/[/?]/)[0]}").`
      );
    }
  }

  if (!/^postgres(?:ql)?:$/i.test(parsed.protocol) || !parsed.hostname) {
    throw new Error(`DATABASE_URL invalide (protocole "${parsed.protocol}", hôte "${parsed.hostname}").`);
  }

  if (useSsl) {
    // Évite que ?sslmode=require dans l'URI n'écrase rejectUnauthorized: false sous pg >= 8.13
    parsed.searchParams.delete('sslmode');
  }

  const safeDecode = (s) => {
    try { return decodeURIComponent(s); } catch { return s; }
  };

  return {
    host: parsed.hostname.replace(/^\[(.+)\]$/, '$1'),
    port: parsed.port ? Number(parsed.port) : 5432,
    user: safeDecode(parsed.username),
    password: safeDecode(parsed.password),
    database: safeDecode(parsed.pathname.replace(/^\//, '')) || 'postgres',
    ssl: useSsl ? { rejectUnauthorized: false } : false,
  };
}

/** Remplace les `?` SQLite par `$1, $2...` sans toucher aux littéraux `'...'`. */
function toPgSql(sql) {
  let out = '';
  let idx = 0;
  let inQuote = false;
  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i];
    if (ch === "'") {
      out += ch;
      if (inQuote && sql[i + 1] === "'") { out += "'"; i += 1; }
      else inQuote = !inQuote;
    } else if (!inQuote && ch === '?') {
      idx += 1;
      out += `$${idx}`;
    } else {
      out += ch;
    }
  }
  return out;
}

/** Prépare une requête INSERT/UPDATE/DELETE pour PostgreSQL (sans `RETURNING id` pour les tables sans colonne `id`). */
function preparePgRunSql(sql) {
  let pgSql = toPgSql(sql).trim();
  const isInsert = /^insert\s+into\s+/i.test(pgSql);
  const hasReturning = /\breturning\b/i.test(pgSql);
  const noIdTable = /^insert\s+into\s+(sessions|site_settings)\b/i.test(pgSql);
  if (isInsert && !hasReturning && !noIdTable) {
    pgSql = `${pgSql.replace(/;$/, '')} RETURNING id`;
  }
  return pgSql;
}

/* ================================================================== */
/* Implémentation PostgreSQL (Supabase)                                */
/* ================================================================== */
function createPostgresAdapter() {
  const { Pool, types } = require('pg');
  // Convertit les BIGINT (ex. COUNT(*)) en nombres JavaScript comme en SQLite
  types.setTypeParser(20, (v) => Number(v));

  let pool = null;
  let configError = null;
  try {
    const pgConfig = parsePostgresConnection(config.databaseUrl, config.databaseSsl);
    pool = new Pool({
      ...pgConfig,
      max: config.isVercel ? 5 : 10,
      idleTimeoutMillis: 20_000,
    });
  } catch (err) {
    configError = err;
    console.error('[db] Configuration DATABASE_URL invalide :', err.message);
  }

  function getPool() {
    if (configError) throw configError;
    return pool;
  }

  const txContext = new AsyncLocalStorage();

  function executor() {
    const store = txContext.getStore();
    return store ? store.client : getPool();
  }

  async function migrate() {
    const activePool = getPool();
    const statements = require('./schema.pg');
    for (const stmt of statements) {
      await activePool.query(stmt);
    }
  }

  async function one(sql, ...params) {
    const res = await executor().query(toPgSql(sql), normalize(params));
    return res.rows[0];
  }

  async function all(sql, ...params) {
    const res = await executor().query(toPgSql(sql), normalize(params));
    return res.rows;
  }

  async function run(sql, ...params) {
    const pgSql = preparePgRunSql(sql);
    const res = await executor().query(pgSql, normalize(params));
    return {
      changes: res.rowCount || 0,
      lastInsertRowid: res.rows[0] && res.rows[0].id !== undefined ? Number(res.rows[0].id) : 0,
    };
  }

  async function transaction(fn) {
    const existing = txContext.getStore();
    if (existing) {
      const sp = `sp_${existing.depth}`;
      existing.depth += 1;
      await existing.client.query(`SAVEPOINT ${sp}`);
      try {
        const result = await fn();
        existing.depth -= 1;
        await existing.client.query(`RELEASE SAVEPOINT ${sp}`);
        return result;
      } catch (err) {
        existing.depth -= 1;
        await existing.client.query(`ROLLBACK TO SAVEPOINT ${sp}`);
        throw err;
      }
    }
    const client = await getPool().connect();
    try {
      await client.query('BEGIN');
      const result = await txContext.run({ client, depth: 1 }, fn);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async function resetTables(tables) {
    await executor().query(`TRUNCATE TABLE ${tables.join(', ')} RESTART IDENTITY CASCADE`);
  }

  async function close() {
    if (pool) await pool.end();
  }

  return { migrate, one, all, run, transaction, resetTables, close, now };
}

/* ================================================================== */
/* Implémentation SQLite (développement local et tests)                */
/* ================================================================== */
function createSqliteAdapter() {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(config.dbFile);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');

  const cache = new Map();
  function stmt(sql) {
    let s = cache.get(sql);
    if (!s) { s = db.prepare(sql); cache.set(sql, s); }
    return s;
  }

  const txContext = new AsyncLocalStorage();
  let queue = Promise.resolve();

  async function migrate() {
    const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
    db.exec(sql);
    const ensureCol = (table, col, def) => {
      const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
      if (!cols.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
    };
    ensureCol('users', 'notif_email', 'INTEGER NOT NULL DEFAULT 1');
    ensureCol('users', 'notif_whatsapp', 'INTEGER NOT NULL DEFAULT 0');
    ensureCol('users', 'notif_sms', 'INTEGER NOT NULL DEFAULT 0');
    ensureCol('users', 'notif_call', 'INTEGER NOT NULL DEFAULT 0');
    ensureCol('users', 'default_reduced_mobility', 'INTEGER NOT NULL DEFAULT 0');
    ensureCol('users', 'default_home_collection', 'INTEGER NOT NULL DEFAULT 0');
    ensureCol('users', 'default_accessibility_notes', 'TEXT');
    ensureCol('services', 'travel_fee_amount', 'INTEGER NOT NULL DEFAULT 0');
    ensureCol('requests', 'purge_scheduled_at', 'TEXT');
    ensureCol('invoices', 'travel_fee_amount', 'INTEGER NOT NULL DEFAULT 0');
  }

  async function one(sql, ...params) {
    return stmt(sql).get(...normalize(params));
  }

  async function all(sql, ...params) {
    return stmt(sql).all(...normalize(params));
  }

  async function run(sql, ...params) {
    const r = stmt(sql).run(...normalize(params));
    return { changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) };
  }

  async function transaction(fn) {
    const existing = txContext.getStore();
    if (existing) {
      const sp = `sp_${existing.depth}`;
      existing.depth += 1;
      db.exec(`SAVEPOINT ${sp}`);
      try {
        const result = await fn();
        existing.depth -= 1;
        db.exec(`RELEASE ${sp}`);
        return result;
      } catch (err) {
        existing.depth -= 1;
        db.exec(`ROLLBACK TO ${sp}`);
        throw err;
      }
    }
    // Sérialise les transactions de premier niveau sur la connexion SQLite unique
    const runTx = async () => {
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = await txContext.run({ depth: 1 }, fn);
        db.exec('COMMIT');
        return result;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    };
    const next = queue.then(runTx, runTx);
    queue = next.catch(() => {});
    return next;
  }

  async function resetTables(tables) {
    for (const t of tables) db.exec(`DELETE FROM ${t}`);
    db.exec('DELETE FROM sqlite_sequence');
  }

  async function close() {
    db.close();
  }

  return { db, migrate, one, all, run, transaction, resetTables, close, now };
}

const adapter = config.usePostgres ? createPostgresAdapter() : createSqliteAdapter();
module.exports = { ...adapter, parsePostgresConnection, preparePgRunSql };
