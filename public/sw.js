const CACHE_NAME = 'local-dialog-shell-v1';
const DB_NAME = 'local_dialog_share_v1';
const DB_VERSION = 1;
const STORE_NAME = 'shares';
const SHARE_TTL_MS = 30 * 60 * 1000;

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

function openShareDatabase() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
  });
}

async function saveIncomingShareRecord(record) {
  const db = await openShareDatabase();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const cutoff = Date.now() - SHARE_TTL_MS;

      const cursorReq = store.openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor) {
          const val = cursor.value;
          if (!val || typeof val.createdAt !== 'number' || val.createdAt < cutoff) {
            cursor.delete();
          }
          cursor.continue();
        }
      };

      store.put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB write failed'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB write aborted'));
    });
  } finally {
    db.close();
  }
}

async function handleShareTargetPost(request) {
  try {
    const formData = await request.formData();
    const rawTitle = formData.get('title');
    const rawText = formData.get('text');
    const rawUrl = formData.get('url');

    const title = typeof rawTitle === 'string' ? rawTitle.trim() : '';
    const text = typeof rawText === 'string' ? rawText.trim() : '';
    const url = typeof rawUrl === 'string' ? rawUrl.trim() : '';

    const files = [];
    for (const [, value] of formData.entries()) {
      if (value instanceof File && (value.size > 0 || Boolean(value.name))) {
        files.push(value);
      }
    }

    const id =
      self.crypto && typeof self.crypto.randomUUID === 'function'
        ? self.crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(16).slice(2)}`;

    await saveIncomingShareRecord({
      id,
      createdAt: Date.now(),
      title,
      text,
      url,
      files,
    });

    const clients = await self.clients.matchAll({
      type: 'window',
      includeUncontrolled: true,
    });
    for (const client of clients) {
      client.postMessage({ type: 'LOCAL_DIALOG_SHARE_READY', id });
    }

    return Response.redirect('/?share-target=1', 303);
  } catch {
    return Response.redirect('/?share-target=error', 303);
  }
}

async function networkFirstShell(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request);
    if (response && response.ok && response.type === 'basic') {
      void cache.put(request, response.clone());
    }
    return response;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;

    if (request.mode === 'navigate') {
      const rootFallback =
        (await cache.match('/')) || (await cache.match('/index.html'));
      if (rootFallback) return rootFallback;
    }
    return Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) {
    return;
  }

  if (url.pathname === '/share-target' && event.request.method === 'POST') {
    event.respondWith(handleShareTargetPost(event.request));
    return;
  }

  if (
    event.request.method !== 'GET' ||
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/@') ||
    url.pathname.startsWith('/src/') ||
    url.pathname.startsWith('/node_modules/') ||
    url.pathname.includes('hot-update')
  ) {
    return;
  }

  event.respondWith(networkFirstShell(event.request));
});
