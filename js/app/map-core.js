// ============================================================
// NUISAP MAP – MAPLIBRE CORE, LAYERS, MOBILE TAP & DATA FETCH
// File: js/app/map-core.js
// ============================================================
import {
  AppState,
  DEFAULT_CENTER,
  TOURISM_ZONES,
  regionCoords,
  lngs,
  lats,
} from "./state.js";
import { removeLoadingScreen } from "./utils.js";
import { initGeolocation } from "./routing.js";
import { openLocationSidebar, closeSidebar } from "./location-sidebar.js";
import { checkGlobalAuth } from "./auth-bookmarks-ui.js";
import { flyToTourismZone } from "./search-filter.js";

const ONLINE_MAP_STYLE =
  "https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json";

// Style dự phòng đường phố OpenStreetMap nếu máy chủ vector CartoDB bị chậm hoặc lỗi
const OSM_RASTER_FALLBACK_STYLE = {
  version: 8,
  sources: {
    "osm-tiles": {
      type: "raster",
      tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
      tileSize: 256,
      attribution: "© OpenStreetMap contributors",
    },
  },
  layers: [
    {
      id: "osm-tiles-layer",
      type: "raster",
      source: "osm-tiles",
      minzoom: 0,
      maxzoom: 19,
    },
  ],
};

// Style nền tối giản CHỈ dùng khi thiết bị mất mạng hoàn toàn (navigator.onLine === false)
const OFFLINE_FALLBACK_STYLE = {
  version: 8,
  sources: {},
  layers: [
    {
      id: "offline-bg",
      type: "background",
      paint: { "background-color": "#eef2f6" },
    },
  ],
};

let usingOfflineMapStyle = false;
let usingOsmFallback = false;
let initialDataBootstrapped = false;

export function initMap() {
  try {
    usingOfflineMapStyle = navigator.onLine === false;
    const mapInstance = new maplibregl.Map({
      container: "map",
      style: usingOfflineMapStyle ? OFFLINE_FALLBACK_STYLE : ONLINE_MAP_STYLE,
      center: DEFAULT_CENTER,
      zoom: 13,
      minZoom: 5,
      maxZoom: 18.5,
      dragPan: true,
      clickTolerance: 14, // Cho phép tay chạm rung nhẹ trên điện thoại mà không bị nuốt click
    });

    AppState.setMap(mapInstance);

    mapInstance.addControl(new maplibregl.NavigationControl(), "bottom-right");
    initGeolocation();

    const bootstrapOnce = async () => {
      if (initialDataBootstrapped) return;
      initialDataBootstrapped = true;
      await fetchAndRenderData();
      addMapLayers();
      handleInitialLocationDeepLink();
      if (navigator.onLine !== false) {
        await checkGlobalAuth();
      }
      window.OfflineCache?.syncOnlineOnlyButtons?.(!navigator.onLine);
      removeLoadingScreen();
    };

    mapInstance.on("load", bootstrapOnce);
    // Render các điểm địa điểm ngay khi style nền vừa sẵn sàng mà không phải đợi tải xong 100% tile phụ
    mapInstance.once("style.load", bootstrapOnce);

    // Chỉ chuyển sang nền xám offline nếu thực sự mất mạng; nếu có mạng mà CartoDB quá 10s chưa phản hồi thì chuyển sang nền OSM thật
    const styleFallbackTimer = setTimeout(() => {
      if (!initialDataBootstrapped) {
        if (navigator.onLine === false && !usingOfflineMapStyle) {
          usingOfflineMapStyle = true;
          mapInstance.setStyle(OFFLINE_FALLBACK_STYLE);
          mapInstance.once("styledata", bootstrapOnce);
        } else if (navigator.onLine !== false && !usingOsmFallback) {
          usingOsmFallback = true;
          usingOfflineMapStyle = true; // Tắt layer symbol cần glyphs vector khi dùng nền raster OSM
          mapInstance.setStyle(OSM_RASTER_FALLBACK_STYLE);
          mapInstance.once("styledata", bootstrapOnce);
        }
      }
    }, 10000);

    mapInstance.on("load", () => clearTimeout(styleFallbackTimer));
    mapInstance.on("style.load", () => clearTimeout(styleFallbackTimer));

    mapInstance.on("error", (e) => {
      // Không ghi đè bản đồ thành nền xám khi chỉ lỗi 1 tile lẻ hoặc khi vẫn đang có mạng!
      const isStyleLoadFailure =
        e &&
        e.error &&
        String(e.error.message || "").toLowerCase().includes("style");
      if (!initialDataBootstrapped && navigator.onLine === false && !usingOfflineMapStyle) {
        usingOfflineMapStyle = true;
        mapInstance.setStyle(OFFLINE_FALLBACK_STYLE);
        mapInstance.once("styledata", bootstrapOnce);
      } else if (!initialDataBootstrapped && isStyleLoadFailure && !usingOsmFallback) {
        usingOsmFallback = true;
        usingOfflineMapStyle = true;
        mapInstance.setStyle(OSM_RASTER_FALLBACK_STYLE);
        mapInstance.once("styledata", bootstrapOnce);
      }
    });

    // Tự động làm mới dữ liệu và khôi phục nền bản đồ khi có mạng trở lại
    window.OfflineCache?.onReconnect?.(async () => {
      await fetchAndRenderData();
      if (usingOfflineMapStyle && AppState.currentMapStyle === "streets") {
        usingOfflineMapStyle = false;
        mapInstance.setStyle(ONLINE_MAP_STYLE);
        mapInstance.once("styledata", () => addMapLayers());
      } else {
        updateMapSourceData();
      }
      await checkGlobalAuth();
    });
  } catch (err) {
    console.error("Lỗi khởi tạo MapLibre:", err);
    removeLoadingScreen();
  }
}

