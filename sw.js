/*
  عامل الخدمة: يحفظ ملفات التطبيق ليفتح بسرعة وبدون إنترنت.
  - ملفات التطبيق: من الذاكرة أولا (cache-first) مع تحديث في الخلفية.
  - مكتبة Firebase من gstatic: من الشبكة أولا ثم الذاكرة.
  - اتصالات Firestore وتسجيل الدخول: لا نتدخل فيها أبدا (شبكة فقط).
  عند تعديل الملفات غيّر رقم VERSION ليحصل الجميع على النسخة الجديدة.
*/
const VERSION = 'camp-v5';
const SHELL = [
  './',
  './index.html',
  './css/style.css',
  './firebase-config.js',
  './js/util.js',
  './js/ops.js',
  './js/data-local.js',
  './js/data-firebase.js',
  './js/ui.js',
  './js/calendar.js',
  './js/app.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const NETWORK_ONLY = /(firestore|identitytoolkit|securetoken|firebaseinstallations|googleapis\.com\/(?!css))/;

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Firestore و Auth: شبكة فقط
  if (NETWORK_ONLY.test(url.hostname + url.pathname) && !url.hostname.startsWith('fonts.')) return;

  // مكتبة Firebase: الشبكة أولا
  if (url.hostname === 'www.gstatic.com') {
    e.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(req, copy));
          return res;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  // الخطوط وملفات التطبيق: الذاكرة أولا
  if (url.origin === location.origin || url.hostname.startsWith('fonts.')) {
    e.respondWith(
      caches.match(req, { ignoreSearch: url.origin === location.origin }).then((hit) => {
        const net = fetch(req)
          .then((res) => {
            if (res && (res.ok || res.type === 'opaque')) {
              const copy = res.clone();
              caches.open(VERSION).then((c) => c.put(req, copy));
            }
            return res;
          })
          .catch(() => (req.mode === 'navigate' ? caches.match('./index.html') : undefined));
        return hit || net;
      })
    );
  }
});
