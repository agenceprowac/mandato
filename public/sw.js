/**
 * Service Worker Mandato (PWA légère et sécurisée).
 * - Met en cache uniquement les ressources statiques publiques et le catalogue
 *   public des services, jamais les dossiers, documents ou données personnelles.
 * - Affiche /hors-ligne si la connexion est coupée sur une page non mise en cache.
 */
'use strict';

const CACHE_NAME = 'mandato-static-v12';
const STATIC_ASSETS = [
  '/css/app.css',
  '/js/prefs.js',
  '/js/app.js',
  '/images/logo-mark.png',
  '/images/logo-mandato.jpg',
  '/manifest.webmanifest',
  '/hors-ligne',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS)).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Ressources statiques : réseau en priorité puis cache (pour refléter les mises à jour immédiatement)
  if (STATIC_ASSETS.includes(url.pathname)) {
    event.respondWith(
      fetch(request).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(request, copy));
        }
        return res;
      }).catch(() => caches.match(request)),
    );
    return;
  }

  // Pages publiques non sensibles : réseau en priorité, sinon repli sur /hors-ligne
  if (request.mode === 'navigate') {
    const publicSafe = ['/', '/home', '/services', '/fonctionnement-securite', '/accessibilite', '/confidentialite'];
    event.respondWith(
      fetch(request).then((res) => {
        if (res.ok && publicSafe.includes(url.pathname)) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(request, copy));
        }
        return res;
      }).catch(async () => {
        if (publicSafe.includes(url.pathname)) {
          const cached = await caches.match(request);
          if (cached) return cached;
        }
        return caches.match('/hors-ligne');
      }),
    );
  }
});

// Nettoyage complet des fichiers mis en cache à la demande
self.addEventListener('message', (event) => {
  if (!event.data || event.data.type !== 'CLEAR_APP_DATA') return;
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k)))).then(() => {
      if (event.ports && event.ports[0]) event.ports[0].postMessage({ ok: true });
    }),
  );
});

// Ouverture du dossier ciblé lorsqu'on touche une notification mobile
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetPath = (event.notification.data && event.notification.data.url) || '/notifications';
  const targetUrl = new URL(targetPath, self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if (client.url.startsWith(self.location.origin) && 'focus' in client) {
          client.navigate(targetUrl).catch(() => {});
          return client.focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
      return undefined;
    }),
  );
});
