const CACHE_NAME = "nuisap-map-v66";
const ASSETS_TO_CACHE = [
  "./",
  "./index.html",
  "./specialties.html",
  "./merchant.html",
  "./auth.html",
  "./profile.html",
  "./dashboard.html",
  "./about.html",
  "./offline.html",
  "./manifest.json",
  "./icons/icon.svg",
  "./icons/icon-180.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./lang/vi.json",
  "./lang/en.json",
  "./css/tokens-base.css",
  "./css/map-controls.css",
  "./css/sidebar-reviews.css",
  "./css/modals.css",
  "./css/map-responsive.css",
  "./css/itinerary.css",
  "./css/specialties.css",
  "./css/merchant.css",
  "./js/i18n.js",
  "./js/offline-cache.js",
  "./js/pwa.js",
  "./js/app/main.js",
  "./js/app/state.js",
  "./js/app/utils.js",
  "./js/app/map-core.js",
  "./js/app/routing.js",
  "./js/app/search-filter.js",
  "./js/app/location-sidebar.js",
  "./js/app/reviews-ui.js",
  "./js/app/price-report-ui.js",
  "./js/app/auth-bookmarks-ui.js",
  "./js/itinerary.js",
  "./js/specialties.js",
  "./js/merchant-portal.js",
  "./js/admin-specialties.js",
  "./js/admin-b2b.js",
  "./js/admin-qr.js",
  "./auth.js",
  "./profile.js",
  "./config.js",
  "./phase2_verifier.js",
  "./toast.css",
  "./toast.js",
  "./theme.css",
  "./motion.js",
  "./dashboard.css",
  "./dashboard.js",
  "./dashboardLocations.js",
  "./dashboardAnalytics.js",
  "./dashboardUsers.js",
  "./dashboardMap.js",
  "./dashboardReviews.js",
  "./chatbot/chatbot.css",
  "./chatbot/chatbot-knowledge.js",
  "./chatbot/chatbot.js",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      // Nạp từng tệp độc lập để nếu 1 tệp lỗi mạng tạm thời cũng không làm hỏng tiến trình cài PWA
      await Promise.allSettled(
        ASSETS_TO_CACHE.map((asset) => cache.add(asset)),
      );
    }),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) =>
      Promise.all(
        cacheNames.map((cache) => {
          if (cache !== CACHE_NAME) {
            return caches.delete(cache);
          }
        }),
      ),
    ),
  );
  self.clients.claim();
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = req.url;

  // Chỉ xử lý cache cho file nội bộ cùng origin (App Shell); KHÔNG chặn tile bản đồ (CartoDB, ArcGIS, OSM), font CDN hoặc API ngoài
  const isSameOrigin = url.startsWith(self.location.origin);
  if (
    req.method !== "GET" ||
    !isSameOrigin ||
    url.includes("supabase.co") ||
    url.includes("project-osrm.org") ||
    url.includes("api.mapbox.com") ||
    url.includes("placehold.co")
  ) {
    return;
  }

  // Điều hướng trang HTML (bao gồm mở từ icon PWA có query ?source=pwa):
  // Dùng Stale-While-Revalidate + lùi về offline.html nếu mất mạng và trang chưa từng mở
  if (req.mode === "navigate") {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const parsed = new URL(url);
        const pathKey =
          parsed.pathname === "/" || parsed.pathname.endsWith("/")
            ? "./index.html"
            : "." + parsed.pathname;

        const cachedPage =
          (await cache.match(req, { ignoreSearch: true })) ||
          (await cache.match(pathKey, { ignoreSearch: true }));

        const networkFetch = fetch(req)
          .then((freshResponse) => {
            if (
              freshResponse &&
              freshResponse.status === 200 &&
              freshResponse.type === "basic"
            ) {
              cache.put(req, freshResponse.clone());
            }
            return freshResponse;
          })
          .catch(() => null);

        if (cachedPage) {
          return cachedPage;
        }
        const netRes = await networkFetch;
        if (netRes) return netRes;

        return (
          (await cache.match("./offline.html")) ||
          (await cache.match("./index.html")) ||
          Response.error()
        );
      }),
    );
    return;
  }

  // Cho các file tĩnh (CSS / JS / Icon / JSON ngôn ngữ): Stale-While-Revalidate
  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cachedResponse = await cache.match(req, { ignoreSearch: true });
      const networkFetch = fetch(req)
        .then((freshResponse) => {
          if (
            freshResponse &&
            freshResponse.status === 200 &&
            freshResponse.type === "basic"
          ) {
            cache.put(req, freshResponse.clone());
          }
          return freshResponse;
        })
        .catch(() => null);

      return cachedResponse || (await networkFetch) || Response.error();
    }),
  );
});
