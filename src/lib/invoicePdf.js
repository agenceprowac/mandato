/**
 * Génération PDF d'un devis / facture proforma ou d'une facture acquittée.
 */
'use strict';

const { createPdf } = require('./pdf');
const format = require('./format');
const config = require('../config');
const { DEFAULT_SETTINGS } = require('../services/settings');

/** Construit un PDF Proforma ou Facture pour un dossier donné. */
function buildInvoicePdf({ request, invoice, settings }) {
  const site = settings || DEFAULT_SETTINGS;
  const isPaid = invoice.status === 'PAYE';
  const docTitle = isPaid ? `FACTURE ACQUITTÉE N° ${invoice.number}` : `DEVIS / FACTURE PROFORMA N° ${invoice.number}`;
  const issuedDate = format.date(invoice.updated_at || invoice.created_at || new Date().toISOString());

  const blocks = [
    { text: docTitle, size: 16, bold: true, gap: 4 },
    { text: `${config.appName} — Conciergerie administrative accessible`, size: 11, bold: true, gap: 2 },
    { text: `Tél. : ${site.contact_phone} · E-mail : ${site.contact_email}`, size: 9, gap: 14 },

    { text: 'Informations du dossier', size: 12, bold: true },
    { text: `Référence dossier : ${request.reference}` },
    { text: `Date d\u2019émission : ${issuedDate}` },
    { text: `Service : ${request.service_name}` },
    { text: `Bénéficiaire : ${request.beneficiary_name}` },
    { text: `Demandeur : ${request.contact_name}`, gap: 12 },

    { text: '1. Honoraires Mandato', size: 12, bold: true },
    { text: `Prestation de démarche : ${format.fcfa(invoice.fee_amount)}` },
    ...(invoice.express_fee_amount ? [{ text: `Supplément urgence Express : ${format.fcfa(invoice.express_fee_amount)}` }] : []),
    ...(invoice.travel_fee_amount ? [{ text: `Frais de déplacement / collecte : ${format.fcfa(invoice.travel_fee_amount)}` }] : []),
    { text: '', gap: 8 },

    { text: '2. Frais administratifs officiels (débours)', size: 12, bold: true },
    ...(invoice.disbursementLines && invoice.disbursementLines.length
      ? invoice.disbursementLines.map((l) => ({ text: `${l.label} : ${format.fcfa(l.amount)}` }))
      : [{ text: `Aucun débours : ${format.fcfa(0)}` }]),
    { text: '', gap: 10 },

    { text: `TOTAL ${isPaid ? 'PAYÉ' : 'À RÉGLER'} : ${format.fcfa(invoice.total_amount)}`, size: 14, bold: true, gap: 10 },

    ...(isPaid
      ? [
          { text: `Statut : FACTURE ACQUITTÉE — Paiement enregistré le ${format.date(invoice.paid_at || invoice.updated_at)}.`, bold: true, gap: 8 },
          { text: 'Nous vous remercions pour votre confiance.', gap: 12 },
        ]
      : [
          { text: `Statut : ${invoice.status === 'ACCEPTE' ? 'Devis / Proforma accepté par le client' : 'Devis / Proforma en attente d\u2019acceptation'}.`, gap: 6 },
          { text: 'Le règlement s\u2019effectue selon les modalités convenues lors de l\u2019exécution ou à la restitution des documents.', size: 9, gap: 12 },
        ]),

    ...(invoice.notes ? [{ text: `Précisions : ${invoice.notes}`, size: 9, gap: 8 }] : []),
  ];

  return createPdf(blocks, { title: `${isPaid ? 'Facture' : 'Proforma'} ${invoice.number}` });
}

module.exports = { buildInvoicePdf };
