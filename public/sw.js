/* Service Worker
   - 같은 origin(앱 자원): network-first (개발 중 최신 코드 우선, 오프라인 fallback)
   - Hugging Face 모델 파일: cache-first (한 번 받으면 영구 캐시)
*/

const APP_CACHE = 'k-slm-app-v3';
const MODEL_CACHE = 'k-slm-models-v1';

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => k !== APP_CACHE && k !== MODEL_CACHE)
          .map((k) => caches.delete(k))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // 1) Hugging Face 모델 → cache-first (영구)
  if (
    url.hostname.endsWith('huggingface.co') ||
    url.hostname.endsWith('hf.co') ||
    url.hostname.includes('cdn-lfs')
  ) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(MODEL_CACHE);
        const hit = await cache.match(req);
        if (hit) return hit;
        try {
          const res = await fetch(req);
          if (res && (res.ok || res.type === 'opaque')) {
            cache.put(req, res.clone()).catch(() => {});
          }
          return res;
        } catch (e) {
          const fallback = await cache.match(req);
          if (fallback) return fallback;
          throw e;
        }
      })()
    );
    return;
  }

  // 2) 같은 origin 앱 자원 → network-first
  if (url.origin === self.location.origin) {
    // Vite dev 자원은 캐싱하지 않음 (HMR이 항상 최신 chunk를 받아야 함)
    const isViteDev =
      url.pathname.startsWith('/@vite') ||
      url.pathname.startsWith('/@react-refresh') ||
      url.pathname.startsWith('/@id/') ||
      url.pathname.startsWith('/@fs/') ||
      url.pathname.startsWith('/src/') ||
      url.pathname.startsWith('/node_modules/') ||
      url.pathname.includes('/.vite/') ||
      url.search.includes('import') ||
      url.search.includes('?t=') ||
      url.search.includes('?v=');

    event.respondWith(
      (async () => {
        if (isViteDev) {
          // dev 자원은 항상 네트워크에서, 캐시 저장도 안 함
          return fetch(req);
        }
        const cache = await caches.open(APP_CACHE);
        try {
          const res = await fetch(req);
          if (res && res.ok) cache.put(req, res.clone()).catch(() => {});
          return res;
        } catch (e) {
          const cached = await cache.match(req);
          if (cached) return cached;
          throw e;
        }
      })()
    );
  }
});