export function addMapLayers() {
  const map = AppState.map;
  if (!map) return;

  const boundaryGeoJSON = {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        geometry: { type: "Polygon", coordinates: [regionCoords] },
      },
    ],
  };

  if (!map.getSource("boundary-src")) {
    map.addSource("boundary-src", { type: "geojson", data: boundaryGeoJSON });
    // Viền sáng phía dưới giúp đường ranh giới đỏ nổi bật rõ trên cả bản đồ đường phố lẫn vệ tinh
    map.addLayer({
      id: "boundary-line-casing",
      type: "line",
      source: "boundary-src",
      layout: {
        "line-join": "round",
        "line-cap": "round",
      },
      paint: {
        "line-color": "#ffffff",
        "line-width": 6.5,
        "line-opacity": 0.85,
      },
    });
    map.addLayer({
      id: "boundary-line",
      type: "line",
      source: "boundary-src",
      layout: {
        "line-join": "round",
        "line-cap": "round",
      },
      paint: {
        "line-color": "#dc2626",
        "line-width": 3.5,
        "line-opacity": 0.98,
      },
    });
    map.addSource("route-src", {
      type: "geojson",
      data: {
        type: "Feature",
        properties: {},
        geometry: { type: "LineString", coordinates: [] },
      },
    });
    map.addLayer({
      id: "route-line",
      type: "line",
      source: "route-src",
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": "#0052cc", "line-width": 6, "line-opacity": 0.85 },
    });
    map.addSource("Nuisaptravel-src", {
      type: "geojson",
      data: {
        type: "FeatureCollection",
        features: AppState.currentFilteredLocations,
      },
    });
  }

  if (!map.getLayer("unclustered-point")) {
    // Vòng ngoài "hào quang" cho điểm Sponsored
    map.addLayer({
      id: "sponsored-glow",
      type: "circle",
      source: "Nuisaptravel-src",
      filter: ["==", ["get", "isSponsored"], true],
      paint: {
        "circle-color": "rgba(251, 191, 36, 0.25)",
        "circle-radius": [
          "case",
          ["boolean", ["feature-state", "hover"], false],
          22,
          16,
        ],
        "circle-stroke-width": 0,
      },
    });

    // Layer chính: circle markers
    map.addLayer({
      id: "unclustered-point",
      type: "circle",
      source: "Nuisaptravel-src",
      paint: {
        "circle-color": [
          "case",
          ["==", ["get", "isSponsored"], true],
          "#f59e0b",
          [
            "match",
            ["get", "category"],
            "Du lịch",
            "#10b981",
            "Quán ăn",
            "#f59e0b",
            "Khách sạn",
            "#8b5cf6",
            "#3b82f6",
          ],
        ],
        "circle-radius": [
          "case",
          ["boolean", ["feature-state", "hover"], false],
          ["case", ["==", ["get", "isSponsored"], true], 15, 12],
          ["case", ["==", ["get", "isSponsored"], true], 11, 8],
        ],
        "circle-stroke-width": [
          "case",
          ["==", ["get", "isSponsored"], true],
          3,
          2,
        ],
        "circle-stroke-color": [
          "case",
          ["==", ["get", "isSponsored"], true],
          "#fbbf24",
          "#ffffff",
        ],
      },
    });

    // Layer nhãn tên & badge (chỉ thêm khi style có hỗ trợ glyphs font)
    if (!usingOfflineMapStyle) {
      map.addLayer({
        id: "unclustered-icon",
        type: "symbol",
        source: "Nuisaptravel-src",
        layout: {
          "text-field": ["coalesce", ["get", "display_name"], ["get", "name"]],
          "text-offset": [0, 1],
          "text-anchor": "top",
          "text-size": ["case", ["==", ["get", "isSponsored"], true], 14, 13],
          "symbol-sort-key": ["get", "sponsoredPriority"],
          "symbol-z-order": "source",
        },
        paint: {
          "text-color": [
            "case",
            ["==", ["get", "isSponsored"], true],
            "#92400e",
            "#1e293b",
          ],
          "text-halo-color": "#ffffff",
          "text-halo-width": 2,
        },
      });

      map.addLayer({
        id: "sponsored-badge",
        type: "symbol",
        source: "Nuisaptravel-src",
        filter: ["==", ["get", "isSponsored"], true],
        layout: {
          "text-field": "⭐",
          "text-offset": [0.9, -0.9],
          "text-anchor": "center",
          "text-size": 14,
          "symbol-sort-key": ["get", "sponsoredPriority"],
        },
      });
    }
  }

  let hoveredId = null;
  if (!window._nuisapMapEventsBound) {
    window._nuisapMapEventsBound = true;
    const interactiveLayers = [
      "unclustered-point",
      "unclustered-icon",
      "sponsored-badge",
      "sponsored-glow",
    ];
    let lastClickHandledAt = 0;

    const pickAndOpenFeature = (point) => {
      const existingLayers = interactiveLayers.filter((id) => map.getLayer(id));
      if (!existingLayers.length) return false;
      const isCompact = window.innerWidth <= 768 || "ontouchstart" in window;
      const pad = isCompact ? 38 : 16;
      const bbox = [
        [point.x - pad, point.y - pad],
        [point.x + pad, point.y + pad],
      ];
      const features = map.queryRenderedFeatures(bbox, {
        layers: existingLayers,
      });
      if (!features.length) return false;

      let best = features[0];
      let bestDist = Infinity;
      for (const feat of features) {
        if (!feat.geometry?.coordinates) continue;
        const p = map.project(feat.geometry.coordinates);
        const d = Math.hypot(p.x - point.x, p.y - point.y);
        if (d < bestDist) {
          bestDist = d;
          best = feat;
        }
      }

      openLocationSidebar(best);
      map.flyTo({
        center: best.geometry.coordinates,
        zoom: Math.max(map.getZoom(), 15.5),
        padding: window.innerWidth <= 768 ? { bottom: 320 } : { right: 400 },
        speed: 1.2,
      });
      return true;
    };

    map.on("click", (e) => {
      if (pickAndOpenFeature(e.point)) {
        lastClickHandledAt = Date.now();
      }
    });

    // Fallback cho điện thoại khi chạm hơi rung (> clickTolerance)
    const canvas = map.getCanvas();
    let tapStart = null;
    canvas.addEventListener(
      "touchstart",
      (ev) => {
        if (ev.touches.length === 1) {
          const t = ev.touches[0];
          tapStart = { x: t.clientX, y: t.clientY, time: Date.now() };
        } else {
          tapStart = null;
        }
      },
      { passive: true },
    );
    canvas.addEventListener(
      "touchend",
      (ev) => {
        if (!tapStart || ev.changedTouches.length !== 1) return;
        const t = ev.changedTouches[0];
        const dist = Math.hypot(
          t.clientX - tapStart.x,
          t.clientY - tapStart.y,
        );
        const elapsed = Date.now() - tapStart.time;
        tapStart = null;
        if (dist > 18 || elapsed > 400) return;

        const rect = canvas.getBoundingClientRect();
        const pt = { x: t.clientX - rect.left, y: t.clientY - rect.top };
        setTimeout(() => {
          if (Date.now() - lastClickHandledAt < 120) return;
          pickAndOpenFeature(pt);
        }, 50);
      },
      { passive: true },
    );

    map.on("mousemove", "unclustered-point", (e) => {
      map.getCanvas().style.cursor = "pointer";
      if (e.features.length > 0) {
        if (hoveredId !== null) {
          map.setFeatureState(
            { source: "Nuisaptravel-src", id: hoveredId },
            { hover: false },
          );
        }
        hoveredId = e.features[0].id;
        map.setFeatureState(
          { source: "Nuisaptravel-src", id: hoveredId },
          { hover: true },
        );
      }
    });

    map.on("mouseleave", "unclustered-point", () => {
      map.getCanvas().style.cursor = "";
      if (hoveredId !== null) {
        map.setFeatureState(
          { source: "Nuisaptravel-src", id: hoveredId },
          { hover: false },
        );
      }
      hoveredId = null;
    });
  }
}

