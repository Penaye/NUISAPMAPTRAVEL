// ============================================================
// NUISAP MAP – GPS GEOLOCATION & OSRM ROUTING (js/app/routing.js)
// ============================================================
import { AppState } from "./state.js";

export function initGeolocation() {
  if ("geolocation" in navigator) {
    navigator.geolocation.watchPosition(
      (pos) => {
        AppState.userLocation = [pos.coords.longitude, pos.coords.latitude];
        if (!AppState.userMarker && AppState.map) {
          const el = document.createElement("div");
          el.style.backgroundColor = "#2563eb";
          el.style.width = "16px";
          el.style.height = "16px";
          el.style.borderRadius = "50%";
          el.style.border = "3px solid white";
          el.style.boxShadow = "0 0 8px rgba(0,0,0,0.4)";
          AppState.userMarker = new maplibregl.Marker({ element: el })
            .setLngLat(AppState.userLocation)
            .setPopup(
              new maplibregl.Popup({ offset: 15 }).setText("Vị trí của bạn"),
            )
            .addTo(AppState.map);
        } else if (AppState.userMarker) {
          AppState.userMarker.setLngLat(AppState.userLocation);
        }
      },
      (err) => console.log("Lỗi GPS:", err.message),
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 15000 },
    );
  }
}

export async function drawRoute(startCoords, endCoords, mode = "driving") {
  return drawMultiStopRoute([startCoords, endCoords], mode);
}

export async function drawMultiStopRoute(coordsList, mode = "driving") {
  if (!coordsList || coordsList.length < 2) return;

  const validCoords = coordsList.filter(
    (c) =>
      Array.isArray(c) &&
      c.length >= 2 &&
      !isNaN(parseFloat(c[0])) &&
      !isNaN(parseFloat(c[1])),
  );
  if (validCoords.length < 2) {
    window.Toast?.show(
      "Tọa độ không hợp lệ, không thể vẽ tuyến đường.",
      "warning",
    );
    return;
  }

  try {
    if (!window.supabaseClient?.functions) {
      throw new Error("Backend proxy chưa sẵn sàng.");
    }
    const { data, error } = await window.supabaseClient.functions.invoke(
      "api-proxy",
      {
        body: {
          action: "route",
          mode,
          coords: validCoords.map((c) => [parseFloat(c[0]), parseFloat(c[1])]),
        },
      },
    );
    if (error) throw error;
    if (data?.routes && data.routes.length > 0 && AppState.map) {
      const route = data.routes[0].geometry;
      if (AppState.map.getSource("route-src")) {
        AppState.map.getSource("route-src").setData(route);
      }
      const bounds = route.coordinates.reduce(
        (b, coord) => b.extend(coord),
        new maplibregl.LngLatBounds(route.coordinates[0], route.coordinates[0]),
      );
      AppState.map.fitBounds(bounds, { padding: 60 });
    }
  } catch (err) {
    window.Toast?.show("Lỗi kết nối máy chủ chỉ đường.", "error");
  }
}

// Giữ hợp đồng biến toàn cục cho Chatbot, Lộ trình & Đặc sản
window.drawRoute = drawRoute;
window.drawMultiStopRoute = drawMultiStopRoute;
