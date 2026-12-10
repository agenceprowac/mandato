/**
 * Référentiels métier : statuts, catégories, transitions autorisées, libellés.
 * Source unique de vérité partagée par les routes, les vues et les validations.
 */
'use strict';

/** Ordre et présentation des statuts de dossier. `step` alimente la barre de progression. */
const STATUSES = {
  NOUVELLE_DEMANDE: {
    label: 'Nouvelle demande', step: 1, tone: 'info',
    clientHint: 'Votre demande est bien reçue. Un conseiller l\u2019étudie sous 24 h ouvrées.',
  },
  EN_ATTENTE_VALIDATION: {
    label: 'En attente de validation', step: 2, tone: 'info',
    clientHint: 'Nous vérifions vos pièces et votre mandat de représentation.',
  },
  PIECES_MANQUANTES: {
    label: 'Pièces manquantes', step: 2, tone: 'warning',
    clientHint: 'Action requise : merci de déposer les pièces demandées dans votre coffre-fort.',
  },
  PRET_POUR_EXECUTION: {
    label: 'Prêt pour exécution', step: 3, tone: 'info',
    clientHint: 'Dossier complet : un agent va se rendre à l\u2019administration.',
  },
  EN_COURS_ADMINISTRATION: {
    label: 'En cours à l\u2019administration', step: 4, tone: 'info',
    clientHint: 'Votre agent effectue les démarches auprès de l\u2019administration.',
  },
  DEPOSE_EN_ATTENTE_RETRAIT: {
    label: 'Déposé, en attente de retrait', step: 5, tone: 'info',
    clientHint: 'Le dossier est déposé. Nous attendons la mise à disposition du document.',
  },
  RESTITUTION_EN_COURS: {
    label: 'Restitution en cours', step: 6, tone: 'info',
    clientHint: 'Vos documents vous sont rapportés ou mis à disposition.',
  },
  CLOTUREE: {
    label: 'Clôturée', step: 7, tone: 'success',
    clientHint: 'Dossier terminé. Vos documents finaux restent disponibles dans le coffre-fort.',
  },
  ANNULEE: {
    label: 'Annulée', step: 0, tone: 'danger',
    clientHint: 'Cette démarche a été annulée. Contactez-nous si vous souhaitez l\u2019ouvrir à nouveau.',
  },
};
const STATUS_KEYS = Object.keys(STATUSES);
const TOTAL_STEPS = 7;

/** Groupes de filtres pour l'écran mobile « Mes dossiers ». */
const DOSSIER_FILTER_GROUPS = {
  EN_COURS: ['PRET_POUR_EXECUTION', 'EN_COURS_ADMINISTRATION', 'DEPOSE_EN_ATTENTE_RETRAIT', 'RESTITUTION_EN_COURS'],
  EN_ATTENTE: ['NOUVELLE_DEMANDE', 'EN_ATTENTE_VALIDATION', 'PIECES_MANQUANTES'],
  TERMINES: ['CLOTUREE', 'ANNULEE'],
};

/** Machine à états : transitions autorisées depuis chaque statut. */
const TRANSITIONS = {
  NOUVELLE_DEMANDE: ['EN_ATTENTE_VALIDATION', 'PIECES_MANQUANTES', 'ANNULEE'],
  EN_ATTENTE_VALIDATION: ['PIECES_MANQUANTES', 'PRET_POUR_EXECUTION', 'ANNULEE'],
  PIECES_MANQUANTES: ['EN_ATTENTE_VALIDATION', 'PRET_POUR_EXECUTION', 'ANNULEE'],
  PRET_POUR_EXECUTION: ['EN_COURS_ADMINISTRATION', 'PIECES_MANQUANTES', 'ANNULEE'],
  EN_COURS_ADMINISTRATION: ['DEPOSE_EN_ATTENTE_RETRAIT', 'RESTITUTION_EN_COURS', 'PIECES_MANQUANTES', 'ANNULEE'],
  DEPOSE_EN_ATTENTE_RETRAIT: ['RESTITUTION_EN_COURS', 'PIECES_MANQUANTES'],
  RESTITUTION_EN_COURS: ['CLOTUREE'],
  CLOTUREE: [],
  ANNULEE: [],
};

