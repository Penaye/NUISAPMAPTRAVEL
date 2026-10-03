// ==========================================
// 1. KHỞI TẠO BẢN ĐỒ MAPBOX
// ==========================================
const regionCoords = [
  [105.28841819246551, 10.25976845936709],
  [105.26661719912855, 10.240004604385135],
  [105.26095237408822, 10.24591699791054],
  [105.25022353798025, 10.260528583148007],
  [105.27065124039835, 10.285358284218805],
  [105.2706652462982, 10.285600583246355],
  [105.27088074825171, 10.286734138446143],
  [105.28690947035375, 10.261796986815968],
  [105.28841819246551, 10.25976845936709],
];

const lngs = regionCoords.map((coord) => coord[0]);
const lats = regionCoords.map((coord) => coord[1]);

let map;
let activeLocationId = null;
window.allLocations = [];

let userLocation = null;
let userMarker = null;
let currentAuthUser = null;
let userBookmarkedIds = [];

try {
  mapboxgl.accessToken =
    "pk.eyJ1IjoidGFuZGF0MjAwOSIsImEiOiJjbXVtYWF1NGowMGNmMnlvbW9ndjJzNGkwIn0.wNCub38RhKYzfaod_-21VA";
  map = new mapboxgl.Map({
    container: "map",
    style: "mapbox://styles/mapbox/streets-v12",
    projection: "globe",
    zoom: 13,
    center: [105.267768, 10.262644],
    maxBounds: [
      [Math.min(...lngs) - 0.2, Math.min(...lats) - 0.2],
      [Math.max(...lngs) + 0.2, Math.max(...lats) + 0.2],
    ],
  });
  map.addControl(new mapboxgl.NavigationControl());
  initGeolocation();
} catch (err) {
  console.error("Lỗi khởi tạo Mapbox:", err);
}

const sidebar = document.getElementById("info-sidebar");
const sbImg = document.getElementById("sb-img");
const sbTitle = document.getElementById("sb-title");
const sbCategory = document.getElementById("sb-category");
const sbDesc = document.getElementById("sb-desc");
if (document.getElementById("close-sidebar")) {
  document
    .getElementById("close-sidebar")
    .addEventListener("click", () => sidebar.classList.remove("open"));
}

// ==========================================
// 2. LẤY SUPABASE CLIENT TỪ CONFIG
// ==========================================
const supabaseClient = window.supabaseClient;

// ==========================================
// 3. ĐỊNH VỊ VÀ CHỈ ĐƯỜNG
// ==========================================
function initGeolocation() {
  if ("geolocation" in navigator) {
    navigator.geolocation.watchPosition(
      (position) => {
        userLocation = [position.coords.longitude, position.coords.latitude];
        if (!userMarker && map) {
          const el = document.createElement("div");
          el.style.backgroundColor = "#2563eb";
          el.style.width = "16px";
          el.style.height = "16px";
          el.style.borderRadius = "50%";
          el.style.border = "3px solid white";
          el.style.boxShadow = "0 0 8px rgba(0,0,0,0.4)";

          userMarker = new mapboxgl.Marker(el)
            .setLngLat(userLocation)
            .setPopup(
              new mapboxgl.Popup({ offset: 15 }).setText("Vị trí của bạn"),
            )
            .addTo(map);
        } else if (userMarker) {
          userMarker.setLngLat(userLocation);
        }
      },
      (err) =>
        console.warn(
          "Không thể lấy vị trí người dùng (bị chặn hoặc lỗi):",
          err,
        ),
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 5000 },
    );
  }
}

async function drawRoute(startCoords, endCoords) {
  const url = `https://api.mapbox.com/directions/v5/mapbox/driving/${startCoords[0]},${startCoords[1]};${endCoords[0]},${endCoords[1]}?geometries=geojson&access_token=${mapboxgl.accessToken}`;
  try {
    const response = await fetch(url);
    const data = await response.json();
    if (data.routes && data.routes.length > 0) {
      const route = data.routes[0].geometry;
      if (map.getSource("route-src")) map.getSource("route-src").setData(route);
      const coordinates = route.coordinates;
      const bounds = coordinates.reduce(
        (b, coord) => b.extend(coord),
        new mapboxgl.LngLatBounds(coordinates[0], coordinates[0]),
      );
      map.fitBounds(bounds, { padding: 60 });
    }
  } catch (error) {
    console.error("Lỗi vẽ đường:", error);
    alert("Hệ thống chỉ đường đang gặp sự cố, vui lòng thử lại sau.");
  }
}