export function updateMapSourceData() {
  const src = AppState.map?.getSource("Nuisaptravel-src");
  if (src) {
    src.setData({
      type: "FeatureCollection",
      features: AppState.currentFilteredLocations,
    });
  }
}

function inferTourismZone(item) {
  if (item.zone === "truc_lam" || item.zone === "trung_tam") {
    return item.zone;
  }
  const text = `${item.name || ""} ${item.description || ""}`.toLowerCase();
  if (text.includes("trúc lâm") || text.includes("truc lam")) return "truc_lam";
  if (
    text.includes("mộng mơ") ||
    text.includes("mong mo") ||
    text.includes("chợ núi sập") ||
    text.includes("nguyễn huệ")
  ) {
    return "trung_tam";
  }
  if (item.zone === "ho_ong_thoai") return "ho_ong_thoai";
  return "ho_ong_thoai";
}

function computeDisplayName(props) {
  if (window.I18n && window.I18n.getLang() === "en" && props.name_en) {
    return props.name_en;
  }
  return props.name;
}

export function refreshLocalizedMapFeatures() {
  (AppState.allLocations || []).forEach((f) => {
    if (f?.properties) {
      f.properties.display_name = computeDisplayName(f.properties);
    }
  });
  updateMapSourceData();
  if (
    AppState.activeLocationFeature &&
    document.getElementById("info-sidebar")?.classList.contains("open")
  ) {
    openLocationSidebar(AppState.activeLocationFeature);
  }
}

