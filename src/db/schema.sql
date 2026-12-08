-- =====================================================================
-- Schéma de base de données Mandato (SQLite)
-- Conventions : dates ISO 8601 (UTC), booléens en INTEGER 0/1,
-- montants en FCFA entiers (pas de centimes).
-- =====================================================================

PRAGMA foreign_keys = ON;

-- ---------------------------------------------------------------------
-- Utilisateurs et rôles
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id                         INTEGER PRIMARY KEY AUTOINCREMENT,
  email                      TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  password_hash              TEXT    NOT NULL,
  full_name                  TEXT    NOT NULL,
  phone                      TEXT,
  role                       TEXT    NOT NULL DEFAULT 'client'
                             CHECK (role IN ('client', 'aidant', 'agent', 'admin')),
  notif_email                INTEGER NOT NULL DEFAULT 1,
  notif_whatsapp             INTEGER NOT NULL DEFAULT 0,
  notif_sms                  INTEGER NOT NULL DEFAULT 0,
  notif_call                 INTEGER NOT NULL DEFAULT 0,
  default_reduced_mobility   INTEGER NOT NULL DEFAULT 0,
  default_home_collection    INTEGER NOT NULL DEFAULT 0,
  default_accessibility_notes TEXT,
  is_active                  INTEGER NOT NULL DEFAULT 1,
  created_at                 TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  last_login_at              TEXT
);