// ==========================================
// 4. HÀM MỞ SIDEBAR CHUNG
// ==========================================
function openLocationSidebar(feature) {
  activeLocationId = feature.id;
  loadLocationReviews(feature.id);

  sbTitle.textContent = feature.properties.name;
  sbCategory.textContent = feature.properties.category;
  sbDesc.textContent = feature.properties.description;
  if (feature.properties.imageUrl) {
    sbImg.src = feature.properties.imageUrl;
    sbImg.style.display = "block";
  } else {
    sbImg.style.display = "none";
  }

  updateBookmarkButtonUI();

  const btnDirections = document.getElementById("btn-directions");
  if (btnDirections) {
    btnDirections.onclick = () => {
      const lng = feature.geometry.coordinates[0];
      const lat = feature.geometry.coordinates[1];
      if (userLocation) {
        drawRoute(userLocation, [lng, lat]);
        if (window.innerWidth <= 768) sidebar.classList.remove("open");
      } else {
        alert("Đang tìm vị trí của bạn... Sẽ mở Google Maps dự phòng.");
        window.open(
          `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`,
          "_blank",
        );
      }
    };
  }

  sidebar.classList.add("open");
}

// ==========================================
// LOGIC XỬ LÝ BOOKMARKS
// ==========================================
function updateBookmarkButtonUI() {
  const btn = document.getElementById("btn-bookmark");
  if (!btn) return;

  if (userBookmarkedIds.includes(activeLocationId)) {
    btn.classList.add("active");
    btn.innerHTML = `<i class="fa-solid fa-bookmark"></i> Đã lưu`;
  } else {
    btn.classList.remove("active");
    btn.innerHTML = `<i class="fa-regular fa-bookmark"></i> Lưu`;
  }
}

document.getElementById("btn-bookmark").addEventListener("click", async () => {
  if (!currentAuthUser) {
    alert("Bạn cần đăng nhập để lưu địa điểm yêu thích!");
    window.location.href = "auth.html";
    return;
  }

  const btn = document.getElementById("btn-bookmark");
  const isBookmarked = userBookmarkedIds.includes(activeLocationId);
  btn.disabled = true;

  if (isBookmarked) {
    const { error } = await supabaseClient
      .from("user_bookmarks")
      .delete()
      .eq("user_id", currentAuthUser.id)
      .eq("location_id", activeLocationId);
    if (!error)
      userBookmarkedIds = userBookmarkedIds.filter(
        (id) => id !== activeLocationId,
      );
  } else {
    const { error } = await supabaseClient
      .from("user_bookmarks")
      .insert([{ user_id: currentAuthUser.id, location_id: activeLocationId }]);
    if (!error) userBookmarkedIds.push(activeLocationId);
  }

  btn.disabled = false;
  updateBookmarkButtonUI();
});

function renderBookmarksModal() {
  const listEl = document.getElementById("bookmarks-list");
  listEl.innerHTML = "";
  const bookmarkedLocs = window.allLocations.filter((loc) =>
    userBookmarkedIds.includes(loc.id),
  );

  if (bookmarkedLocs.length === 0) {
    listEl.innerHTML =
      "<p style='text-align:center; color:#666;'>Bạn chưa lưu địa điểm nào.</p>";
    return;
  }

  bookmarkedLocs.forEach((loc) => {
    const li = document.createElement("li");
    li.className = "bm-item";
    li.innerHTML = `
      <img src="${loc.properties.imageUrl}" alt="${loc.properties.name}">
      <div class="bm-item-info">
        <h4>${loc.properties.name}</h4>
        <p>${loc.properties.category}</p>
      </div>
    `;
    li.addEventListener("click", () => {
      document.getElementById("bookmarks-modal").classList.remove("active");
      map.flyTo({ center: loc.geometry.coordinates, zoom: 15.5 });
      openLocationSidebar(loc);
    });
    listEl.appendChild(li);
  });
}

