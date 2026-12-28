// Shows notifications while CodeVerity is closed, and a plain page while there is no connection.
// It keeps no code, no reviews and no answers of the server on the device.
const OFFLINE = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>No connection</title><style>:root{color-scheme:light dark;--p:#f3f3f0;--i:#17171a;--m:#54545c;--r:#b0240c;--s:#fff;--b:#17171a;--t:#fff}@media(prefers-color-scheme:dark){:root{--p:#131316;--i:#f3f2ee;--m:#b2b1b9;--r:#ff9680;--s:#29292e;--b:#ffd02e;--t:#17171a}}body{font:18px/1.5 system-ui,sans-serif;margin:0;min-height:100vh;box-sizing:border-box;display:flex;flex-wrap:wrap;align-items:center;align-content:center;justify-content:center;gap:24px 56px;padding:24px;background:var(--p);color:var(--i)}svg{width:min(420px,100%)}h1{font-size:40px;line-height:1.1;margin:0 0 8px}p{margin:0 0 20px;max-width:36ch;color:var(--m)}button{font:inherit;font-weight:700;min-height:44px;padding:0 18px;border:0;border-radius:4px;background:var(--b);color:var(--t);cursor:pointer}button:focus-visible{outline:3px solid var(--i);outline-offset:3px}</style><svg viewBox="0 0 420 240" fill="none" aria-hidden="true"><path d="m20 70 128-12 14 132-128 12z" fill="var(--s)" stroke="var(--i)" stroke-width="2"/><path d="m40 90 62-6m-58 24 88-8m-84 26 50-5m-47 23 76-7" stroke="var(--i)" stroke-width="7"/><path d="M160 130c28-26 44 6 62-6m42-4c20-12 40 12 62 22" stroke="var(--r)" stroke-width="4" stroke-linecap="round"/><path d="m236 92-6 16m20-12-2 16m16-4-8 12" stroke="var(--i)" stroke-width="4" stroke-linecap="round"/><path d="M338 90h36l22 100h-80z" fill="#ffd02e" stroke="#17171a" stroke-width="2.5"/><path d="M356 114v38m0 10v12" stroke="#17171a" stroke-width="9"/></svg><main><h1>The thread is cut</h1><p>CodeVerity needs the internet, and there is no connection right now. This page comes back by itself when you are online.</p><button onclick="location.reload()">Try again</button></main><script>addEventListener("online",()=>location.reload())</script>';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.mode !== 'navigate') return;
  e.respondWith(fetch(e.request).catch(() => new Response(OFFLINE, { status: 503, headers: { 'content-type': 'text/html; charset=utf-8' } })));
});

// Only a path on this site is ever opened.
const target = (link) => { const url = new URL(typeof link === 'string' ? link : '/', self.location.origin); return url.origin === self.location.origin ? url.href : self.location.origin; };
self.addEventListener('push', (e) => {
  let message = {};
  try { message = e.data.json(); } catch { /* shown without details */ }
  e.waitUntil(self.registration.showNotification(message.title || 'CodeVerity', { body: message.body || 'Something new', icon: '/icon-192.png', badge: '/icon-192.png', data: { url: target(message.link) } }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window' });
    const tab = open.find((c) => c.url === e.notification.data.url) || open[0];
    if (!tab) return self.clients.openWindow(e.notification.data.url);
    await tab.focus();
    return tab.url === e.notification.data.url ? undefined : tab.navigate(e.notification.data.url);
  })());
});
