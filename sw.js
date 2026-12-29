/* cache-first app shell so the app opens offline + التذكير اليومي */
var CACHE = 'resala-elyom-v1';
var FILES = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== location.origin) return; // wa.me وأي حاجة بره مش بتتكاش

  e.respondWith(
    caches.match(req).then(function (hit) {
      if (hit) return hit;
      return fetch(req).then(function (res) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); }).catch(function () {});
        return res;
      }).catch(function () {
        return caches.match('./index.html');
      });
    })
  );
});

/* ---------------- التذكير اليومي ---------------- */

function idbGet(key) {
  return new Promise(function (resolve, reject) {
    var req = indexedDB.open('resala_elyom', 1);
    req.onupgradeneeded = function () {
      if (!req.result.objectStoreNames.contains('meta')) req.result.createObjectStore('meta');
    };
    req.onsuccess = function () {
      var db = req.result;
      try {
        var tx = db.transaction('meta', 'readonly');
        var g = tx.objectStore('meta').get(key);
        g.onsuccess = function () { resolve(g.result); db.close(); };
        g.onerror = function () { reject(g.error); db.close(); };
      } catch (err) { db.close(); reject(err); }
    };
    req.onerror = function () { reject(req.error); };
  });
}

function idbSet(key, value) {
  return new Promise(function (resolve) {
    var req = indexedDB.open('resala_elyom', 1);
    req.onupgradeneeded = function () {
      if (!req.result.objectStoreNames.contains('meta')) req.result.createObjectStore('meta');
    };
    req.onsuccess = function () {
      var db = req.result;
      try {
        var tx = db.transaction('meta', 'readwrite');
        tx.objectStore('meta').put(value, key);
        tx.oncomplete = function () { db.close(); resolve(true); };
        tx.onerror = function () { db.close(); resolve(false); };
      } catch (err) { db.close(); resolve(false); }
    };
    req.onerror = function () { resolve(false); };
  });
}

function dayKey(d) {
  d = d || new Date();
  var m = d.getMonth() + 1, day = d.getDate();
  return d.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (day < 10 ? '0' : '') + day;
}

function minutesOf(hhmm) {
  var p = String(hhmm || '10:00').split(':');
  return (parseInt(p[0], 10) || 0) * 60 + (parseInt(p[1], 10) || 0);
}

function checkAndNotify() {
  return idbGet('state').then(function (s) {
    if (!s) return false;
    var today = dayKey();
    var now = new Date();
    if (s.reminderOn === false) return false;
    if (!s.pending) return false;
    if (s.lastSentDay === today) return false;
    if (s.lastNotifiedDay === today) return false;
    if (now.getHours() * 60 + now.getMinutes() < minutesOf(s.reminderTime)) return false;

    return self.registration.showNotification('رسالة اليوم مستنياك', {
      body: 'رقم النهاردة لسه ما اتبعتش. اضغط تفتح التطبيق وتبعتها.',
      icon: './icon-192.png',
      badge: './icon-192.png',
      tag: 'resala-daily',
      renotify: true,
      dir: 'rtl',
      lang: 'ar',
      vibrate: [90, 50, 90],
      data: { url: './index.html' }
    }).then(function () {
      s.lastNotifiedDay = today;
      return idbSet('state', s);
    }).catch(function () { return false; });
  }).catch(function () { return false; });
}

self.addEventListener('periodicsync', function (e) {
  if (e.tag === 'resala-daily') e.waitUntil(checkAndNotify());
});

self.addEventListener('sync', function (e) {
  if (e.tag === 'resala-daily') e.waitUntil(checkAndNotify());
});

self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var target = (e.notification.data && e.notification.data.url) || './index.html';
  e.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
      for (var i = 0; i < list.length; i++) {
        if ('focus' in list[i]) return list[i].focus();
      }
      if (clients.openWindow) return clients.openWindow(target);
    })
  );
});
