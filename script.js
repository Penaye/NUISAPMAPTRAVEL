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
window.allLocations = []; // Biến toàn cục lưu dữ liệu để Tìm kiếm

try {
  mapboxgl.accessToken =
    "pk.eyJ1IjoidGFuZGF0MjAwOSIsImEiOiJjbXVtYWF1NGowMGNmMnlvbW9ndjJzNGkwIn0.wNCub38RhKYzfaod_-21VA";
  map = new mapboxgl.Map({
    container: "map",
    style: "mapbox://styles/mapbox/streets-v12",
    projection: "globe",
    zoom: 13,
    center: [105.267768, 10.262644],
    // Mở rộng giới hạn từ 0.05 lên 0.2 để không bị cắt trắng trên màn hình lớn
    maxBounds: [
      [Math.min(...lngs) - 0.2, Math.min(...lats) - 0.2],
      [Math.max(...lngs) + 0.2, Math.max(...lats) + 0.2],
    ],
  });
  map.addControl(new mapboxgl.NavigationControl());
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
// 2. KẾT NỐI SUPABASE
// ==========================================
const supabaseUrl = "https://whlwyxmergmnnapblurd.supabase.co";
const supabaseKey =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndobHd5eG1lcmdtbm5hcGJsdXJkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTA4MzUwOTYsImV4cCI6MjEwNjQxMTA5Nn0.NZj5Kvh7vLXJr3G9ofc-3O5G9NDUE88hIzacWZQ8sVA";

let supabaseClient = null;
try {
  if (window.supabase)
    supabaseClient = window.supabase.createClient(supabaseUrl, supabaseKey);
} catch (error) {
  console.error("Lỗi khởi tạo Supabase:", error);
}

// ==========================================
// 3. HÀM MỞ SIDEBAR CHUNG (Dùng cho click & tìm kiếm)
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

  // Logic Nút Chỉ Đường
  const btnDirections = document.getElementById("btn-directions");
  if (btnDirections) {
    btnDirections.onclick = () => {
      const lng = feature.geometry.coordinates[0];
      const lat = feature.geometry.coordinates[1];
      // Mở thẻ mới chuyển hướng sang Google Maps Routing
      window.open(
        `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`,
        "_blank",
      );
    };
  }

  sidebar.classList.add("open");
}

// ==========================================
// 4. TẢI DỮ LIỆU & VẼ LÊN MAP
// ==========================================
async function fetchAndRenderData() {
  if (!supabaseClient || !map) return;

  try {
    const { data, error } = await supabaseClient
      .from("locations")
      .select("*, categories(name)")
      .eq("status", "active");
    if (error) return console.error("Lỗi kéo dữ liệu:", error);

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

    window.allLocations = features; // Lưu để tìm kiếm

    const geojsonData = { type: "FeatureCollection", features: features };
    if (map.getSource("Nuisaptravel-src"))
      map.getSource("Nuisaptravel-src").setData(geojsonData);
  } catch (e) {
    console.error("Lỗi hệ thống khi fetch:", e);
  }
}

// ==========================================
// 5. LOGIC ĐÁNH GIÁ (REVIEWS)
// ==========================================
async function loadLocationReviews(locId) {
  const reviewsList = document.getElementById("reviews-list");
  const reviewCount = document.getElementById("review-count");
  reviewsList.innerHTML =
    '<p style="font-size: 14px; color: #666;">Đang tải đánh giá...</p>';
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
      '<p style="font-size: 14px; color: #666;">Chưa có đánh giá nào. Hãy là người đầu tiên đánh giá!</p>';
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

    btn.textContent = "Đang gửi...";
    btn.disabled = true;

    const { error } = await supabaseClient.from("reviews").insert([
      {
        location_id: activeLocationId,
        guest_name: name,
        rating: rating,
        comment: comment,
      },
    ]);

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
// 6. MAP LOAD & XỬ LÝ SỰ KIỆN TÌM KIẾM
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
    const layers = map.getStyle().layers;
    for (const layer of layers) {
      // Ẩn các nhãn địa điểm (poi-label) và trạm trung chuyển (transit-label)
      if (
        layer.id.includes("poi-label") ||
        layer.id.includes("transit-label")
      ) {
        map.setLayoutProperty(layer.id, "visibility", "none");
      }
    }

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

  // Lọc theo Category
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

  // Hover & Click Map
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

  // ==========================================
  // LOGIC THANH TÌM KIẾM
  // ==========================================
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

      // Lọc địa điểm chứa từ khóa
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
            openLocationSidebar(loc); // Tự động mở sidebar
            searchResults.style.display = "none";
            searchInput.value = loc.properties.name;
          });
          searchResults.appendChild(li);
        });
      } else {
        searchResults.style.display = "none";
      }
    });

    // Ẩn bảng kết quả khi click ra ngoài
    document.addEventListener("click", (e) => {
      if (!e.target.closest("#search-container")) {
        searchResults.style.display = "none";
      }
    });
  }
}

async function checkGlobalAuth() {
  if (!supabaseClient) return;
  try {
    const {
      data: { session },
    } = await supabaseClient.auth.getSession();
    const authSection = document.getElementById("auth-section");
    if (session && authSection) {
      authSection.innerHTML = `
        <span style="color: #0052cc; font-weight: 600;">👤 ${session.user.email.split("@")[0]}</span>
        <div class="separator"></div>
        <a href="dashboard.html">⚙️ Quản trị</a>
        <div class="separator"></div>
        <span id="main-logout-btn" class="logout-txt">Thoát</span>
      `;
      document
        .getElementById("main-logout-btn")
        .addEventListener("click", async () => {
          await supabaseClient.auth.signOut();
          location.reload();
        });
    }
  } catch (error) {
    console.error("Lỗi khi kiểm tra đăng nhập:", error);
  }
}
checkGlobalAuth();
