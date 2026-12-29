// L'appli s'ouvre depuis le cache (marche sans réseau). À chaque ouverture, on compare avec la version en ligne :
// si elle a changé, tous les fichiers sont remplacés d'un coup et l'appli se recharge.
// Les séances sont dans localStorage : rien ici n'y touche.
const CACHE = 'carnet-muscu-v1';
importScripts('notifs.js');
const FILES = ['./', 'style.css', 'app.js', 'icones.js', 'notifs.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
const download = () => Promise.all(FILES.map(f => fetch(f, { cache: 'no-cache' }).then(r => {
  if (!r.ok) throw Error(f);
  return r;
})));

let running;
const update = () => running ??= (async () => {
  try {
    const cache = await caches.open(CACHE), fresh = await download();
    const changed = await Promise.all(FILES.map(async (f, i) => {
      const old = await cache.match(f);
      return !old || await old.text() !== await fresh[i].clone().text();
    }));
    if (!changed.includes(true)) return;
    await Promise.all(FILES.map((f, i) => cache.put(f, fresh[i])));
    for (const c of await self.clients.matchAll()) c.postMessage('maj');
  } catch { /* pas de réseau : on garde la version actuelle */ } finally { running = null; }
})();

self.addEventListener('install', e => e.waitUntil((async () => {
  const fresh = await download(), cache = await caches.open(CACHE);
  await Promise.all(FILES.map((f, i) => cache.put(f, fresh[i])));
  await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('message', e => { if (e.data === 'verifier') e.waitUntil(update()); });
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  const page = e.request.mode === 'navigate';
  e.respondWith(caches.open(CACHE).then(c => c.match(page ? './' : e.request, { ignoreSearch: true })).then(hit => hit || fetch(e.request)));
  if (page) e.waitUntil(update());
});

// Notifications : le signal est vide, le texte est écrit ici avec le petit résumé que l'appli laisse dans le cache « carnet-infos ».
// Un signal à la fois, pour que deux signaux qui arrivent ensemble n'affichent pas deux fois le même rappel.
let queue = Promise.resolve();
async function notify() {
  let n = { id: 'jour', title: 'Carnet Muscu', body: 'Ta séance t\'attend.', url: './' };
  try {
    const box = await caches.open('carnet-infos'), read = async k => { const r = await box.match(k); return r ? r.json() : null; };
    const sent = await read('envoyes') || {};
    n = nextNotif(await read('infos'), sent);
    await box.put('envoyes', new Response(JSON.stringify({ ...sent, [n.id]: n.today })));
  } catch { /* résumé absent : message simple */ }
  await self.registration.showNotification(n.title, { body: n.body, icon: 'icon-192.png', tag: n.id, data: n.url });
}
self.addEventListener('push', e => e.waitUntil(queue = queue.then(notify, notify)));
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil((async () => {
    const url = e.notification.data || './', [open] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (!open) return self.clients.openWindow(url);
    await open.focus();
    if (url.includes('#resume')) open.postMessage('resume');
  })());
});
