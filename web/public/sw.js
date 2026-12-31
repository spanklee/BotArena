// App shell cache. API, proxy and non-GET requests always go to the network.
const CACHE = 'botarena-v2';
const ROOT = new URL('./', location.href);
const path = url => url.pathname.slice(ROOT.pathname.length);
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(async c => {
  const html = await (await fetch(ROOT, { cache: 'reload' })).text();
  const assets = [...html.matchAll(/(?:src|href)="(\.\/[^"]+)"/g)].map(m => new URL(m[1], ROOT).href);
  // Fonts are only named in the stylesheet.
  const fonts = await Promise.all(assets.filter(a => a.endsWith('.css')).map(async a => [...(await (await fetch(a)).text()).matchAll(/url\(["']?([^"')]+\.woff2)/g)].map(m => new URL(m[1], a).href)));
  await c.addAll([ROOT.href, ...new Set([...assets, ...fonts.flat()])]);
})); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('botarena-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || !url.href.startsWith(ROOT.href) || /^(proxy|health|api)(\/|$)/.test(path(url))) return;
  const put = r => { if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(e.request.mode === 'navigate' ? ROOT.href : e.request, copy))); } return r; };
  if (path(url).startsWith('assets/')) e.respondWith(caches.match(e.request).then(hit => hit ?? fetch(e.request).then(put)));
  else e.respondWith(fetch(e.request).then(put).catch(async () => (await caches.match(e.request.mode === 'navigate' ? ROOT.href : e.request)) ?? Response.error()));
});