document.getElementById("close-bm-modal").addEventListener("click", () => {
  document.getElementById("bookmarks-modal").classList.remove("active");
});

// ==========================================
// 5. TẢI DỮ LIỆU & VẼ LÊN MAP
// ==========================================
async function fetchAndRenderData() {
  if (!supabaseClient || !map) return;
  const loader = document.getElementById("global-loader");
  if (loader) loader.style.display = "flex";

  try {
    const { data, error } = await supabaseClient
      .from("locations")
      .select("*, categories(name)")
      .eq("status", "active");
    if (error) throw error;

    let features = [];
    if (data && data.length > 0) {
      features = data.map((item) => ({
        id: item.id,
        type: "Feature",
        geometry: { type: "Point", coordinates: [item.lng, item.lat] },
        properties: {
          name: item.name,
          category: item.categories?.name || "Khác",
          description: item.description,
          imageUrl:
            item.image_url ||
            "https://placehold.co/600x400/ccc/white?text=No+Image",
        },
      }));
    }
    window.allLocations = features;

    const geojsonData = { type: "FeatureCollection", features: features };
    if (map.getSource("Nuisaptravel-src"))
      map.getSource("Nuisaptravel-src").setData(geojsonData);
  } catch (e) {
    console.error("Lỗi hệ thống khi fetch:", e);
  } finally {
    // Ẩn mượt mà màn hình Loading
    if (loader) {
      loader.style.opacity = "0";
      setTimeout(() => (loader.style.display = "none"), 300);
    }
  }
}

// ==========================================
// 6. LOGIC ĐÁNH GIÁ (REVIEWS)
// ==========================================
async function loadLocationReviews(locId) {
  const reviewsList = document.getElementById("reviews-list");
  const reviewCount = document.getElementById("review-count");
  reviewsList.innerHTML =
    '<div style="text-align:center; padding: 20px;"><i class="fa-solid fa-spinner fa-spin" style="font-size:20px; color:#0052cc;"></i><br><span style="font-size: 13px; color: #666;">Đang tải...</span></div>';
  reviewCount.textContent = "0";

  if (!supabaseClient) return;
  const { data, error } = await supabaseClient
    .from("reviews")
    .select("*")
    .eq("location_id", locId)
    .order("created_at", { ascending: false });

  if (error) {
    reviewsList.innerHTML =
      '<p style="color: red; font-size: 14px;">Lỗi khi tải đánh giá.</p>';
    return;
  }
  reviewCount.textContent = data.length;
  if (data.length === 0) {
    reviewsList.innerHTML =
      '<p style="font-size: 14px; color: #666;">Chưa có đánh giá nào.</p>';
    return;
  }

  reviewsList.innerHTML = data
    .map(
      (r) => `
    <div class="review-item">
      <div class="review-header">
        <span class="reviewer-name">${r.guest_name}</span>
        <span class="review-stars">${"⭐".repeat(r.rating)}</span>
      </div>
      <p class="review-comment">${r.comment}</p>
    </div>
  `,
    )
    .join("");
}

document
  .getElementById("submit-review-btn")
  .addEventListener("click", async () => {
    if (!activeLocationId) return;
    const btn = document.getElementById("submit-review-btn");
    const name = document.getElementById("reviewer-name").value.trim();
    const rating = parseInt(document.getElementById("review-rating").value);
    const comment = document.getElementById("review-text").value.trim();

    if (!name || !comment)
      return alert("Vui lòng nhập đầy đủ tên và cảm nhận của bạn!");

    // Đổi nút thành Loading
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Đang gửi...';
    btn.disabled = true;

    const { error } = await supabaseClient
      .from("reviews")
      .insert([
        {
          location_id: activeLocationId,
          guest_name: name,
          rating: rating,
          comment: comment,
        },
      ]);

    // Phục hồi nút
    btn.textContent = "Gửi đánh giá";
    btn.disabled = false;

    if (error) {
      alert("Lỗi khi gửi đánh giá: " + error.message);
    } else {
      document.getElementById("reviewer-name").value = "";
      document.getElementById("review-text").value = "";
      document.getElementById("review-rating").value = "5";
      loadLocationReviews(activeLocationId);
    }
  });

