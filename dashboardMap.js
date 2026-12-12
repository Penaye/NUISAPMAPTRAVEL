// ============================================================
// NUISAP MAP – DUAL-MODE COORDINATE PICKER (dashboardMap.js)
// Hỗ trợ dùng chung cho cả Modal Địa điểm (#location-modal)
// và Modal Đặc sản (#specialty-modal):
//   1. Chọn vị trí trực quan bằng Pin trên bản đồ (Click hoặc Kéo thả Pin)
//   2. Định vị đúng bằng Tọa độ (Nhập Lat/Lng, dán nhanh "lat, lng", hoặc GPS)
// ============================================================
(function () {
  "use strict";

  const DEFAULT_CENTER = [105.267768, 10.262644]; // Trung tâm Núi Sập [lng, lat]
  const MAP_STYLE =
    "https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json";

  function isValidLatLng(lat, lng) {
    return (
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      lat >= -90 &&
      lat <= 90 &&
      lng >= -180 &&
      lng <= 180
    );
  }

  function roundCoord(num) {
    return Number(Number(num).toFixed(6));
  }

  // Đọc số tọa độ đơn lẻ (chấp nhận cả dấu phẩy thập phân trên bàn phím Tiếng Việt: "10,2589")
  function parseSingleNumber(val) {
    const clean = String(val ?? "")
      .trim()
      .replace(/,/g, ".");
    if (!clean) return NaN;
    const n = Number(clean);
    return Number.isFinite(n) ? n : NaN;
  }

  // Tách chuỗi tọa độ kiểu Google Maps "10.258912, 105.268145" (tự đảo chiều nếu dán Lng, Lat ở VN)
  function parseCombinedCoords(raw) {
    const s = String(raw || "").trim();
    const m = s.match(
      /^(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)$/,
    );
    if (!m) return null;
    let first = parseFloat(m[1]);
    let second = parseFloat(m[2]);

    // Nếu người dùng dán ngược [Kinh độ ~105.x, Vĩ độ ~10.x], tự động sửa lại đúng [Lat, Lng]
    if (Math.abs(first) > 90 && Math.abs(first) <= 180 && Math.abs(second) <= 90) {
      const tmp = first;
      first = second;
      second = tmp;
    }

    if (!isValidLatLng(first, second)) return null;
    return { lat: roundCoord(first), lng: roundCoord(second) };
  }

  // Chuẩn hóa cặp tọa độ từ 2 ô input (hỗ trợ tự sửa nếu nhập ngược Lat/Lng)
  function normalizeCoordPair(rawLat, rawLng) {
    const sLat = String(rawLat ?? "").trim();
    const sLng = String(rawLng ?? "").trim();
    if (!sLat && !sLng) return { empty: true, ok: true, lat: null, lng: null };

    // Nếu người dùng dán cả cụm "10.2589, 105.2681" vào ô Lat
    const combinedInLat = parseCombinedCoords(sLat);
    if (combinedInLat && !sLng) {
      return { empty: false, ok: true, lat: combinedInLat.lat, lng: combinedInLat.lng, swapped: false };
    }

    let lat = parseSingleNumber(sLat);
    let lng = parseSingleNumber(sLng);
    let swapped = false;

    if (Math.abs(lat) > 90 && Math.abs(lat) <= 180 && Math.abs(lng) <= 90) {
      const tmp = lat;
      lat = lng;
      lng = tmp;
      swapped = true;
    }

    if (!isValidLatLng(lat, lng)) {
      return { empty: false, ok: false, lat: null, lng: null };
    }
    return {
      empty: false,
      ok: true,
      lat: roundCoord(lat),
      lng: roundCoord(lng),
      swapped,
    };
  }

  function createPickerController(cfg) {
    const ctrl = {
      map: null,
      marker: null,
      resizeObserver: null,
      mode: "pin", // "pin" | "coords"
      eventsBound: false,

      init() {
        this._bindUIEvents();
        this._ensureMap();
        this._scheduleResizes();
      },

      _scheduleResizes() {
        [30, 180, 400].forEach((ms) => {
          setTimeout(() => {
            if (this.map) this.map.resize();
          }, ms);
        });
      },

      _ensureMap() {
        const container = document.getElementById(cfg.mapContainerId);
        if (!container || typeof window.maplibregl === "undefined") return;

        if (!this.map) {
          this.map = new window.maplibregl.Map({
            container: cfg.mapContainerId,
            style: MAP_STYLE,
            center: DEFAULT_CENTER,
            zoom: 13.5,
          });

          this.map.addControl(
            new window.maplibregl.NavigationControl(),
            "top-right",
          );

          this.map.on("load", () => {
            this.map?.resize();
          });

          this.map.on("click", (e) => {
            const lat = roundCoord(e.lngLat.lat);
            const lng = roundCoord(e.lngLat.lng);
            this._writeInputs(lat, lng);
            this.setMarker(lng, lat, false);
            this._maybeReverseGeocode(lat, lng, false);
          });

          if (typeof ResizeObserver !== "undefined") {
            this.resizeObserver = new ResizeObserver(() => {
              this.map?.resize();
            });
            this.resizeObserver.observe(container);
          }
        } else {
          this.map.resize();
        }
      },

      _bindUIEvents() {
        if (this.eventsBound) return;
        const root = document.getElementById(cfg.wrapperId);
        if (!root) return;
        this.eventsBound = true;

        // 1. Chuyển đổi giữa 2 lựa chọn: "Ghim trên bản đồ" <-> "Định vị bằng tọa độ"
        root.querySelectorAll(".coord-mode-tab").forEach((tab) => {
          tab.addEventListener("click", () => {
            this.setMode(tab.dataset.mode || "pin");
          });
        });

        const latInput = document.getElementById(cfg.latInputId);
        const lngInput = document.getElementById(cfg.lngInputId);
        const quickPasteInput = document.getElementById(cfg.pasteInputId);

        const handleCombinedPaste = (text, e) => {
          const parsed = parseCombinedCoords(text);
          if (!parsed) return false;
          if (e) e.preventDefault();
          this._writeInputs(parsed.lat, parsed.lng);
          this.setMarker(parsed.lng, parsed.lat, true);
          window.Toast?.show(
            `Đã nhận tọa độ: ${parsed.lat}, ${parsed.lng}`,
            "success",
          );
          return true;
        };

        // 2. Khi gõ tay Vĩ độ / Kinh độ (hoặc gõ/dán cả cặp vào ô Lat) -> cập nhật Pin
        const syncFromInputs = () => {
          const rawLat = latInput?.value || "";
          const rawLng = lngInput?.value || "";
          const combined = parseCombinedCoords(rawLat);
          if (combined) {
            this._writeInputs(combined.lat, combined.lng);
            this.setMarker(combined.lng, combined.lat, true);
            return;
          }
          const check = normalizeCoordPair(rawLat, rawLng);
          if (!check.empty && check.ok) {
            if (check.swapped) {
              this._writeInputs(check.lat, check.lng);
            }
            this.setMarker(check.lng, check.lat, true);
            this._updateCoordPreviewBadge(check.lat, check.lng);
          } else {
            this._updateCoordPreviewBadge(null, null);
          }
        };

        latInput?.addEventListener("input", syncFromInputs);
        lngInput?.addEventListener("input", syncFromInputs);

        latInput?.addEventListener("paste", (e) => {
          const pasted = e.clipboardData?.getData("text") || "";
          handleCombinedPaste(pasted, e);
        });

        quickPasteInput?.addEventListener("input", (e) => {
          if (handleCombinedPaste(e.target.value, null)) {
            e.target.value = "";
          }
        });

        // 3. Nút Định vị GPS hiện tại của thiết bị
        document
          .getElementById(cfg.gpsBtnId)
          ?.addEventListener("click", () => this._locateByGPS());

        // 4. Nút lấy gợi ý địa chỉ từ tọa độ Pin (Đặc sản)
        if (cfg.reverseBtnId) {
          document
            .getElementById(cfg.reverseBtnId)
            ?.addEventListener("click", () => {
              const check = normalizeCoordPair(
                latInput?.value,
                lngInput?.value,
              );
              if (check.empty || !check.ok) {
                window.Toast?.show(
                  "Hãy ghim vị trí trên bản đồ hoặc nhập tọa độ hợp lệ trước!",
                  "info",
                );
                return;
              }
              this._maybeReverseGeocode(check.lat, check.lng, true);
            });
        }

        // 5. Nút xóa tọa độ
        if (cfg.clearBtnId) {
          document
            .getElementById(cfg.clearBtnId)
            ?.addEventListener("click", () => {
              if (latInput) latInput.value = "";
              if (lngInput) lngInput.value = "";
              if (this.marker) {
                this.marker.remove();
                this.marker = null;
              }
              this._updateCoordPreviewBadge(null, null);
            });
        }
      },

      setMode(mode) {
        this.mode = mode === "coords" ? "coords" : "pin";
        const root = document.getElementById(cfg.wrapperId);
        if (!root) return;

        root.querySelectorAll(".coord-mode-tab").forEach((btn) => {
          btn.classList.toggle("active", btn.dataset.mode === this.mode);
        });

        const mapPane = document.getElementById(cfg.mapPaneId);
        const coordsPane = document.getElementById(cfg.coordsPaneId);

        if (mapPane) {
          mapPane.style.display = this.mode === "pin" ? "block" : "none";
        }
        if (coordsPane) {
          coordsPane.style.display = this.mode === "coords" ? "block" : "none";
        }

        if (this.mode === "pin") {
          setTimeout(() => {
            this._ensureMap();
            this._scheduleResizes();
            const check = normalizeCoordPair(
              document.getElementById(cfg.latInputId)?.value,
              document.getElementById(cfg.lngInputId)?.value,
            );
            if (!check.empty && check.ok) {
              this.setMarker(check.lng, check.lat, true);
            }
          }, 40);
        }
      },

      _writeInputs(lat, lng) {
        const latInput = document.getElementById(cfg.latInputId);
        const lngInput = document.getElementById(cfg.lngInputId);
        if (latInput) latInput.value = lat;
        if (lngInput) lngInput.value = lng;
        this._updateCoordPreviewBadge(lat, lng);
      },

      _updateCoordPreviewBadge(lat, lng) {
        const statusEl = document.getElementById(cfg.statusBadgeId);
        if (!statusEl) return;
        if (isValidLatLng(lat, lng)) {
          statusEl.className = "coord-picked-status picked";
          statusEl.innerHTML = `<i class="fa-solid fa-circle-check"></i> Đã chọn tọa độ: <strong>${roundCoord(
            lat,
          )}, ${roundCoord(lng)}</strong>`;
        } else {
          statusEl.className = "coord-picked-status";
          statusEl.innerHTML = `<i class="fa-solid fa-location-crosshairs"></i> ${
            cfg.emptyStatusText || "Chưa chọn tọa độ vị trí"
          }`;
        }
      },

      setMarker(lng, lat, shouldFly = false) {
        const numLng = parseSingleNumber(lng);
        const numLat = parseSingleNumber(lat);
        if (!isValidLatLng(numLat, numLng)) return;

        this._updateCoordPreviewBadge(numLat, numLng);
        this._ensureMap();
        if (!this.map) return;

        if (!this.marker) {
          this.marker = new window.maplibregl.Marker({
            color: cfg.markerColor || "#ef4444",
            draggable: true,
          })
            .setLngLat([numLng, numLat])
            .addTo(this.map);

          this.marker.on("dragend", () => {
            const pos = this.marker.getLngLat();
            const rLat = roundCoord(pos.lat);
            const rLng = roundCoord(pos.lng);
            this._writeInputs(rLat, rLng);
            this._maybeReverseGeocode(rLat, rLng, false);
          });
        } else {
          this.marker.setLngLat([numLng, numLat]);
        }

        if (shouldFly) {
          this.map.flyTo({
            center: [numLng, numLat],
            zoom: Math.max(this.map.getZoom(), 15),
            speed: 1.3,
          });
        }
      },

      _locateByGPS() {
        if (!("geolocation" in navigator)) {
          window.Toast?.show(
            "Trình duyệt này không hỗ trợ định vị GPS.",
            "warning",
          );
          return;
        }
        const btn = document.getElementById(cfg.gpsBtnId);
        const oldHtml = btn ? btn.innerHTML : "";
        if (btn) {
          btn.disabled = true;
          btn.innerHTML =
            '<i class="fa-solid fa-spinner fa-spin"></i> Đang lấy tọa độ GPS...';
        }

        navigator.geolocation.getCurrentPosition(
          (pos) => {
            const lat = roundCoord(pos.coords.latitude);
            const lng = roundCoord(pos.coords.longitude);
            this._writeInputs(lat, lng);
            this.setMarker(lng, lat, true);
            this._maybeReverseGeocode(lat, lng, false);
            window.Toast?.show(
              `Đã định vị tọa độ thực tế: ${lat}, ${lng}`,
              "success",
            );
            if (btn) {
              btn.disabled = false;
              btn.innerHTML = oldHtml;
            }
          },
          (err) => {
            const msg =
              err.code === 1
                ? "Vui lòng cho phép quyền truy cập Vị trí (GPS) trên trình duyệt!"
                : "Không lấy được tín hiệu GPS lúc này, hãy nhập tọa độ hoặc ghim trên bản đồ.";
            window.Toast?.show(msg, "warning");
            if (btn) {
              btn.disabled = false;
              btn.innerHTML = oldHtml;
            }
          },
          { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 },
        );
      },

      async _maybeReverseGeocode(lat, lng, forceOverwrite = false) {
        if (!cfg.addressInputId || navigator.onLine === false) return;
        const addrInput = document.getElementById(cfg.addressInputId);
        if (!addrInput) return;
        if (!forceOverwrite && addrInput.value.trim() !== "") return;

        try {
          if (!window.supabaseClient?.functions) return;
          const { data, error } = await window.supabaseClient.functions.invoke(
            "api-proxy",
            {
              body: {
                action: "reverse-geocode",
                lat,
                lng,
                lang: "vi",
              },
            },
          );
          if (error) return;
          if (data && data.display_name) {
            addrInput.value = data.display_name;
            if (forceOverwrite) {
              window.Toast?.show(
                "Đã điền địa chỉ tương ứng từ tọa độ Pin!",
                "success",
              );
            }
          }
        } catch (_) {}
      },

      reset() {
        if (this.marker) {
          this.marker.remove();
          this.marker = null;
        }
        const quickPaste = document.getElementById(cfg.pasteInputId);
        if (quickPaste) quickPaste.value = "";
        this._updateCoordPreviewBadge(null, null);
        this.setMode("pin");
        if (this.map) {
          this._scheduleResizes();
          this.map.flyTo({ center: DEFAULT_CENTER, zoom: 13.5 });
        }
      },
    };

    return ctrl;
  }

  const locationPicker = createPickerController({
    wrapperId: "loc-coord-picker",
    mapPaneId: "loc-map-pane",
    coordsPaneId: "loc-coords-pane",
    mapContainerId: "mini-map",
    latInputId: "loc-lat",
    lngInputId: "loc-lng",
    pasteInputId: "loc-quick-paste-coords",
    gpsBtnId: "loc-btn-use-gps",
    statusBadgeId: "loc-coord-status",
    markerColor: "#ef4444",
    emptyStatusText: "Chưa chọn tọa độ địa điểm (*)",
  });

  const specialtyPicker = createPickerController({
    wrapperId: "spec-coord-picker",
    mapPaneId: "spec-map-pane",
    coordsPaneId: "spec-coords-pane",
    mapContainerId: "spec-mini-map",
    latInputId: "spec-lat",
    lngInputId: "spec-lng",
    pasteInputId: "spec-quick-paste-coords",
    gpsBtnId: "spec-btn-use-gps",
    reverseBtnId: "spec-btn-fill-address",
    clearBtnId: "spec-btn-clear-coords",
    addressInputId: "spec-address",
    statusBadgeId: "spec-coord-status",
    markerColor: "#d97706",
    emptyStatusText: "Chưa gắn tọa độ (tùy chọn để chỉ đường trên bản đồ)",
  });

  window.DashboardMap = {
    normalizeCoordPair,
    get miniMap() {
      return locationPicker.map;
    },
    get miniMarker() {
      return locationPicker.marker;
    },
    init() {
      locationPicker.init();
    },
    setMarker(lng, lat) {
      locationPicker.setMarker(lng, lat, true);
    },
    resetMap() {
      locationPicker.reset();
    },
    initSpecialtyPicker(initialLat = null, initialLng = null) {
      specialtyPicker.init();
      const check = normalizeCoordPair(initialLat, initialLng);
      if (!check.empty && check.ok) {
        specialtyPicker._writeInputs(check.lat, check.lng);
        setTimeout(() => {
          specialtyPicker.map?.resize();
          specialtyPicker.setMarker(check.lng, check.lat, true);
        }, 80);
      } else {
        specialtyPicker.reset();
      }
    },
  };
})();