-- Sessions serveur (le cookie ne contient qu'un jeton opaque ; on stocke son empreinte SHA-256)
CREATE TABLE IF NOT EXISTS sessions (
  token_hash  TEXT PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf_token  TEXT    NOT NULL,
  expires_at  TEXT    NOT NULL,
  created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- ---------------------------------------------------------------------
-- Catalogue de services
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS services (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  slug                 TEXT    NOT NULL UNIQUE,
  category             TEXT    NOT NULL
                       CHECK (category IN ('ETAT_CIVIL', 'DEPOT_RETRAIT', 'LEGALISATION', 'ACCOMPAGNEMENT')),
  name                 TEXT    NOT NULL,
  summary              TEXT    NOT NULL,
  fee_amount           INTEGER NOT NULL,          -- Honoraires Mandato (FCFA)
  express_fee_amount   INTEGER NOT NULL DEFAULT 0,-- Supplément honoraires Express (FCFA)
  travel_fee_amount    INTEGER NOT NULL DEFAULT 0,-- Frais de déplacement estimés (FCFA)
  admin_fees_amount    INTEGER NOT NULL DEFAULT 0,-- Débours estimés (timbres, droits) reversés à l'administration
  admin_fees_note      TEXT,
  delay_standard       TEXT    NOT NULL,          -- Délai lisible, ex. "3 à 5 jours ouvrés"
  delay_express        TEXT,
  required_documents   TEXT    NOT NULL DEFAULT '[]', -- Tableau JSON de libellés
  is_active            INTEGER NOT NULL DEFAULT 1,
  sort_order           INTEGER NOT NULL DEFAULT 0
);

-- ---------------------------------------------------------------------
-- Dossiers (demandes)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS requests (
  id                         INTEGER PRIMARY KEY AUTOINCREMENT,
  reference                  TEXT    NOT NULL UNIQUE,      -- ex. REQ-2026-K7P4
  user_id                    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  service_id                 INTEGER NOT NULL REFERENCES services(id),
  -- Étape 1 : bénéficiaire et accessibilité
  beneficiary_type           TEXT    NOT NULL CHECK (beneficiary_type IN ('SELF', 'PROCHE')),
  beneficiary_name           TEXT    NOT NULL,
  beneficiary_relation       TEXT,
  needs_reduced_mobility     INTEGER NOT NULL DEFAULT 0,
  needs_home_collection      INTEGER NOT NULL DEFAULT 0,
  prefers_phone_call         INTEGER NOT NULL DEFAULT 0,
  accessibility_notes        TEXT,
  -- Étape 2 : prestation
  target_administration      TEXT    NOT NULL,
  urgency                    TEXT    NOT NULL DEFAULT 'STANDARD' CHECK (urgency IN ('STANDARD', 'EXPRESS')),
  description                TEXT    NOT NULL,
  -- Étape 3 : remise des pièces
  delivery_mode              TEXT    NOT NULL CHECK (delivery_mode IN ('UPLOAD', 'COLLECTE')),
  collection_address         TEXT,
  collection_date            TEXT,
  collection_slot            TEXT,
  -- Étape 4 : coordonnées et consentement
  contact_name               TEXT    NOT NULL,
  contact_phone              TEXT    NOT NULL,
  contact_whatsapp           INTEGER NOT NULL DEFAULT 0,
  contact_email              TEXT    NOT NULL,
  consent_version            TEXT    NOT NULL,
  consent_at                 TEXT    NOT NULL,
  -- Suivi
  status                     TEXT    NOT NULL DEFAULT 'NOUVELLE_DEMANDE'
                             CHECK (status IN ('NOUVELLE_DEMANDE', 'EN_ATTENTE_VALIDATION', 'PIECES_MANQUANTES',
                                               'PRET_POUR_EXECUTION', 'EN_COURS_ADMINISTRATION',
                                               'DEPOSE_EN_ATTENTE_RETRAIT', 'RESTITUTION_EN_COURS', 'CLOTUREE', 'ANNULEE')),
  assigned_agent_id          INTEGER REFERENCES users(id) ON DELETE SET NULL,
  purge_scheduled_at         TEXT,
  identity_purged_at         TEXT,
  closed_at                  TEXT,
  created_at                 TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at                 TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_requests_user   ON requests(user_id);
CREATE INDEX IF NOT EXISTS idx_requests_status ON requests(status);
CREATE INDEX IF NOT EXISTS idx_requests_agent  ON requests(assigned_agent_id);

-- ---------------------------------------------------------------------
-- Documents (stockés chiffrés AES-256-GCM sur disque)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS documents (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id     INTEGER NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  uploaded_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  category       TEXT    NOT NULL
                 CHECK (category IN ('PIECE_IDENTITE', 'JUSTIFICATIF', 'MANDAT_SIGNE', 'RECEPISSE', 'DOCUMENT_FINAL', 'AUTRE')),
  direction      TEXT    NOT NULL DEFAULT 'CLIENT_VERS_EQUIPE'
                 CHECK (direction IN ('CLIENT_VERS_EQUIPE', 'EQUIPE_VERS_CLIENT')),
  original_name  TEXT    NOT NULL,
  mime_type      TEXT    NOT NULL,
  size_bytes     INTEGER NOT NULL,
  storage_key    TEXT,                 -- Nom du fichier chiffré (NULL une fois purgé)
  iv             TEXT,                 -- Vecteur d'initialisation (hex)
  auth_tag       TEXT,                 -- Tag d'authentification GCM (hex)
  sha256         TEXT    NOT NULL,     -- Empreinte du fichier en clair (intégrité)
  purged_at      TEXT,
  created_at     TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_documents_request ON documents(request_id);

-- ---------------------------------------------------------------------
-- Mandat de représentation (un par dossier)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS mandates (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id          INTEGER NOT NULL UNIQUE REFERENCES requests(id) ON DELETE CASCADE,
  status              TEXT    NOT NULL DEFAULT 'A_SIGNER'
                      CHECK (status IN ('A_SIGNER', 'DEPOSE', 'VALIDE', 'REFUSE')),
  mandator_name       TEXT    NOT NULL,   -- Personne qui donne mandat (bénéficiaire)
  signed_document_id  INTEGER REFERENCES documents(id) ON DELETE SET NULL,
  reviewed_by         INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at         TEXT,
  rejection_reason    TEXT,
  created_at          TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at          TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- ---------------------------------------------------------------------
-- Historique des statuts (commentaire public + note interne)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS request_timeline (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id      INTEGER NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  author_id       INTEGER REFERENCES users(id) ON DELETE SET NULL,
  from_status     TEXT,
  to_status       TEXT    NOT NULL,
  public_comment  TEXT,   -- Visible et notifié au client
  internal_note   TEXT,   -- Visible uniquement par l'équipe
  created_at      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_timeline_request ON request_timeline(request_id);

-- ---------------------------------------------------------------------
-- Devis / factures : honoraires distincts des débours officiels
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS invoices (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id         INTEGER NOT NULL UNIQUE REFERENCES requests(id) ON DELETE CASCADE,
  number             TEXT    NOT NULL UNIQUE,        -- ex. DEV-2026-0003
  fee_amount          INTEGER NOT NULL DEFAULT 0,     -- Honoraires (prestation Mandato)
  express_fee_amount  INTEGER NOT NULL DEFAULT 0,     -- Supplément Express
  travel_fee_amount   INTEGER NOT NULL DEFAULT 0,     -- Frais de déplacement (collecte / restitution)
  disbursements       TEXT    NOT NULL DEFAULT '[]',  -- JSON [{label, amount}] : timbres, droits, débours
  disbursements_total INTEGER NOT NULL DEFAULT 0,
  total_amount       INTEGER NOT NULL DEFAULT 0,
  status             TEXT    NOT NULL DEFAULT 'BROUILLON'
                     CHECK (status IN ('BROUILLON', 'ENVOYE', 'ACCEPTE', 'PAYE', 'ANNULE')),
  notes              TEXT,
  accepted_at        TEXT,
  paid_at            TEXT,
  created_at         TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at         TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- ---------------------------------------------------------------------
-- Boîte d'envoi des notifications (email / SMS / WhatsApp simulés)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notifications (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id  INTEGER REFERENCES requests(id) ON DELETE CASCADE,
  user_id     INTEGER REFERENCES users(id) ON DELETE CASCADE,
  channel     TEXT    NOT NULL CHECK (channel IN ('EMAIL', 'SMS', 'WHATSAPP', 'APPEL')),
  recipient   TEXT    NOT NULL,
  subject     TEXT    NOT NULL,
  body        TEXT    NOT NULL,
  read_at     TEXT,
  created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- ---------------------------------------------------------------------
-- Paramètres généraux du site (assistance, horaires, détails tarifaires)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS site_settings (
  key         TEXT    PRIMARY KEY,
  value       TEXT    NOT NULL,
  updated_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