// ==========================================
// 7. MAP LOAD & XỬ LÝ SỰ KIỆN TÌM KIẾM
// ==========================================
if (map) {
  const maskGeoJSON = {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        geometry: {
          type: "Polygon",
          coordinates: [
            [
              [-180, -85],
              [180, -85],
              [180, 85],
              [-180, 85],
              [-180, -85],
            ],
            regionCoords,
          ],
        },
      },
    ],
  };
  const boundaryGeoJSON = {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        geometry: { type: "Polygon", coordinates: [regionCoords] },
      },
    ],
  };

  map.on("load", () => {
    map.getStyle().layers.forEach((layer) => {
      if (layer.id.includes("poi-label") || layer.id.includes("transit-label"))
        map.setLayoutProperty(layer.id, "visibility", "none");
    });
    map.addSource("mask-src", { type: "geojson", data: maskGeoJSON });
    map.addLayer({
      id: "mask-layer",
      type: "fill",
      source: "mask-src",
      slot: "top",
      paint: { "fill-color": "#000000", "fill-opacity": 0.65 },
    });
    map.addSource("boundary-src", { type: "geojson", data: boundaryGeoJSON });
    map.addLayer({
      id: "boundary-line",
      type: "line",
      source: "boundary-src",
      slot: "top",
      paint: {
        "line-color": "#ff0000",
        "line-width": 3,
        "line-dasharray": [2, 2],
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
      slot: "top",
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": "#0052cc", "line-width": 6, "line-opacity": 0.85 },
    });

    map.addSource("Nuisaptravel-src", {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
    map.addLayer({
      id: "Nuisaptravel-location",
      type: "circle",
      source: "Nuisaptravel-src",
      slot: "top",
      minzoom: 10,
      paint: {
        "circle-color": [
          "match",
          ["get", "category"],
          "Du lịch",
          "#2E8B57",
          "Quán ăn",
          "#FF8C00",
          "Khách sạn",
          "#800080",
          "blue",
        ],
        "circle-radius": [
          "case",
          ["boolean", ["feature-state", "hover"], false],
          16,
          ["interpolate", ["linear"], ["zoom"], 10, 3, 16, 10],
        ],
        "circle-stroke-width": [
          "case",
          ["boolean", ["feature-state", "hover"], false],
          3,
          0,
        ],
        "circle-stroke-color": "#ffffff",
      },
    });
    map.addLayer({
      id: "Nuisaptravel-name",
      type: "symbol",
      source: "Nuisaptravel-src",
      slot: "top",
      minzoom: 12,
      layout: {
        "text-field": ["get", "name"],
        "text-offset": [0, 1.5],
        "text-size": ["interpolate", ["linear"], ["zoom"], 12, 8, 16, 14],
      },
      paint: {
        "text-color": [
          "match",
          ["get", "category"],
          "Du lịch",
          "#1C5435",
          "Quán ăn",
          "#B86500",
          "Khách sạn",
          "#4B0082",
          "#000000",
        ],
        "text-halo-color": "#ffffff",
        "text-halo-width": 2,
        "text-opacity": ["interpolate", ["linear"], ["zoom"], 12, 0, 13, 1],
      },
    });
    map.setFog({});
    fetchAndRenderData();
  });

  document.querySelectorAll(".filter-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      document
        .querySelectorAll(".filter-btn")
        .forEach((b) => b.classList.remove("active"));
      e.target.classList.add("active");
      const filterValue = e.target.getAttribute("data-filter");
      if (filterValue === "all") {
        map.setFilter("Nuisaptravel-location", null);
        map.setFilter("Nuisaptravel-name", null);
      } else {
        map.setFilter("Nuisaptravel-location", [
          "==",
          ["get", "category"],
          filterValue,
        ]);
        map.setFilter("Nuisaptravel-name", [
          "==",
          ["get", "category"],
          filterValue,
        ]);
      }
    });
  });

  let hoveredStateId = null;
  map.on("click", ["Nuisaptravel-location", "Nuisaptravel-name"], (e) => {
    if (!e.features.length) return;
    openLocationSidebar(e.features[0]);
    map.flyTo({ center: e.features[0].geometry.coordinates, zoom: 15.5 });
  });
  map.on("mousemove", ["Nuisaptravel-location", "Nuisaptravel-name"], (e) => {
    map.getCanvas().style.cursor = "pointer";
    if (e.features.length > 0) {
      if (hoveredStateId !== null)
        map.setFeatureState(
          { source: "Nuisaptravel-src", id: hoveredStateId },
          { hover: false },
        );
      hoveredStateId = e.features[0].id;
      map.setFeatureState(
        { source: "Nuisaptravel-src", id: hoveredStateId },
        { hover: true },
      );
    }
  });
  map.on("mouseleave", ["Nuisaptravel-location", "Nuisaptravel-name"], () => {
    map.getCanvas().style.cursor = "";
    if (hoveredStateId !== null)
      map.setFeatureState(
        { source: "Nuisaptravel-src", id: hoveredStateId },
        { hover: false },
      );
    hoveredStateId = null;
  });

  const searchInput = document.getElementById("search-input");
  const searchResults = document.getElementById("search-results");
  if (searchInput && searchResults) {
    searchInput.addEventListener("input", (e) => {
      const val = e.target.value.toLowerCase().trim();
      searchResults.innerHTML = "";
      if (!val || !window.allLocations) {
        searchResults.style.display = "none";
        return;
      }

      const filtered = window.allLocations.filter((loc) =>
        loc.properties.name.toLowerCase().includes(val),
      );
      if (filtered.length > 0) {
        searchResults.style.display = "block";
        filtered.forEach((loc) => {
          const li = document.createElement("li");
          li.innerHTML = `<i class="fa-solid fa-location-dot"></i> ${loc.properties.name}`;
          li.addEventListener("click", () => {
            map.flyTo({ center: loc.geometry.coordinates, zoom: 15.5 });
            openLocationSidebar(loc);
            searchResults.style.display = "none";
            searchInput.value = loc.properties.name;
          });
          searchResults.appendChild(li);
        });
      } else {
        searchResults.style.display = "none";
      }
    });
    document.addEventListener("click", (e) => {
      if (!e.target.closest("#search-container"))
        searchResults.style.display = "none";
    });
  }
}

