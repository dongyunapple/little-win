// 새 파일을 먼저 열고, 인터넷이 느리거나 끊기면 저장해 둔 파일로 바로 열어요. 글꼴과 표지는 한 번 받은 것을 계속 써요.
// v3.0.3
const CACHE = "little-wins-v1", WAIT = 2500, CORE = ["./", "art/out/black-cover.webp", "art/out/black-open-plain.webp", "art/out/black-open.webp", "art/out/black.json", "css/app.css", "css/fonts.css", "icon-192.png", "index.html", "js/add.js", "js/app.js", "js/book.js", "js/cal.js", "js/find.js", "js/hello.js", "js/ink.js", "js/install.js", "js/look.js", "js/pages.js", "js/storage.js", "js/strokes.js", "js/sync.js", "js/text.js", "js/turn.js", "js/util.js", "js/zoom.js", "manifest.webmanifest"];
self.addEventListener("install", (e) => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE.map((u) => new Request(u, { cache: "reload" }))))); });
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url), mine = url.origin === location.origin;
  const still = (mine && url.pathname.includes("/art/")) || url.hostname === "cdn.jsdelivr.net" || (url.hostname === "www.gstatic.com" && url.pathname.startsWith("/firebasejs/"));
  if (e.request.method === "HEAD" && mine) { e.respondWith(caches.match(url.href).then((r) => (r ? new Response(null, { status: 200 }) : fetch(e.request)))); return; }
  if (e.request.method !== "GET" || !(mine || still)) return;
  const saved = () => caches.match(e.request, { ignoreSearch: e.request.mode === "navigate" });
  const net = () => fetch(still ? e.request : e.request.mode === "navigate" ? new Request(url.href.split("#")[0], { cache: "no-cache", credentials: "same-origin" }) : new Request(e.request, { cache: "no-cache" })).then((res) => {
    if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy))); }
    return res;
  });
  if (still) { e.respondWith(saved().then((r) => r || net())); return; }
  const fresh = net(); e.waitUntil(fresh.catch(() => {}));
  e.respondWith(new Promise((done) => {
    const t = setTimeout(() => saved().then((r) => r && done(r)), WAIT);
    fresh.then((r) => { clearTimeout(t); done(r); }, () => { clearTimeout(t); saved().then((r) => done(r || Response.error())); });
  }));
});
