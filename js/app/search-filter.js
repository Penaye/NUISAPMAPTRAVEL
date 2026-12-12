// ============================================================
// NUISAP MAP – CATEGORY FILTER, STYLE SWITCHER, FUZZY & VOICE SEARCH
// File: js/app/search-filter.js
// ============================================================
import { AppState, TOURISM_ZONES } from "./state.js";
import {
  escapeHTML,
  getDistanceFromLatLonInKm,
  removeVietnameseTones,
  getFuzzyDistance,
} from "./utils.js";
import {
  addMapLayers,
  updateMapSourceData,
  refreshLocalizedMapFeatures,
} from "./map-core.js";
import { openLocationSidebar } from "./location-sidebar.js";

export function applyCombinedFilters() {
  const cat = AppState.activeCategoryFilter || "all";
  const zone = AppState.activeZone || "all";

  let pool = [...(AppState.allLocations || [])];

  if (zone !== "all") {
    pool = pool.filter((l) => (l.properties.zone || "ho_ong_thoai") === zone);
  }

  if (cat === "near-me") {
    if (!AppState.userLocation) {
      window.Toast?.show("Đang chờ GPS.", "info");
    } else {
      pool = pool
        .filter((l) => {
          l.tempDist = getDistanceFromLatLonInKm(
            AppState.userLocation[1],
            AppState.userLocation[0],
            l.geometry.coordinates[1],
            l.geometry.coordinates[0],
          );
          return l.tempDist <= 1;
        })
        .sort((a, b) => a.tempDist - b.tempDist);
    }
  } else if (cat !== "all") {
    pool = pool.filter((loc) => loc.properties.category === cat);
  }

  AppState.currentFilteredLocations = pool;
  updateMapSourceData();
}

export function flyToTourismZone(zoneKey) {
  const map = AppState.map;
  const z = TOURISM_ZONES[zoneKey] || TOURISM_ZONES.all;
  AppState.activeZone = z.id;

  const zoneSelect = document.getElementById("map-zone-select");
  if (zoneSelect && zoneSelect.value !== z.id) {
    zoneSelect.value = z.id;
  }

  applyCombinedFilters();

  if (!map) return;

  // Ưu tiên bay chính xác tới tọa độ thực của các địa điểm thuộc khu vực được chọn
  if (z.id !== "all") {
    const zoneLocs = (AppState.allLocations || []).filter(
      (l) =>
        (l.properties.zone || "ho_ong_thoai") === z.id &&
        Array.isArray(l.geometry?.coordinates) &&
        l.geometry.coordinates.length === 2,
    );
    if (zoneLocs.length === 1) {
      map.flyTo({
        center: zoneLocs[0].geometry.coordinates,
        zoom: 15.6,
        duration: 950,
      });
      return;
    }
    if (zoneLocs.length >= 2) {
      const zLngs = zoneLocs.map((l) => l.geometry.coordinates[0]);
      const zLats = zoneLocs.map((l) => l.geometry.coordinates[1]);
      map.fitBounds(
        [
          [Math.min(...zLngs), Math.min(...zLats)],
          [Math.max(...zLngs), Math.max(...zLats)],
        ],
        { padding: 76, duration: 950, maxZoom: 15.6 },
      );
      return;
    }
  }

  if (z.bounds) {
    map.fitBounds(z.bounds, { padding: 48, duration: 950, maxZoom: 15 });
  } else if (z.center) {
    map.flyTo({ center: z.center, zoom: z.zoom || 15, duration: 950 });
  }
}

