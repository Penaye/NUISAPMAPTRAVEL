const CACHE_NAME = "nuisap-map-v52";
const ASSETS_TO_CACHE = [
  "./",
  "./index.html",
  "./specialties.html",
  "./merchant.html",
  "./auth.html",
  "./profile.html",
  "./dashboard.html",
  "./about.html",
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
  "./manifest.json",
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
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS_TO_CACHE)),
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

  // Cho các file tĩnh (App Shell): Stale-While-Revalidate giúp mở tức thì khi mất mạng nhưng vẫn tự làm mới nền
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