function mapRawLocationsToGeoJSON(rawRows) {
  const now = Date.now();
  return (rawRows || [])
    .filter((item) => {
      const lat = parseFloat(item.lat);
      const lng = parseFloat(item.lng);
      return !isNaN(lat) && !isNaN(lng) && isFinite(lat) && isFinite(lng);
    })
    .map((item) => {
      let arrUrls = [
        "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='600' height='400' viewBox='0 0 600 400'%3E%3Crect width='600' height='400' fill='%23e2e8f0'/%3E%3Ctext x='50%25' y='50%25' dominant-baseline='middle' text-anchor='middle' fill='%2364748b' font-family='sans-serif' font-size='24'%3ECh%C6%B0a c%C3%B3 %E1%BA%A3nh%3C/text%3E%3C/svg%3E",
      ];
      if (item.image_urls && item.image_urls.length > 0) {
        arrUrls = item.image_urls;
      } else if (item.image_url) {
        arrUrls = [item.image_url];
      }

      const isActiveSponsored =
        item.is_sponsored === true &&
        (item.sponsored_until === null ||
          new Date(item.sponsored_until).getTime() > now);

      const props = {
        id: item.id,
        name: item.name,
        name_en: item.name_en || null,
        zone: inferTourismZone(item),
        category: item.categories?.name || "Khác",
        description: item.description,
        description_en: item.description_en || null,
        imageUrls: JSON.stringify(arrUrls),
        isSponsored: isActiveSponsored || false,
        sponsoredPriority: item.sponsored_priority || 0,
        phone: item.phone || null,
        website: item.website || null,
      };
      props.display_name = computeDisplayName(props);

      return {
        id: item.id,
        type: "Feature",
        geometry: { type: "Point", coordinates: [item.lng, item.lat] },
        properties: props,
      };
    });
}

