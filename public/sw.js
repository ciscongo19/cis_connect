/* CIS Connect — Service Worker
 * - Coque de l'application et ressources statiques mises en cache (démarrage rapide, mode installé).
 * - Aucune donnée privée (API, pages authentifiées, fichiers) n'est conservée en cache.
 * - Page « hors ligne » de secours, notifications push et ouverture ciblée au clic.
 */
// Changer la version purge les caches des anciens service workers à l'activation.
const VERSION = "v3";
const STATIC_CACHE = `cis-static-${VERSION}`;
const RUNTIME_CACHE = `cis-runtime-${VERSION}`;
const OFFLINE_URL = "/hors-ligne";

const PRECACHE = [
  OFFLINE_URL,
  "/manifest.webmanifest",
  "/icons/logo.svg",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/badge-96.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([STATIC_CACHE, RUNTIME_CACHE]);
      for (const key of await caches.keys()) if (!keep.has(key)) await caches.delete(key);
      if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
      await self.clients.claim();
    })(),
  );
});

function isPrivate(url) {
  return url.pathname.startsWith("/api/") || url.pathname.startsWith("/socket.io/");
}

async function networkFirstNavigation(event) {
  try {
    const preload = await event.preloadResponse;
    if (preload) return preload;
    return await fetch(event.request);
  } catch {
    const cache = await caches.open(STATIC_CACHE);
    return (await cache.match(OFFLINE_URL)) ?? Response.error();
  }
}

/**
 * Cache d'abord, uniquement pour les fichiers déclarés immuables (build de production, noms hachés).
 * En développement, Next sert ces mêmes URL en « no-cache » avec un contenu qui change :
 * les garder ferait réapparaître une ancienne interface après chaque modification.
 */
async function cacheFirst(request) {
  const cache = await caches.open(RUNTIME_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok && /immutable/.test(response.headers.get("Cache-Control") ?? "")) cache.put(request, response.clone());
  return response;
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(RUNTIME_CACHE);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then((response) => {
      if (response.ok) cache.put(request, response.clone());
      return response;
    })
    .catch(() => cached);
  return cached ?? network;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || isPrivate(url)) return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirstNavigation(event));
    return;
  }
  // Ressources versionnées par Next.js : immuables.
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(cacheFirst(request));
    return;
  }
  if (url.pathname.startsWith("/icons/") || url.pathname === "/manifest.webmanifest") {
    event.respondWith(staleWhileRevalidate(request));
  }
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") self.skipWaiting();
  // À la déconnexion : purge des caches d'exécution.
  if (event.data?.type === "LOGOUT") event.waitUntil(caches.delete(RUNTIME_CACHE));
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "CIS Connect", body: event.data?.text() ?? "" };
  }
  const title = data.title || "CIS Connect";
  const url = data.url || "/";
  event.waitUntil(
    (async () => {
      // Seul cas sans notification système : la page visée est déjà affichée et au premier plan.
      // Application en arrière-plan, écran verrouillé ou autre page : la notification s'affiche.
      const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const target = new URL(url, self.location.origin).pathname;
      const alreadyOnScreen = clients.some(
        (c) => c.visibilityState === "visible" && c.focused && new URL(c.url).pathname === target,
      );
      if (alreadyOnScreen) return;
      await self.registration.showNotification(title, {
        body: data.body || "",
        icon: "/icons/icon-192.png",
        badge: "/icons/badge-96.png",
        tag: data.tag,
        renotify: Boolean(data.tag),
        vibrate: [120, 60, 120],
        timestamp: Date.now(),
        data: { url },
      });
      if ("setAppBadge" in self.navigator) self.navigator.setAppBadge().catch(() => {});
    })(),
  );
});

/** Le navigateur a renouvelé l'abonnement push : on le réabonne et on prévient le serveur. */
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    (async () => {
      const options = event.oldSubscription?.options;
      if (!options?.applicationServerKey) return;
      const subscription = event.newSubscription ?? (await self.registration.pushManager.subscribe(options));
      await fetch("/api/me/push", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(subscription.toJSON()),
      });
    })().catch(() => {}),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/", self.location.origin).href;
  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of clients) {
        if (new URL(client.url).origin === self.location.origin) {
          await client.focus();
          if ("navigate" in client) return client.navigate(target);
          return;
        }
      }
      return self.clients.openWindow(target);
    })(),
  );
});