export function initSearchAndFilter() {
  window.TOURISM_ZONES = TOURISM_ZONES;

  // Lắng nghe đổi ngôn ngữ VI/EN để cập nhật ngay nhãn điểm trên bản đồ
  window.I18n?.onChange?.(() => {
    refreshLocalizedMapFeatures();
  });

  // 0. Chọn khu vực nhanh gọn bên trong menu lọc
  document.getElementById("map-zone-select")?.addEventListener("change", (e) => {
    const zoneKey = e.target.value || "all";
    flyToTourismZone(zoneKey);
    document.getElementById("filter-menu")?.classList.remove("show");
  });

  // 1. Nút bật/tắt menu lọc + tự đóng khi bấm ra ngoài
  const filterToggleBtn = document.getElementById("mobile-filter-toggle");
  const filterMenu = document.getElementById("filter-menu");

  const syncFilterToggleState = (isOpen) => {
    filterToggleBtn?.classList.toggle("is-open", Boolean(isOpen));
    filterToggleBtn?.setAttribute("aria-expanded", isOpen ? "true" : "false");
  };

  filterToggleBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    const isOpen = filterMenu?.classList.toggle("show");
    syncFilterToggleState(isOpen);
  });

  document.addEventListener("click", (e) => {
    if (
      filterMenu?.classList.contains("show") &&
      !filterMenu.contains(e.target) &&
      e.target !== filterToggleBtn &&
      !filterToggleBtn?.contains(e.target)
    ) {
      filterMenu.classList.remove("show");
      syncFilterToggleState(false);
    }
  });

  // 2. Lọc theo danh mục / gần tôi (kết hợp với cụm khu vực đang chọn)
  document.querySelectorAll(".filter-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      document
        .querySelectorAll(".filter-btn")
        .forEach((b) => b.classList.remove("active"));
      e.currentTarget.classList.add("active");

      const cat = e.currentTarget.getAttribute("data-filter");
      if (cat === "near-me" && !AppState.userLocation) {
        return window.Toast?.show("Đang chờ GPS.", "info");
      }
      AppState.activeCategoryFilter = cat;
      applyCombinedFilters();
      document.getElementById("filter-menu")?.classList.remove("show");
      syncFilterToggleState(false);
    });
  });

  // 3. Đổi nền bản đồ (Đường phố / Vệ tinh)
  document.getElementById("btn-street")?.addEventListener("click", (e) => {
    if (AppState.currentMapStyle === "streets" || !AppState.map) return;
    AppState.currentMapStyle = "streets";
    AppState.map.setStyle(
      "https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json",
    );
    e.currentTarget.classList.add("active");
    document.getElementById("btn-satellite")?.classList.remove("active");
    AppState.map.once("styledata", () => addMapLayers());
  });

  document.getElementById("btn-satellite")?.addEventListener("click", (e) => {
    if (AppState.currentMapStyle === "satellite" || !AppState.map) return;
    AppState.currentMapStyle = "satellite";
    AppState.map.setStyle({
      version: 8,
      sources: {
        "esri-satellite": {
          type: "raster",
          tiles: [
            "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
          ],
          tileSize: 256,
        },
      },
      layers: [
        {
          id: "satellite",
          type: "raster",
          source: "esri-satellite",
          minzoom: 0,
          maxzoom: 22,
        },
      ],
    });
    e.currentTarget.classList.add("active");
    document.getElementById("btn-street")?.classList.remove("active");
    AppState.map.once("styledata", () => addMapLayers());
  });

  // 4. Tìm kiếm thông minh (chính xác + Levenshtein mờ + ưu tiên Sponsored)
  const searchInput = document.getElementById("search-input");
  const searchResults = document.getElementById("search-results");
  const voiceBtn = document.getElementById("voice-search-btn");

  function handleSearchInput(val) {
    if (!searchResults) return;
    if (!val || !AppState.allLocations) {
      searchResults.style.display = "none";
      return;
    }

    const searchKey = removeVietnameseTones(val);
    const exact = AppState.allLocations.filter(
      (l) =>
        removeVietnameseTones(l.properties.name).includes(searchKey) ||
        removeVietnameseTones(l.properties.name_en || "").includes(searchKey) ||
        removeVietnameseTones(l.properties.category).includes(searchKey),
    );

    const matches =
      exact.length > 0
        ? [...exact].sort(
            (a, b) =>
              (b.properties.isSponsored ? 1 : 0) -
              (a.properties.isSponsored ? 1 : 0),
          )
        : searchKey.length > 3
          ? AppState.allLocations
              .map((l) => ({
                ...l,
                fuzzyScore: getFuzzyDistance(
                  searchKey,
                  removeVietnameseTones(l.properties.name),
                ),
              }))
              .filter((l) => l.fuzzyScore <= 2)
              .sort((a, b) => {
                const sponsorDiff =
                  (b.properties.isSponsored ? 1 : 0) -
                  (a.properties.isSponsored ? 1 : 0);
                return sponsorDiff !== 0
                  ? sponsorDiff
                  : a.fuzzyScore - b.fuzzyScore;
              })
              .slice(0, 3)
          : [];

    if (matches.length > 0) {
      searchResults.innerHTML =
        exact.length === 0
          ? `<li style="font-size:12px; color:#ef4444; background:#fef2f2; pointer-events:none;">Có phải bạn muốn tìm:</li>`
          : "";
      searchResults.style.display = "block";
      matches.forEach((loc) => {
        const displayName = window.I18n
          ? window.I18n.pick(loc.properties, "name")
          : loc.properties.name;
        const displayCat = window.I18n
          ? window.I18n.categoryLabel(loc.properties.category)
          : loc.properties.category;
        const zoneTag = window.I18n && loc.properties.zone
          ? ` • ${window.I18n.zoneLabel(loc.properties.zone)}`
          : "";
        const li = document.createElement("li");
        li.innerHTML = `<i class="fa-solid fa-location-dot" style="color:#64748b;"></i> <div><span style="font-weight:600; display:block;">${escapeHTML(
          displayName,
        )}</span><span style="font-size: 11px; color:#64748b;">${escapeHTML(
          displayCat + zoneTag,
        )}</span></div>`;
        li.onclick = () => {
          AppState.map?.flyTo({ center: loc.geometry.coordinates, zoom: 15.5 });
          openLocationSidebar(loc);
          searchResults.style.display = "none";
          if (searchInput) searchInput.value = displayName;
        };
        searchResults.appendChild(li);
      });
    } else {
      searchResults.style.display = "none";
    }
  }

  searchInput?.addEventListener("input", (e) =>
    handleSearchInput(e.target.value),
  );

  document.addEventListener("click", (e) => {
    if (!e.target.closest("#search-container") && searchResults) {
      searchResults.style.display = "none";
    }
  });

  // 5. Tìm kiếm bằng giọng nói (Web Speech API)
  const SpeechRecognition =
    window.SpeechRecognition || window.webkitSpeechRecognition;
  if (SpeechRecognition && voiceBtn && searchInput) {
    const recognition = new SpeechRecognition();
    recognition.lang = "vi-VN";
    recognition.interimResults = false;
    let isListening = false;

    const resetVoiceUI = () => {
      isListening = false;
      voiceBtn.classList.remove("listening");
      searchInput.placeholder = "Tìm địa điểm...";
    };

    voiceBtn.onclick = () => {
      if (isListening) {
        recognition.abort();
        resetVoiceUI();
      } else {
        recognition.start();
      }
    };

    recognition.onstart = () => {
      isListening = true;
      voiceBtn.classList.add("listening");
      searchInput.placeholder = "Đang nghe...";
      searchInput.value = "";
    };
    recognition.onend = resetVoiceUI;
    recognition.onresult = (e) => {
      searchInput.value = e.results[0][0].transcript;
      handleSearchInput(searchInput.value);
      resetVoiceUI();
    };
    recognition.onerror = (e) => {
      resetVoiceUI();
      if (e.error !== "aborted" && window.Toast) {
        window.Toast.show(
          e.error === "not-allowed" ? "Cấp quyền Micro!" : "Không nghe rõ.",
          "error",
        );
      }
    };
  }
}