async function fetchLocationsAndPricesFromNetwork() {
  const sb = AppState.supabase || window.supabaseClient;
  if (!sb) throw new Error("SUPABASE_UNINITIALIZED");
  if (!AppState.supabase) AppState.supabase = sb;

  const [locRes, priceRes] = await Promise.all([
    sb
      .from("locations")
      .select("*, categories!locations_category_id_fkey(name)")
      .eq("status", "active")
      .order("sponsored_priority", { ascending: false })
      .order("id", { ascending: false }),
    sb.from("price_items").select("*"),
  ]);

  let { data, error } = locRes;
  if (error) {
    console.warn(
      "sponsored_priority chưa tồn tại, dùng query cơ bản:",
      error.message,
    );
    ({ data, error } = await sb
      .from("locations")
      .select("*, categories!locations_category_id_fkey(name)")
      .eq("status", "active")
      .order("id", { ascending: false }));
  }
  if (error) throw error;

  const { data: priceData, error: priceErr } = priceRes;
  if (priceErr) console.warn("Không tải được price_items:", priceErr.message);

  // Chỉ đóng gói các trường công khai, không lưu thông tin nhạy cảm
  const sanitizedLocations = (data || []).map((row) => ({
    id: row.id,
    name: row.name,
    name_en: row.name_en || null,
    zone: row.zone || null,
    lat: row.lat,
    lng: row.lng,
    description: row.description,
    description_en: row.description_en || null,
    image_url: row.image_url,
    image_urls: row.image_urls,
    is_sponsored: row.is_sponsored,
    sponsored_until: row.sponsored_until,
    sponsored_priority: row.sponsored_priority,
    phone: row.phone,
    website: row.website,
    categories: row.categories ? { name: row.categories.name } : null,
  }));

  return {
    rawLocations: sanitizedLocations,
    priceItems: priceData || [],
  };
}

export async function fetchAndRenderData() {
  try {
    const bundleResult = window.OfflineCache
      ? await window.OfflineCache.fetchWithCache(
          "locations_bundle",
          fetchLocationsAndPricesFromNetwork,
        )
      : { data: await fetchLocationsAndPricesFromNetwork(), fromCache: false };

    const bundle = bundleResult.data || {};
    const mappedLocations = mapRawLocationsToGeoJSON(bundle.rawLocations || []);

    AppState.setAllLocations(mappedLocations);
    AppState.currentFilteredLocations = [...mappedLocations];
    AppState.setAllPriceItemsCache(bundle.priceItems || []);
  } catch (e) {
    console.error("Lỗi tải dữ liệu địa điểm:", e);
  }
}

export function initBrandReset() {
  document.getElementById("brand-reset-map")?.addEventListener("click", () => {
    if (AppState.map) {
      closeSidebar();
      AppState.map.flyTo({ center: DEFAULT_CENTER, zoom: 13, speed: 1.2 });
    }
  });
}

// Đọc tham số URL ?loc=<id> hoặc ?zone=<zoneKey> khi vào trang để tự động bay tới đúng địa điểm / khu vực
export function handleInitialLocationDeepLink() {
  let rawLocId = null;
  let rawZone = null;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.has("loc")) {
      rawLocId = (params.get("loc") || "").trim();
    } else if (params.has("zone")) {
      rawZone = (params.get("zone") || "").trim();
    } else {
      return;
    }
  } catch (_) {
    return;
  }

  if (rawZone !== null) {
    if (TOURISM_ZONES[rawZone]) {
      flyToTourismZone(rawZone);
    }
    return;
  }

  if (!rawLocId) {
    _clearStaleLocParam();
    window.Toast?.show("Liên kết địa điểm không hợp lệ.", "info");
    return;
  }

  const target = (AppState.allLocations || []).find(
    (loc) =>
      String(loc.id) === rawLocId ||
      String(loc.properties?.id) === rawLocId,
  );

  if (!target || !target.geometry?.coordinates) {
    _clearStaleLocParam();
    window.Toast?.show(
      "Địa điểm này không tồn tại hoặc tạm ngừng hiển thị.",
      "info",
    );
    return;
  }

  openLocationSidebar(target);
  AppState.map?.flyTo({
    center: target.geometry.coordinates,
    zoom: 16,
    padding: window.innerWidth <= 768 ? { bottom: 320 } : { right: 400 },
    speed: 1.2,
  });
}

function _clearStaleLocParam() {
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete("loc");
    window.history.replaceState({}, "", url.pathname + url.search + url.hash);
  } catch (_) {}
}
