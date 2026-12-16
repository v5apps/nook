// Nook 서비스 워커: 앱 화면을 저장해 두어 빨리 열리게 해요.
// 새 버전을 올릴 때는 VERSION 숫자를 올려 주세요.
const VERSION = "nook-v15";
const SHELL = [
  "./",
  "index.html",
  "css/app.css",
  "js/app.js",
  "js/config.js",
  "manifest.webmanifest",
  "icons/icon.svg",
  "icons/icon-192.png",
  "icons/apple-touch-icon.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// 같은 사이트의 파일만: 먼저 인터넷에서 새로 받고, 안 되면 저장해 둔 걸 써요.
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req).then((r) => r || caches.match("index.html")))
  );
});

// ---------- 푸시 알림 ----------
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: "Nook", body: e.data ? e.data.text() : "" }; }
  const hash = d.hash || (d.roomId ? "#/room/" + encodeURIComponent(d.roomId) : "#/chats");
  e.waitUntil((async () => {
    if (typeof d.badge === "number" && self.navigator.setAppBadge) {
      try { d.badge > 0 ? await self.navigator.setAppBadge(d.badge) : await self.navigator.clearAppBadge(); } catch {}
    }
    await self.registration.showNotification(d.title || "Nook", {
      body: d.body || "새 메시지가 왔어요",
      icon: "icons/icon-192.png",
      badge: "icons/badge-72.png",
      tag: d.tag || d.roomId || "nook",
      renotify: true,
      data: { hash },
    });
  })());
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const hash = (e.notification.data && e.notification.data.hash) || "#/chats";
  const target = new URL("./" + hash, self.registration.scope).href;
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of all) {
      if (c.url.startsWith(self.registration.scope)) {
        await c.focus();
        c.postMessage({ t: "open", hash });
        return;
      }
    }
    await self.clients.openWindow(target);
  })());
});
