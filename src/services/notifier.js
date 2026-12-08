/**
 * Notifications client et équipe (web & mobile PWA).
 * Enregistre chaque alerte dans la table `notifications` pour le centre de notifications
 * temps-réel/mobile et les canaux e-mail / WhatsApp / appel.
 */
'use strict';

const { all, one, run, now } = require('../db/database');

async function send({ request, userId = null, channel, recipient, subject, body }) {
  await run('INSERT INTO notifications (request_id, user_id, channel, recipient, subject, body) VALUES (?, ?, ?, ?, ?, ?)',
    request ? request.id : null, userId, channel, recipient, subject, body);
  if (process.env.NODE_ENV !== 'test') {
    console.log(`[notification:${channel}] -> ${recipient} | ${subject}`);
  }
}

/**
 * Notifie le client d'un dossier sur tous ses canaux préférés :
 * e-mail systématique, WhatsApp si accepté, tâche d'appel si l'utilisateur préfère l'oral.
 */
async function notifyClient(request, subject, body) {
  const fullSubject = `${request.reference} : ${subject}`;
  await send({ request, userId: request.user_id, channel: 'EMAIL', recipient: request.contact_email, subject: fullSubject, body });
  if (request.contact_whatsapp) {
    await send({ request, userId: request.user_id, channel: 'WHATSAPP', recipient: request.contact_phone, subject: fullSubject, body });
  }
  if (request.prefers_phone_call) {
    await send({ request, userId: request.user_id, channel: 'APPEL', recipient: request.contact_phone, subject: `À appeler — ${fullSubject}`, body });
  }
}

/** Notifie l'agent affecté au dossier, ou tous les administrateurs actifs si non affecté. */
async function notifyStaff(request, subject, body, { targetUserId = null } = {}) {
  const fullSubject = `${request.reference} : ${subject}`;
  let recipients = [];
  if (targetUserId) {
    const u = await one('SELECT id, email FROM users WHERE id = ? AND is_active = 1', targetUserId);
    if (u) recipients = [u];
  } else if (request.assigned_agent_id) {
    const agent = await one('SELECT id, email FROM users WHERE id = ? AND is_active = 1', request.assigned_agent_id);
    if (agent) recipients = [agent];
  }
  if (!recipients.length) {
    recipients = await all("SELECT id, email FROM users WHERE role = 'admin' AND is_active = 1");
  }
  for (const u of recipients) {
    await send({ request, userId: u.id, channel: 'EMAIL', recipient: u.email, subject: fullSubject, body });
  }
}

/**
 * Retourne les notifications d'un utilisateur (dédoublonnées par événement/sujet
 * lorsqu'un même message part sur plusieurs canaux), triées de la plus récente à la plus ancienne.
 */
async function listForUser(user, { limit = 40, unreadOnly = false } = {}) {
  const rows = await all(
    `SELECT n.*, r.reference AS request_reference
       FROM notifications n
       LEFT JOIN requests r ON r.id = n.request_id
      WHERE n.user_id = ?
      ORDER BY n.id DESC
      LIMIT ?`,
    user.id, limit * 3,
  );
  const grouped = [];
  const byKey = new Map();
  for (const r of rows) {
    const key = `${r.request_id || 0}:${r.subject.replace(/^À appeler — /, '')}`;
    const existing = byKey.get(key);
    if (existing) {
      if (!existing.channels.includes(r.channel)) existing.channels.push(r.channel);
      if (r.channel === 'EMAIL' && !r.read_at) existing.unread = true;
      continue;
    }
    const url = r.request_reference
      ? (user.isStaff ? `/admin/dossiers/${r.request_reference}` : `/dossiers/${r.request_reference}`)
      : '/notifications';
    const item = {
      id: r.id,
      request_id: r.request_id,
      request_reference: r.request_reference,
      subject: r.subject.replace(/^À appeler — /, ''),
      body: r.body,
      created_at: r.created_at,
      read_at: r.read_at,
      unread: !r.read_at,
      channels: [r.channel],
      url,
    };
    byKey.set(key, item);
    grouped.push(item);
  }
  const filtered = unreadOnly ? grouped.filter((n) => n.unread) : grouped;
  return filtered.slice(0, limit);
}

async function countUnreadForUser(user) {
  const items = await listForUser(user, { limit: 50, unreadOnly: true });
  return items.length;
}

async function markAsRead(notifId, userId) {
  const row = await one('SELECT id, request_id, subject FROM notifications WHERE id = ? AND user_id = ?', notifId, userId);
  if (!row) return false;
  const ts = now();
  const baseSubject = row.subject.replace(/^À appeler — /, '');
  await run(
    'UPDATE notifications SET read_at = ? WHERE user_id = ? AND (id = ? OR (COALESCE(request_id, 0) = ? AND subject IN (?, ?)))',
    ts, userId, notifId, row.request_id || 0, baseSubject, `À appeler — ${baseSubject}`,
  );
  return true;
}

async function markAllRead(userId) {
  await run('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL', now(), userId);
}

module.exports = {
  send,
  notifyClient,
  notifyStaff,
  listForUser,
  countUnreadForUser,
  markAsRead,
  markAllRead,
};