// ==========================================
// 8. GLOBAL AUTH & LOAD BOOKMARKS
// ==========================================
async function checkGlobalAuth() {
  if (!supabaseClient) return;
  try {
    const {
      data: { session },
    } = await supabaseClient.auth.getSession();
    const authSection = document.getElementById("auth-section");

    if (session && authSection) {
      currentAuthUser = session.user;

      const { data } = await supabaseClient
        .from("user_bookmarks")
        .select("location_id")
        .eq("user_id", currentAuthUser.id);
      if (data) {
        userBookmarkedIds = data.map((d) => d.location_id);
      }

      authSection.innerHTML = `
        <span style="color: #0052cc; font-weight: 600;">👤 ${currentAuthUser.email.split("@")[0]}</span>
        <div class="separator"></div>
        <span id="btn-show-bookmarks" class="action-txt"><i class="fa-solid fa-heart"></i> Đã lưu</span>
        <div class="separator"></div>
        <a href="dashboard.html">⚙️ Quản trị</a>
        <div class="separator"></div>
        <span id="main-logout-btn" class="logout-txt action-txt">Thoát</span>
      `;

      document
        .getElementById("main-logout-btn")
        .addEventListener("click", async () => {
          await supabaseClient.auth.signOut();
          location.reload();
        });

      document
        .getElementById("btn-show-bookmarks")
        .addEventListener("click", () => {
          renderBookmarksModal();
          document.getElementById("bookmarks-modal").classList.add("active");
        });
    }
  } catch (error) {
    console.error("Lỗi khi kiểm tra đăng nhập:", error);
  }
}
checkGlobalAuth();