/** Statuts qui exigent un mandat de représentation validé. */
const REQUIRES_VALID_MANDATE = ['PRET_POUR_EXECUTION', 'EN_COURS_ADMINISTRATION', 'DEPOSE_EN_ATTENTE_RETRAIT'];

const CATEGORIES = {
  ETAT_CIVIL: { label: 'État civil', icon: 'civil' },
  DEPOT_RETRAIT: { label: 'Dépôt / Retrait de dossiers', icon: 'depot' },
  LEGALISATION: { label: 'Légalisation', icon: 'legal' },
  ACCOMPAGNEMENT: { label: 'Accompagnement personnalisé', icon: 'accomp' },
};

const DOCUMENT_CATEGORIES = {
  PIECE_IDENTITE: 'Pièce d\u2019identité',
  JUSTIFICATIF: 'Justificatif',
  MANDAT_SIGNE: 'Mandat signé',
  RECEPISSE: 'Récépissé',
  DOCUMENT_FINAL: 'Document final',
  AUTRE: 'Autre document',
};
/** Catégories qu'un client peut téléverser. */
const CLIENT_UPLOAD_CATEGORIES = ['PIECE_IDENTITE', 'JUSTIFICATIF', 'AUTRE'];
/** Catégories que l'équipe met à disposition du client. */
const TEAM_UPLOAD_CATEGORIES = ['RECEPISSE', 'DOCUMENT_FINAL', 'AUTRE'];

const MANDATE_STATUSES = {
  A_SIGNER: { label: 'À signer', tone: 'warning' },
  DEPOSE: { label: 'Déposé, en vérification', tone: 'info' },
  VALIDE: { label: 'Validé', tone: 'success' },
  REFUSE: { label: 'Refusé, à redéposer', tone: 'danger' },
};

const INVOICE_STATUSES = {
  BROUILLON: { label: 'Brouillon (non visible du client)', tone: 'neutral' },
  ENVOYE: { label: 'Devis / Proforma envoyé', tone: 'info' },
  ACCEPTE: { label: 'Devis / Proforma accepté', tone: 'success' },
  PAYE: { label: 'Payé — Facture envoyée', tone: 'success' },
  ANNULE: { label: 'Annulé', tone: 'danger' },
};

const ROLES = {
  client: 'Client',
  aidant: 'Aidant',
  agent: 'Agent de terrain',
  admin: 'Administrateur',
};
const STAFF_ROLES = ['agent', 'admin'];

const COLLECTION_SLOTS = {
  MATIN: 'Matin (8 h – 12 h)',
  MIDI: 'Mi-journée (12 h – 14 h)',
  APRES_MIDI: 'Après-midi (14 h – 18 h)',
  SOIR: 'Fin de journée (18 h – 20 h)',
};

const TARGET_ADMINISTRATIONS = [
  'Mairie / Centre d\u2019état civil',
  'Tribunal d\u2019instance',
  'Préfecture / Sous-préfecture',
  'Ministère des Affaires étrangères',
  'Commissariat / Police (passeport, CNI)',
  'Ambassade ou consulat',
  'Caisse de sécurité sociale',
  'Autre administration',
];

function statusLabel(key) { return STATUSES[key] ? STATUSES[key].label : key; }

/** Calcule l'avancement en pourcentage (0–100) pour un statut. */
function progressPercent(status) {
  const s = STATUSES[status];
  if (!s) return 0;
  return Math.round((s.step / TOTAL_STEPS) * 100);
}

function canTransition(from, to) {
  return from === to || (TRANSITIONS[from] || []).includes(to);
}

module.exports = {
  STATUSES, STATUS_KEYS, TOTAL_STEPS, DOSSIER_FILTER_GROUPS, TRANSITIONS, REQUIRES_VALID_MANDATE,
  CATEGORIES, DOCUMENT_CATEGORIES, CLIENT_UPLOAD_CATEGORIES, TEAM_UPLOAD_CATEGORIES,
  MANDATE_STATUSES, INVOICE_STATUSES, ROLES, STAFF_ROLES, COLLECTION_SLOTS, TARGET_ADMINISTRATIONS,
  statusLabel, progressPercent, canTransition,
};
