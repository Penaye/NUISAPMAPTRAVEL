// =============================================================
// ITINERARY MODULE v1.0 — Lộ trình & Chi phí nâng cấp
// =============================================================
// Public API: window.ItineraryModule
// Phụ thuộc: window.Phase2Engine, window.allLocations,
//             window.allPriceItemsCache, window.map (MapLibre),
//             window.drawMultiStopRoute, window.openLocationSidebar,
//             window.Toast, window.userLocation
// =============================================================
(function () {
  "use strict";

  // ── Helpers ──────────────────────────────────────────────
  const esc = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  const fmt = (v) =>
    window.Phase2Engine
      ? window.Phase2Engine.formatCurrency(v)
      : Number(v).toLocaleString("vi-VN");

  const haversineKm = (lat1, lon1, lat2, lon2) => {
    const R = 6371;
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(dLon / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  };

  // Tách khoảng giá [min, max] từ chuỗi price_range (VD: "85.000đ - 110.000đ / hộp")
  const parseSpecialtyPriceRange = (priceRange) => {
    const s = String(priceRange || "").toLowerCase();
    const nums = [];
    // Bắt số định dạng tiền Việt có dấu chấm/phẩy (85.000, 110,000)
    const fullMatches = s.match(/\d{1,3}(?:[.,]\d{3})+/g) || [];
    fullMatches.forEach((m) => {
      const n = Number(m.replace(/[.,]/g, ""));
      if (Number.isFinite(n) && n >= 1000) nums.push(n);
    });
    if (nums.length === 0) {
      const kMatches = [...s.matchAll(/(\d+(?:[.,]\d+)?)\s*k\b/g)];
      kMatches.forEach((m) => {
        const n = Math.round(parseFloat(m[1].replace(",", ".")) * 1000);
        if (Number.isFinite(n) && n >= 1000) nums.push(n);
      });
    }
    if (nums.length === 0) return { min: 0, max: 0, hasData: false };
    const min = Math.min(...nums);
    const max = Math.max(...nums);
    return { min, max, hasData: true };
  };

  // Phân loại per-person vs shared dựa trên unit (heuristic)
  const classifyPriceUnit = (unit) => {
    const u = String(unit || "").toLowerCase();
    if (/xe|phòng|bàn|mâm|nhóm|ca nô|thuyền|đò/.test(u)) return "shared";
    return "per_person"; // mặc định: per-person (an toàn)
  };

  // Tính chi phí cho một location với người & tier
  const computeLocationCost = (loc, people, tier) => {
    const prices = (window.allPriceItemsCache || []).filter(
      (p) => Number(p.location_id) === Number(loc.id),
    );
    if (!prices.length) return { min: 0, max: 0, hasData: false };

    let totalMin = 0;
    let totalMax = 0;
    prices.forEach((p) => {
      const pMin = Number(p.price_min) || 0;
      const pMax = Number(p.price_max) || pMin;
      const kind = classifyPriceUnit(p.unit);
      if (kind === "shared") {
        // Chi phí dùng chung: chia cho số người
        totalMin += pMin;
        totalMax += pMax;
      } else {
        // Chi phí per-person: nhân số người
        totalMin += pMin * people;
        totalMax += pMax * people;
      }
    });

    // Áp tier multiplier
    let minMult = 1,
      maxMult = 1;
    if (tier === "budget") {
      maxMult = 0.85;
    } else if (tier === "comfort") {
      minMult = 1.1;
      maxMult = 1.3;
    }

    return {
      min: Math.round(totalMin * minMult),
      max: Math.round(totalMax * maxMult),
      hasData: true,
      updatedAt: prices.reduce((latest, p) => {
        const d = p.updated_at || "";
        return d > latest ? d : latest;
      }, ""),
    };
  };

  // ── Wizard Step Metadata ──────────────────────────────────
  const STEP_TITLES = {
    1: "Đối tượng & Số người",
    2: "Thời gian & Khu vực",
    3: "Phương tiện & Nhu cầu",
    4: "Ưu tiên địa điểm",
    5: "Ngân sách dự kiến",
  };
  const TOTAL_STEPS = 5;

  const STORAGE_KEY = "nuisap_itinerary_draft";
  const DRAFT_TTL_MS = 24 * 60 * 60 * 1000; // 24h

  // ── Module State ──────────────────────────────────────────
  const ITI = {
    currentPlan: [],       // Array of enriched location objects from Phase2Engine
    people: 2,
    tier: "standard",      // 'budget' | 'standard' | 'comfort'
    currentStep: 1,
    activeBudgetPreset: "0", // '0' | '200000' | '500000' | '1000000' | 'custom'
    checkState: {},        // { [locId]: boolean }
    specialties: [],       // Danh sách đặc sản active (có tọa độ)
    selectedSpecialtyIds: {}, // { [specId]: boolean }
    lastBudgetResult: null,

    // ── Init ────────────────────────────────────────────────
    init() {
      this._bindWizardEvents();
      this._bindFormEvents();
      this._bindActionButtons();
      this._bindClearRoute();
      this._syncCompanionPeopleUI(false);
      this._updateSavedCountBadge();
      this._updateBudgetHint();
      this._goToStep(1, false);
      this._loadSpecialties();
      this._restoreDraftOrUrl();
    },

    async _loadSpecialties() {
      try {
        if (window.OfflineCache?.get) {
          const cached = await window.OfflineCache.get("specialties_public");
          if (cached?.data && Array.isArray(cached.data) && cached.data.length) {
            this.specialties = cached.data;
          }
        }
      } catch (_) {}

      if (window.supabaseClient && navigator.onLine !== false) {
        try {
          const { data } = await window.supabaseClient
            .from("specialties")
            .select("id, name, category, price_range, seller_name, address, lat, lng, is_featured, featured_until")
            .eq("is_active", true);
          if (Array.isArray(data) && data.length) {
            this.specialties = data;
            window.OfflineCache?.set?.("specialties_public", data).catch(() => {});
          }
        } catch (_) {}
      }

      if (this.currentPlan.length > 0) {
        this._renderNearbySpecialties();
      }
    },

    _getSelectedSpecialtiesCost() {
      let min = 0;
      let max = 0;
      const selected = [];
      (this.specialties || []).forEach((sp) => {
        if (!this.selectedSpecialtyIds[sp.id]) return;
        const pr = parseSpecialtyPriceRange(sp.price_range);
        min += pr.min;
        max += pr.max;
        selected.push({ ...sp, parsedPrice: pr });
      });
      return { min, max, count: selected.length, items: selected };
    },

    // ── Public API: applyPlan ────────────────────────────────
    applyPlan({ placeIds, people, tier, openModal = true } = {}) {
      const locs = window.allLocations || [];

      // Validate & filter IDs
      const valid = (placeIds || [])
        .map((id) => parseInt(id, 10))
        .filter((id) => !isNaN(id))
        .map((id) => locs.find((l) => Number(l.id) === id))
        .filter(Boolean);

      if (valid.length === 0) {
        window.Toast?.show("Không tìm thấy địa điểm hợp lệ trong dữ liệu.", "warning");
        return;
      }

      // Map locations to plan items (enriched format similar to Phase2Engine output)
      const startCoords = window.userLocation || [105.267768, 10.262644];
      let prevCoords = startCoords;
      const speedKmh = 28;

      this.currentPlan = valid.map((loc, i) => {
        const coords = loc.geometry.coordinates;
        const dist = haversineKm(prevCoords[1], prevCoords[0], coords[1], coords[0]);
        const travelMinutes = Math.max(2, Math.round((dist / speedKmh) * 60));
        prevCoords = coords;
        return {
          id: Number(loc.id),
          name: loc.properties.name,
          category: loc.properties.category,
          coordinates: coords,
          hasPriceData: (window.allPriceItemsCache || []).some(
            (p) => Number(p.location_id) === Number(loc.id),
          ),
          legDistanceKm: Number(dist.toFixed(2)),
          travelMinutes,
          stepOrder: i + 1,
          slotLabel: `Chặng ${i + 1}`,
          rawFeature: loc,
        };
      });

      if (people) this.people = Math.min(100, Math.max(1, parseInt(people) || 2));
      if (tier) this.tier = ["budget", "standard", "comfort"].includes(tier) ? tier : "standard";

      // Reset check state to all checked
      this.checkState = {};
      this.currentPlan.forEach((p) => (this.checkState[p.id] = true));

      // Open modal & render (chỉ tự mở khi người dùng bấm từ URL chia sẻ hoặc chatbot)
      if (openModal) {
        document.getElementById("itinerary-modal")?.classList.add("active");
        this._showResultView();
      }
      this._syncFormFromState();
      this._renderTimeline();
      this._renderNearbySpecialties();
      this._updateStickyBar();
      this._saveToLocalStorage();
    },

    // ── Compute & render (gọi Phase2Engine như cũ) ──────────
    async computeAndRender() {
      if (!window.Phase2Engine) {
        window.Toast?.show("Phase2Engine chưa tải. Vui lòng thử lại.", "error");
        return null;
      }

      // Ensure prices loaded
      if ((window.allPriceItemsCache || []).length === 0 && window.supabaseClient) {
        const { data } = await window.supabaseClient.from("price_items").select("*");
        window.allPriceItemsCache = data || [];
      }

      const prefs = Array.from(document.querySelectorAll(".iti-pref:checked")).map(
        (cb) => cb.value,
      );
      if (prefs.length === 0) {
        window.Toast?.show("Vui lòng chọn ít nhất 1 loại địa điểm!", "info");
        return null;
      }

      const people = parseInt(document.getElementById("bg-people")?.value) || this.people || 2;
      const days = document.getElementById("bg-days")?.value || "1";
      const mealsPerDay = parseInt(document.getElementById("bg-meals")?.value) || 2;
      const needStay = document.getElementById("bg-stay")?.value === "true";
      const maxBudget = parseFloat(document.getElementById("bg-max-budget")?.value) || 0;
      const companion = document.querySelector('input[name="iti_companion"]:checked')?.value || "couple";
      const vehicle = document.querySelector('input[name="iti_vehicle"]:checked')?.value || "driving";
      const discoveryMode =
        document.querySelector('input[name="iti_discovery_mode"]:checked')?.value || "saved";
      const prioritizeBookmarks = discoveryMode === "saved";
      const zoneScope = document.getElementById("bg-zone-scope")?.value || "all";
      const conditionType = document.getElementById("bg-condition")?.value || "normal";
      const startPoint = window.userLocation || [105.267768, 10.262644];

      const params = {
        people,
        days: parseFloat(days),
        mealsPerDay,
        needStay,
        maxBudget,
        preferences: prefs,
        companion,
        vehicle,
        conditionType,
        zoneScope,
        userLocation: startPoint,
        discoveryMode,
        prioritizeBookmarks,
        bookmarkedIds: window.userBookmarkedIds || [],
      };

      const result = window.Phase2Engine.calculateTripBudget(
        params,
        window.allLocations,
        window.allPriceItemsCache,
      );

      // Sync state from result
      this.people = people;
      this.currentPlan = result.recommendedLocations || [];
      this.checkState = {};
      this.currentPlan.forEach((p) => (this.checkState[p.id] = true));

      // Sync tier from active preset
      const activeChip = document.querySelector(".budget-preset-chip.active");
      const perPerson = Number(activeChip?.dataset?.perPerson || 0);
      if (perPerson === 0) this.tier = "standard";
      else if (perPerson <= 200000) this.tier = "budget";
      else if (perPerson >= 1000000) this.tier = "comfort";
      else this.tier = "standard";

      // Show breakdown at top + timeline + specialties in result view
      this._renderBreakdownSummary(result);
      this._renderTimeline();
      this._renderNearbySpecialties();
      this._updateStickyBar();
      this._saveToLocalStorage();
      this._showResultView();

      // Show clear-route button, hide initially
      const clearBtn = document.getElementById("btn-clear-route");
      if (clearBtn) clearBtn.style.display = "none";

      return result;
    },

    // ── Render vertical timeline ─────────────────────────────
    _renderTimeline() {
      const container = document.getElementById("iti-timeline-container");
      if (!container) return;
      container.innerHTML = "";

      if (this.currentPlan.length === 0) {
        container.innerHTML =
          "<p style='color:#64748b;font-size:13px;text-align:center;padding:16px 0'>Chưa có lộ trình phù hợp. Bạn hãy thử điều chỉnh lại câu trả lời nhé!</p>";
        return;
      }

      this.currentPlan.forEach((stop, idx) => {
        const isChecked = this.checkState[stop.id] !== false;
        const cost = computeLocationCost(stop.rawFeature || { id: stop.id }, this.people, this.tier);
        const costText = cost.hasData
          ? `${fmt(Math.round(cost.min / this.people))} – ${fmt(Math.round(cost.max / this.people))}đ/người`
          : "Chưa niêm yết giá";
        const updatedLabel = cost.hasData && cost.updatedAt
          ? `Cập nhật: ${cost.updatedAt.slice(0, 10)}`
          : "";

        // Leg info (khoảng cách + thời gian đến điểm này từ điểm trước)
        const legHtml =
          idx > 0
            ? `<div class="iti-leg-connector">
                <span class="iti-leg-line"></span>
                <span class="iti-leg-info">
                  <i class="fa-solid fa-route" aria-hidden="true"></i>
                  ${stop.legDistanceKm ?? 0} km &nbsp;•&nbsp;
                  <i class="fa-solid fa-clock" aria-hidden="true"></i>
                  ~${stop.travelMinutes ?? 2} phút
                </span>
                <span class="iti-leg-line"></span>
               </div>`
            : "";

        // Alternatives button (chỉ hiện nếu có alternatives)
        const altCount = this._countAlternatives(stop);
        const altBtn = altCount > 0
          ? `<button type="button" class="iti-swap-btn" data-idx="${idx}" title="Đổi điểm khác">
               <i class="fa-solid fa-shuffle" aria-hidden="true"></i> Đổi điểm
             </button>`
          : "";

        const card = document.createElement("div");
        card.className = `iti-timeline-card${isChecked ? "" : " unchecked"}`;
        card.dataset.idx = idx;
        card.innerHTML = `
          ${legHtml}
          <div class="iti-card-inner">
            <label class="iti-card-check" title="Bật/tắt điểm này">
              <input type="checkbox" class="iti-stop-check" data-id="${stop.id}" ${isChecked ? "checked" : ""}>
              <span class="iti-check-dot">${idx + 1}</span>
            </label>
            <div class="iti-card-body" data-idx="${idx}">
              <div class="iti-card-slot">${esc(stop.slotLabel || "")}</div>
              <div class="iti-card-name">${esc(stop.name)}</div>
              <div class="iti-card-meta">
                <span class="iti-cat-pill">${esc(stop.category)}</span>
                <span class="iti-cost-pill ${cost.hasData ? "" : "no-data"}">${costText}</span>
                ${updatedLabel ? `<span class="iti-updated-label">${esc(updatedLabel)}</span>` : ""}
              </div>
            </div>
            <div class="iti-card-actions">
              ${altBtn}
              <button type="button" class="iti-fly-btn" data-idx="${idx}" title="Xem trên bản đồ">
                <i class="fa-solid fa-map-pin" aria-hidden="true"></i>
              </button>
            </div>
          </div>`;
        container.appendChild(card);
      });

      this._bindTimelineEvents(container);
    },

    _bindTimelineEvents(container) {
      // Fly-to buttons
      container.querySelectorAll(".iti-fly-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const idx = parseInt(btn.dataset.idx, 10);
          this._flyToStop(idx);
        });
      });

      // Card body click (also fly to)
      container.querySelectorAll(".iti-card-body").forEach((body) => {
        body.addEventListener("click", () => {
          const idx = parseInt(body.dataset.idx, 10);
          this._flyToStop(idx);
        });
      });

      // Checkbox toggle
      container.querySelectorAll(".iti-stop-check").forEach((cb) => {
        cb.addEventListener("change", () => {
          const id = parseInt(cb.dataset.id, 10);
          this.checkState[id] = cb.checked;
          const card = cb.closest(".iti-timeline-card");
          card?.classList.toggle("unchecked", !cb.checked);
          this._updateStickyBar();
          this._saveToLocalStorage();
        });
      });

      // Swap buttons
      container.querySelectorAll(".iti-swap-btn").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          const idx = parseInt(btn.dataset.idx, 10);
          this._openSwapDropdown(btn, idx);
        });
      });
    },

    _flyToStop(idx) {
      const stop = this.currentPlan[idx];
      if (!stop) return;
      const m = window.map;
      if (!m) return;
      // Close modal on mobile
      if (window.innerWidth <= 768) {
        document.getElementById("itinerary-modal")?.classList.remove("active");
      }
      const coords = stop.coordinates;
      if (!coords || isNaN(coords[0]) || isNaN(coords[1])) return;
      m.flyTo({ center: coords, zoom: 15.5, speed: 1.2, padding: { right: 400 } });
      const loc = stop.rawFeature || window.allLocations?.find((l) => Number(l.id) === stop.id);
      if (loc && typeof window.openLocationSidebar === "function") {
        window.openLocationSidebar(loc);
      }
    },

    _countAlternatives(stop) {
      return (window.allLocations || []).filter(
        (l) =>
          l.properties.category === stop.category &&
          Number(l.id) !== Number(stop.id) &&
          !this.currentPlan.some((p) => Number(p.id) === Number(l.id)),
      ).length;
    },

    // ── Swap dropdown ────────────────────────────────────────
    _openSwapDropdown(triggerBtn, idx) {
      // Remove existing dropdown
      document.querySelector(".iti-swap-dropdown")?.remove();

      const stop = this.currentPlan[idx];
      if (!stop) return;

      // Find candidates: same category, not already in plan, sorted by distance
      const coords = stop.coordinates;
      const candidates = (window.allLocations || [])
        .filter(
          (l) =>
            l.properties.category === stop.category &&
            Number(l.id) !== Number(stop.id) &&
            !this.currentPlan.some((p) => Number(p.id) === Number(l.id)),
        )
        .map((l) => {
          const c = l.geometry.coordinates;
          const dist = haversineKm(coords[1], coords[0], c[1], c[0]);
          return { loc: l, dist };
        })
        .sort((a, b) => a.dist - b.dist)
        .slice(0, 5);

      if (candidates.length === 0) {
        window.Toast?.show("Không còn địa điểm cùng loại để đổi.", "info");
        return;
      }

      const dropdown = document.createElement("div");
      dropdown.className = "iti-swap-dropdown";
      dropdown.innerHTML = `
        <div class="iti-swap-title"><i class="fa-solid fa-shuffle"></i> Chọn điểm thay thế</div>
        ${candidates
          .map(
            ({ loc, dist }) => `
          <button type="button" class="iti-swap-option" data-id="${loc.id}">
            <span class="iti-swap-name">${esc(loc.properties.name)}</span>
            <span class="iti-swap-dist">${dist.toFixed(1)} km</span>
          </button>`,
          )
          .join("")}`;

      // Position dropdown relative to trigger
      triggerBtn.style.position = "relative";
      triggerBtn.appendChild(dropdown);

      dropdown.querySelectorAll(".iti-swap-option").forEach((opt) => {
        opt.addEventListener("click", () => {
          const newId = parseInt(opt.dataset.id, 10);
          this._swapLocation(idx, newId);
          dropdown.remove();
        });
      });

      // Close on outside click
      const closeDropdown = (e) => {
        if (!dropdown.contains(e.target) && e.target !== triggerBtn) {
          dropdown.remove();
          document.removeEventListener("click", closeDropdown);
        }
      };
      setTimeout(() => document.addEventListener("click", closeDropdown), 0);
    },

    _swapLocation(idx, newLocId) {
      const newLoc = window.allLocations?.find((l) => Number(l.id) === newLocId);
      if (!newLoc || idx < 0 || idx >= this.currentPlan.length) return;

      const prevCoords =
        idx === 0
          ? (window.userLocation || [105.267768, 10.262644])
          : this.currentPlan[idx - 1].coordinates;
      const coords = newLoc.geometry.coordinates;
      const dist = haversineKm(prevCoords[1], prevCoords[0], coords[1], coords[0]);
      const speedKmh = 28;

      // Replace in plan
      const old = this.currentPlan[idx];
      delete this.checkState[old.id];
      this.currentPlan[idx] = {
        id: newLocId,
        name: newLoc.properties.name,
        category: newLoc.properties.category,
        coordinates: coords,
        hasPriceData: (window.allPriceItemsCache || []).some(
          (p) => Number(p.location_id) === newLocId,
        ),
        legDistanceKm: Number(dist.toFixed(2)),
        travelMinutes: Math.max(2, Math.round((dist / speedKmh) * 60)),
        stepOrder: idx + 1,
        slotLabel: old.slotLabel,
        rawFeature: newLoc,
      };
      this.checkState[newLocId] = true;

      // Recalculate leg from this point to next
      if (idx + 1 < this.currentPlan.length) {
        const next = this.currentPlan[idx + 1];
        const d2 = haversineKm(coords[1], coords[0], next.coordinates[1], next.coordinates[0]);
        next.legDistanceKm = Number(d2.toFixed(2));
        next.travelMinutes = Math.max(2, Math.round((d2 / speedKmh) * 60));
      }

      this._renderTimeline();
      this._renderNearbySpecialties();
      this._updateStickyBar();
      this._saveToLocalStorage();
    },

    // ── Reoptimize (Nearest Neighbor) ────────────────────────
    reoptimize() {
      if (this.currentPlan.length < 2) {
        window.Toast?.show("Cần ít nhất 2 điểm để tối ưu thứ tự.", "info");
        return;
      }

      const start = window.userLocation || [105.267768, 10.262644];
      const unvisited = [...this.currentPlan];
      const ordered = [];
      let cur = start;
      const speedKmh = 28;

      while (unvisited.length > 0) {
        let best = null;
        let bestDist = Infinity;
        unvisited.forEach((stop) => {
          const coords = stop.coordinates;
          const d = haversineKm(cur[1], cur[0], coords[1], coords[0]);
          if (d < bestDist) {
            bestDist = d;
            best = stop;
          }
        });
        if (!best) break;
        const idx2 = unvisited.indexOf(best);
        unvisited.splice(idx2, 1);
        const travelMinutes = Math.max(2, Math.round((bestDist / speedKmh) * 60));
        ordered.push({ ...best, legDistanceKm: Number(bestDist.toFixed(2)), travelMinutes });
        cur = best.coordinates;
      }

      // Renumber
      ordered.forEach((s, i) => (s.stepOrder = i + 1));
      this.currentPlan = ordered;
      this._renderTimeline();
      this._renderNearbySpecialties();
      this._updateStickyBar();
      window.Toast?.show("Đã tối ưu thứ tự điểm đến!", "success");
    },

    // ── Sticky bar update ────────────────────────────────────
    _updateStickyBar() {
      const bar = document.getElementById("iti-sticky-bar");
      if (!bar) return;

      const checkedStops = this.currentPlan.filter(
        (s) => this.checkState[s.id] !== false,
      );

      let totalMin = 0;
      let totalMax = 0;
      checkedStops.forEach((stop) => {
        const cost = computeLocationCost(
          stop.rawFeature || { id: stop.id },
          this.people,
          this.tier,
        );
        totalMin += cost.min;
        totalMax += cost.max;
      });

      const specCost = this._getSelectedSpecialtiesCost();
      totalMin += specCost.min;
      totalMax += specCost.max;

      const perPersonMin = checkedStops.length > 0 ? Math.round(totalMin / this.people) : 0;
      const perPersonMax = checkedStops.length > 0 ? Math.round(totalMax / this.people) : 0;

      const totalEl = bar.querySelector("#iti-sticky-total");
      if (totalEl) {
        totalEl.textContent =
          checkedStops.length > 0
            ? `${fmt(perPersonMin)} – ${fmt(perPersonMax)} đ/người`
            : "Chọn điểm để tính";
      }

      const countEl = bar.querySelector("#iti-sticky-count");
      if (countEl) {
        countEl.textContent =
          specCost.count > 0
            ? `${checkedStops.length} điểm + ${specCost.count} quà`
            : `${checkedStops.length} điểm`;
      }

      // Cập nhật cả hộp tổng dự toán phía trên nếu đang hiển thị
      this._syncSummaryTotalsWithSpecialties();

      // Show/hide bar
      bar.classList.toggle("visible", this.currentPlan.length > 0);
    },

    _syncSummaryTotalsWithSpecialties() {
      const result = this.lastBudgetResult;
      if (!result) return;
      const specCost = this._getSelectedSpecialtiesCost();
      const grandMin = (Number(result.totalMin) || 0) + specCost.min;
      const grandMax = (Number(result.totalMax) || 0) + specCost.max;
      const people = Math.max(1, Number(result.people) || this.people || 1);
      const perMin = Math.round(grandMin / people);
      const perMax = Math.round(grandMax / people);

      const rangeEl = document.getElementById("iti-summary-total-range");
      if (rangeEl) rangeEl.textContent = `${fmt(grandMin)} – ${fmt(grandMax)} VNĐ`;

      const perEl = document.getElementById("iti-summary-per-person");
      if (perEl) perEl.textContent = `${fmt(perMin)} – ${fmt(perMax)} đ/người`;

      const specRow = document.getElementById("iti-breakdown-spec-row");
      if (specRow) {
        if (specCost.count > 0) {
          specRow.style.display = "flex";
          const detailEl = specRow.querySelector(".iti-spec-breakdown-detail");
          const valEl = specRow.querySelector(".iti-spec-breakdown-val");
          if (detailEl) {
            detailEl.textContent = specCost.items.map((x) => x.name).join(", ");
          }
          if (valEl) {
            valEl.textContent =
              specCost.max > 0
                ? `${fmt(specCost.min)} – ${fmt(specCost.max)} đ`
                : "Theo giá quầy";
          }
        } else {
          specRow.style.display = "none";
        }
      }
    },

    _renderNearbySpecialties() {
      const box = document.getElementById("iti-specialties-suggestions");
      if (!box) return;

      const checkedStops = this.currentPlan.filter(
        (s) => this.checkState[s.id] !== false && Array.isArray(s.coordinates),
      );
      const lastStop = checkedStops[checkedStops.length - 1] || this.currentPlan[this.currentPlan.length - 1];
      if (!lastStop || !Array.isArray(lastStop.coordinates)) {
        box.innerHTML = "";
        return;
      }

      const [endLng, endLat] = lastStop.coordinates;
      const candidates = (this.specialties || [])
        .filter((sp) => {
          const lat = parseFloat(sp.lat);
          const lng = parseFloat(sp.lng);
          return Number.isFinite(lat) && Number.isFinite(lng);
        })
        .map((sp) => {
          const distKm = haversineKm(endLat, endLng, parseFloat(sp.lat), parseFloat(sp.lng));
          const isFeat =
            sp.is_featured === true &&
            (!sp.featured_until || new Date(sp.featured_until).getTime() >= Date.now());
          // Ưu tiên nhẹ 0.3km cho đặc sản nổi bật khi khoảng cách xấp xỉ nhau
          const score = distKm - (isFeat ? 0.3 : 0);
          return { ...sp, distKm, isFeat, score };
        })
        .sort((a, b) => a.score - b.score)
        .slice(0, 2);

      if (candidates.length === 0) {
        box.innerHTML = "";
        return;
      }

      box.innerHTML = `
        <div style="margin-top:14px;padding:12px;border-radius:12px;background:#fffbeb;border:1px solid #fde68a;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
            <strong style="font-size:13px;color:#92400e;">
              <i class="fa-solid fa-gift"></i> Gợi ý mua đặc sản gần điểm kết thúc (${esc(lastStop.name)})
            </strong>
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;">
            ${candidates
              .map((sp) => {
                const checked = this.selectedSpecialtyIds[sp.id] ? "checked" : "";
                const distText =
                  sp.distKm < 1
                    ? `${Math.round(sp.distKm * 1000)} m`
                    : `${sp.distKm.toFixed(1)} km`;
                return `
                  <label style="display:flex;align-items:flex-start;gap:10px;padding:8px 10px;background:#ffffff;border:1px solid #fef3c7;border-radius:10px;cursor:pointer;">
                    <input type="checkbox" class="iti-spec-checkbox" data-spec-id="${esc(sp.id)}" ${checked} style="margin-top:3px;accent-color:#d97706;width:16px;height:16px;" />
                    <div style="flex:1;min-width:0;">
                      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;">
                        <span style="font-weight:700;font-size:13px;color:#1e293b;">${esc(sp.name)}</span>
                        <span style="font-size:11px;font-weight:600;color:#b45309;background:#fef3c7;padding:2px 7px;border-radius:999px;">
                          Cách ${distText}
                        </span>
                      </div>
                      <div style="font-size:12px;color:#475569;margin-top:2px;">
                        <i class="fa-solid fa-tag" style="color:#d97706;"></i> ${esc(sp.price_range || "Liên hệ")}
                        ${sp.seller_name ? ` • ${esc(sp.seller_name)}` : ""}
                      </div>
                      <a href="specialties.html?spec=${encodeURIComponent(sp.id)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;margin-top:4px;font-size:11px;color:#0052cc;font-weight:600;text-decoration:none;">
                        Xem chi tiết đặc sản <i class="fa-solid fa-arrow-up-right-from-square" style="font-size:10px;"></i>
                      </a>
                    </div>
                  </label>
                `;
              })
              .join("")}
          </div>
          <div style="font-size:11px;color:#92400e;margin-top:8px;">
            <i class="fa-solid fa-circle-info"></i> Tick chọn để cộng trực tiếp vào tổng dự toán chi phí chuyến đi.
          </div>
        </div>
      `;

      box.querySelectorAll(".iti-spec-checkbox").forEach((cb) => {
        cb.addEventListener("change", (e) => {
          const specId = e.currentTarget.getAttribute("data-spec-id");
          if (!specId) return;
          this.selectedSpecialtyIds[specId] = e.currentTarget.checked;
          this._updateStickyBar();
        });
      });
    },

    // ── Render legacy breakdown summary (giữ tương thích) ────
    _renderBreakdownSummary(result) {
      const resContainer = document.getElementById("budget-result-container");
      if (!resContainer || !result) return;
      this.lastBudgetResult = result;
      resContainer.style.display = "block";

      const budgetCheckHtml =
        result.withinUserBudget === null
          ? ""
          : result.withinUserBudget
            ? `<div class="budget-budget-check ok"><i class="fa-solid fa-circle-check"></i> Phù hợp với ngân sách dự kiến</div>`
            : `<div class="budget-budget-check over"><i class="fa-solid fa-circle-exclamation"></i> Vượt ngân sách dự kiến</div>`;

      const breakdownHtml = result.breakdown
        .map(
          (b) => `
        <div class="budget-breakdown-item">
          <div>
            <strong style="color:#1e293b;">${esc(b.category)}</strong>
            <span style="display:block;font-size:11px;color:${b.hasData ? "#64748b" : "#d97706"};">${esc(b.detail)}</span>
          </div>
          <div style="font-weight:700;color:#0052cc;white-space:nowrap;">
            ${b.hasData ? `${fmt(b.min)} – ${fmt(b.max)} đ` : "Chưa có dữ liệu"}
          </div>
        </div>`,
        )
        .join("");

      const dayLabel =
        result.days < 0.5
          ? "2 Tiếng"
          : result.days === 0.5
            ? "Nửa ngày"
            : `${result.days} Ngày`;

      resContainer.innerHTML = `
        <div class="budget-summary-box">
          <div class="budget-range-title">Dự toán tổng (${result.people} người • ${dayLabel})</div>
          <div id="iti-summary-total-range" class="budget-range-value">${fmt(result.totalMin)} – ${fmt(result.totalMax)} VNĐ</div>
          <div style="font-size:12px;color:#047857;">
            Trung bình: <strong id="iti-summary-per-person">${fmt(result.perPersonMin)} – ${fmt(result.perPersonMax)} đ/người</strong>
          </div>
          ${budgetCheckHtml}
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin:10px 0 4px;">
          <button type="button" id="btn-iti-reoptimize" class="iti-action-mini-btn">
            <i class="fa-solid fa-wand-sparkles"></i> Tối ưu thứ tự
          </button>
          <button type="button" id="btn-iti-view-route" class="iti-action-mini-btn success">
            <i class="fa-solid fa-map-location-dot"></i> Xem tuyến bản đồ
          </button>
          <button type="button" id="btn-iti-gmaps" class="iti-action-mini-btn">
            <i class="fa-brands fa-google"></i> Chỉ đường Google Maps
          </button>
          <button type="button" id="btn-iti-share" class="iti-action-mini-btn">
            <i class="fa-solid fa-share-nodes"></i> Chia sẻ
          </button>
          <button type="button" id="btn-iti-copy" class="iti-action-mini-btn">
            <i class="fa-solid fa-copy"></i> Copy
          </button>
        </div>
        <h4 style="font-size:13px;margin:12px 0 6px;color:#1e293b;">Chi tiết các khoản:</h4>
        <div style="background:#fff;border:1px solid #e2e8f0;border-radius:8px;padding:8px 12px;margin-bottom:12px;">
          ${breakdownHtml}
          <div id="iti-breakdown-spec-row" class="budget-breakdown-item" style="display:none;border-top:1px dashed #fde68a;margin-top:6px;padding-top:6px;">
            <div>
              <strong style="color:#92400e;">🎁 Quà đặc sản đã chọn</strong>
              <span class="iti-spec-breakdown-detail" style="display:block;font-size:11px;color:#b45309;"></span>
            </div>
            <div class="iti-spec-breakdown-val" style="font-weight:700;color:#d97706;white-space:nowrap;"></div>
          </div>
        </div>
        ${result.missingDataNotes.length > 0 ? `
        <div style="background:#fffbeb;border:1px solid #fde68a;border-radius:8px;padding:10px 12px;font-size:12px;color:#92400e;margin-bottom:12px;">
          <strong><i class="fa-solid fa-circle-info"></i> Lưu ý dữ liệu:</strong>
          <ul style="margin:6px 0 0 18px;padding:0;">
            ${result.missingDataNotes.map((n) => `<li>${esc(n)}</li>`).join("")}
          </ul>
        </div>` : ""}
        <h4 style="font-size:13px;margin:10px 0 6px;color:#1e293b;">
          Lộ trình điểm dừng (${result.recommendedLocations.length} điểm):
        </h4>`;

      this._bindResultActions();
      this._syncSummaryTotalsWithSpecialties();
    },

    _bindResultActions() {
      document.getElementById("btn-iti-reoptimize")?.addEventListener("click", () => {
        this.reoptimize();
      });

      document.getElementById("btn-iti-view-route")?.addEventListener("click", async () => {
        await this._drawRouteOnMap();
      });

      document.getElementById("btn-iti-gmaps")?.addEventListener("click", () => {
        this._openGoogleMapsDirections();
      });

      document.getElementById("btn-iti-share")?.addEventListener("click", () => {
        this._shareUrl();
      });

      document.getElementById("btn-iti-copy")?.addEventListener("click", () => {
        this._copyShareText();
      });
    },

    // ── Vẽ tuyến đường trên map ──────────────────────────────
    async _drawRouteOnMap() {
      if (this.currentPlan.length === 0) {
        window.Toast?.show("Chưa có lộ trình để vẽ.", "info");
        return;
      }
      const checked = this.currentPlan.filter((s) => this.checkState[s.id] !== false);
      if (checked.length < 2) {
        window.Toast?.show("Cần ít nhất 2 điểm đã chọn để vẽ tuyến.", "info");
        return;
      }

      const start = window.userLocation || [105.267768, 10.262644];
      const coords = [start, ...checked.map((s) => s.coordinates)];

      // Xóa markers cũ
      (window.itineraryMarkers || []).forEach((m) => m.remove());
      window.itineraryMarkers = [];

      // Thêm markers mới
      checked.forEach((stop, i) => {
        const el = document.createElement("div");
        el.className = "itinerary-marker";
        el.innerText = i + 1;
        const marker = new maplibregl.Marker({ element: el })
          .setLngLat(stop.coordinates)
          .addTo(window.map);
        el.addEventListener("click", () => {
          const loc =
            stop.rawFeature ||
            window.allLocations?.find((l) => Number(l.id) === Number(stop.id));
          if (loc && typeof window.openLocationSidebar === "function")
            window.openLocationSidebar(loc);
        });
        window.itineraryMarkers.push(marker);
      });

      const vehicle = document.querySelector('input[name="iti_vehicle"]:checked')?.value || "driving";
      await window.drawMultiStopRoute(coords, vehicle);

      document.getElementById("itinerary-modal")?.classList.remove("active");
      const clearBtn = document.getElementById("btn-clear-route");
      if (clearBtn) clearBtn.style.display = "inline-flex";
      window.Toast?.show(
        `Đã vẽ lộ trình ${checked.length} điểm dừng lên bản đồ!`,
        "success",
      );
    },

    // ── Google Maps deep-link ────────────────────────────────
    _openGoogleMapsDirections() {
      const checked = this.currentPlan.filter((s) => this.checkState[s.id] !== false);
      if (checked.length === 0) {
        window.Toast?.show("Chưa có điểm nào được chọn.", "info");
        return;
      }
      const dest = checked[checked.length - 1].coordinates;
      const waypts = checked
        .slice(0, -1)
        .map((s) => `${s.coordinates[1]},${s.coordinates[0]}`)
        .join("|");
      let url = `https://www.google.com/maps/dir/?api=1&destination=${dest[1]},${dest[0]}`;
      if (waypts) url += `&waypoints=${encodeURIComponent(waypts)}`;
      window.open(url, "_blank", "noopener,noreferrer");
    },

    // ── Share URL ────────────────────────────────────────────
    _shareUrl() {
      if (this.currentPlan.length === 0) {
        window.Toast?.show("Chưa có lộ trình để chia sẻ.", "info");
        return;
      }
      const ids = this.currentPlan.map((s) => s.id).join(",");
      const url = `${location.origin}${location.pathname}?plan=${ids}&people=${this.people}&tier=${this.tier}`;
      this._copyToClipboard(url, "Đã copy link chia sẻ!");
    },

    // ── Copy share text ──────────────────────────────────────
    _copyShareText() {
      if (this.currentPlan.length === 0) {
        window.Toast?.show("Chưa có lộ trình để copy.", "info");
        return;
      }
      const checked = this.currentPlan.filter((s) => this.checkState[s.id] !== false);
      let lines = [`📍 Lộ trình Núi Sập – Thoại Sơn (${this.people} người):`];
      checked.forEach((stop, i) => {
        const cost = computeLocationCost(
          stop.rawFeature || { id: stop.id },
          this.people,
          this.tier,
        );
        const costStr = cost.hasData
          ? `~${fmt(Math.round(cost.min / this.people))}đ/người`
          : "Chưa rõ giá";
        lines.push(`  ${i + 1}. ${stop.slotLabel || `Chặng ${i + 1}`} — ${stop.name} (${costStr})`);
        if (i < checked.length - 1 && stop.legDistanceKm) {
          lines.push(`     ↓ ${stop.legDistanceKm} km • ~${stop.travelMinutes} phút`);
        }
      });
      let totalMin = 0;
      let totalMax = 0;
      checked.forEach((s) => {
        const c = computeLocationCost(s.rawFeature || { id: s.id }, this.people, this.tier);
        totalMin += c.min;
        totalMax += c.max;
      });
      const pMin = Math.round(totalMin / this.people);
      const pMax = Math.round(totalMax / this.people);
      lines.push(`💰 Dự kiến: ${fmt(pMin)} – ${fmt(pMax)} đ/người`);
      lines.push(`🔗 ${location.origin}${location.pathname}?plan=${this.currentPlan.map((s) => s.id).join(",")}&people=${this.people}&tier=${this.tier}`);
      this._copyToClipboard(lines.join("\n"), "Đã copy tóm tắt lộ trình!");
    },

    _copyToClipboard(text, successMsg) {
      if (navigator.clipboard) {
        navigator.clipboard.writeText(text).then(() => {
          window.Toast?.show(successMsg || "Đã copy!", "success");
        }).catch(() => {
          this._fallbackCopy(text, successMsg);
        });
      } else {
        this._fallbackCopy(text, successMsg);
      }
    },

    _fallbackCopy(text, successMsg) {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.cssText = "position:fixed;opacity:0;top:0;left:0;";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
        window.Toast?.show(successMsg || "Đã copy!", "success");
      } catch {
        window.Toast?.show("Không thể tự động copy. Hãy copy thủ công.", "warning");
      }
      ta.remove();
    },

    // ── LocalStorage ─────────────────────────────────────────
    _saveToLocalStorage() {
      try {
        const draft = {
          placeIds: this.currentPlan.map((s) => s.id),
          people: this.people,
          tier: this.tier,
          checkState: this.checkState,
          timestamp: Date.now(),
        };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(draft));
      } catch (e) {
        console.warn("Itinerary: không thể lưu draft", e);
      }
    },

    _loadFromLocalStorage() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return null;
        const draft = JSON.parse(raw);
        if (Date.now() - draft.timestamp > DRAFT_TTL_MS) {
          localStorage.removeItem(STORAGE_KEY);
          return null;
        }
        return draft;
      } catch {
        return null;
      }
    },

    _restoreDraftOrUrl() {
      // 1. Thử restore từ URL params (ưu tiên hơn localStorage)
      const params = new URLSearchParams(location.search);
      const planParam = params.get("plan");
      if (planParam) {
        const ids = planParam
          .split(",")
          .map((x) => parseInt(x.trim(), 10))
          .filter((n) => !isNaN(n) && n > 0);
        const people = Math.min(100, Math.max(1, parseInt(params.get("people") || "2", 10)));
        const tier = ["budget", "standard", "comfort"].includes(params.get("tier"))
          ? params.get("tier")
          : "standard";
        if (ids.length > 0) {
          // Defer until allLocations is loaded
          const tryApply = () => {
            if ((window.allLocations || []).length > 0) {
              this.applyPlan({ placeIds: ids, people, tier });
            } else {
              setTimeout(tryApply, 500);
            }
          };
          tryApply();
          return;
        }
      }

      // 2. Restore from localStorage (nếu có draft < 24h)
      const draft = this._loadFromLocalStorage();
      if (draft && draft.placeIds?.length > 0) {
        const tryRestore = () => {
          if ((window.allLocations || []).length > 0) {
            this.applyPlan({
              placeIds: draft.placeIds,
              people: draft.people,
              tier: draft.tier,
              openModal: false, // Khôi phục âm thầm, không tự mở che bản đồ lúc tải trang
            });
            if (draft.checkState) this.checkState = draft.checkState;
            this._renderTimeline();
            this._updateStickyBar();
          } else {
            setTimeout(tryRestore, 500);
          }
        };
        tryRestore();
      }
    },

    // ── Wizard Navigation (Câu 1 -> Câu 5 -> Kết quả) ───────
    _bindWizardEvents() {
      document.getElementById("iti-btn-prev")?.addEventListener("click", () => {
        this._goToStep(this.currentStep - 1, true);
      });

      document.getElementById("iti-btn-next")?.addEventListener("click", () => {
        if (!this._validateStep(this.currentStep)) return;
        this._goToStep(this.currentStep + 1, true);
      });

      document.querySelectorAll(".iti-step-dot").forEach((dot) => {
        dot.addEventListener("click", () => {
          const targetStep = parseInt(dot.dataset.gotoStep, 10);
          if (isNaN(targetStep)) return;
          if (targetStep > this.currentStep && !this._validateStep(this.currentStep)) return;
          this._goToStep(targetStep, true);
        });
      });

      document.getElementById("iti-btn-edit-answers")?.addEventListener("click", () => {
        this._showWizardView(1);
      });
    },

    _validateStep(step) {
      if (step === 3) {
        const prefs = document.querySelectorAll(".iti-pref:checked");
        if (prefs.length === 0) {
          window.Toast?.show("Vui lòng chọn ít nhất 1 loại địa điểm!", "info");
          return false;
        }
      }
      return true;
    },

    _goToStep(step, scrollTop = true) {
      const clamped = Math.min(TOTAL_STEPS, Math.max(1, parseInt(step, 10) || 1));
      this.currentStep = clamped;

      document.querySelectorAll(".iti-wizard-step").forEach((sec) => {
        sec.classList.toggle("active", Number(sec.dataset.step) === clamped);
      });

      const badge = document.getElementById("iti-step-badge");
      if (badge) badge.textContent = `Câu ${clamped} / ${TOTAL_STEPS}`;

      const title = document.getElementById("iti-step-title");
      if (title) title.textContent = STEP_TITLES[clamped] || "";

      const fill = document.getElementById("iti-progress-fill");
      if (fill) fill.style.width = `${Math.round((clamped / TOTAL_STEPS) * 100)}%`;

      document.querySelectorAll(".iti-step-dot").forEach((dot) => {
        const s = Number(dot.dataset.gotoStep);
        dot.classList.toggle("active", s === clamped);
        dot.classList.toggle("completed", s < clamped);
      });

      const prevBtn = document.getElementById("iti-btn-prev");
      const nextBtn = document.getElementById("iti-btn-next");
      const submitBtn = document.getElementById("btn-calc-budget");

      if (prevBtn) prevBtn.style.visibility = clamped === 1 ? "hidden" : "visible";
      if (nextBtn) nextBtn.style.display = clamped < TOTAL_STEPS ? "flex" : "none";
      if (submitBtn) submitBtn.style.display = clamped === TOTAL_STEPS ? "flex" : "none";

      if (clamped === 4) {
        this._updateSavedCountBadge();
      }
      if (clamped === 5) {
        this._syncBudgetWithPeople();
        this._updateBudgetHint();
      }

      if (scrollTop) {
        const body = document.getElementById("iti-modal-scroll-body");
        if (body) body.scrollTo({ top: 0, behavior: "smooth" });
      }
    },

    _showWizardView(step = 1) {
      const wiz = document.getElementById("iti-wizard-view");
      const res = document.getElementById("iti-result-view");
      if (wiz) wiz.style.display = "block";
      if (res) res.style.display = "none";
      this._goToStep(step, true);
    },

    _showResultView() {
      const wiz = document.getElementById("iti-wizard-view");
      const res = document.getElementById("iti-result-view");
      if (wiz) wiz.style.display = "none";
      if (res) res.style.display = "block";
      const body = document.getElementById("iti-modal-scroll-body");
      if (body) body.scrollTo({ top: 0, behavior: "smooth" });
    },

    // ── Câu 1: Đồng bộ số người theo đối tượng ──────────────
    _syncCompanionPeopleUI(userTriggered = true) {
      const comp =
        document.querySelector('input[name="iti_companion"]:checked')?.value || "couple";
      const customWrap = document.getElementById("iti-people-custom-wrap");
      const autoNote = document.getElementById("iti-people-auto-note");
      const autoCount = document.getElementById("iti-people-auto-count");
      const inp = document.getElementById("bg-people");

      if (comp === "solo") {
        this.people = 1;
        if (inp) inp.value = 1;
        if (customWrap) customWrap.style.display = "none";
        if (autoNote) autoNote.style.display = "flex";
        if (autoCount) autoCount.textContent = "1 người";
      } else if (comp === "couple") {
        this.people = 2;
        if (inp) inp.value = 2;
        if (customWrap) customWrap.style.display = "none";
        if (autoNote) autoNote.style.display = "flex";
        if (autoCount) autoCount.textContent = "2 người";
      } else {
        // Nhóm bạn hoặc Gia đình: mở tùy chọn số người
        if (userTriggered && this.people <= 2) {
          this.people = 4;
        }
        if (inp) inp.value = this.people;
        if (customWrap) customWrap.style.display = "block";
        if (autoNote) autoNote.style.display = "none";
      }

      this._syncBudgetWithPeople();
      this._updateBudgetHint();
      this._updateStickyBar();
    },

    // ── Câu 4: Cập nhật số lượng điểm đã lưu ────────────────
    _updateSavedCountBadge() {
      const badge = document.getElementById("iti-saved-count-badge");
      if (!badge) return;
      const count = Array.isArray(window.userBookmarkedIds)
        ? window.userBookmarkedIds.length
        : 0;
      badge.textContent =
        count > 0
          ? `Bạn hiện có ${count} địa điểm đã lưu`
          : "Chưa có địa điểm đã lưu (hệ thống sẽ chọn điểm nổi bật gần bạn)";
    },

    // ── Câu 5: Đồng bộ ngân sách theo số người & gợi ý ──────
    _syncBudgetWithPeople() {
      const label = document.getElementById("iti-budget-people-label");
      if (label) label.textContent = `${this.people} người`;

      const preset = this.activeBudgetPreset;
      const inp = document.getElementById("bg-max-budget");
      if (!inp) return;

      if (preset && preset !== "0" && preset !== "custom") {
        const perPerson = Number(preset);
        if (perPerson > 0) {
          inp.value = perPerson * this.people;
        }
      }
    },

    _updateBudgetHint() {
      const hint = document.getElementById("iti-budget-formatted-hint");
      const inp = document.getElementById("bg-max-budget");
      if (!hint || !inp) return;
      const val = Number(inp.value) || 0;
      if (val <= 0) {
        hint.textContent =
          "Không giới hạn ngân sách — hiển thị toàn bộ địa điểm phù hợp.";
      } else {
        const perPerson = Math.round(val / Math.max(1, this.people));
        hint.textContent = `Tổng ngân sách cả đoàn: ${fmt(val)} VNĐ (~${fmt(perPerson)} đ/người)`;
      }
    },

    // ── Form event bindings ──────────────────────────────────
    _bindFormEvents() {
      // Câu 1: Companion radio -> tự động gán 1 / 2 hoặc hiện stepper
      document.querySelectorAll('input[name="iti_companion"]').forEach((radio) => {
        radio.addEventListener("change", () => {
          this._syncCompanionPeopleUI(true);
        });
      });

      // People stepper (dùng cho Nhóm bạn / Gia đình)
      document.getElementById("bg-people-minus")?.addEventListener("click", () => {
        const inp = document.getElementById("bg-people");
        if (!inp) return;
        const v = Math.max(1, parseInt(inp.value || "2", 10) - 1);
        inp.value = v;
        this.people = v;
        this._syncBudgetWithPeople();
        this._updateBudgetHint();
        this._updateStickyBar();
      });
      document.getElementById("bg-people-plus")?.addEventListener("click", () => {
        const inp = document.getElementById("bg-people");
        if (!inp) return;
        const v = Math.min(100, parseInt(inp.value || "2", 10) + 1);
        inp.value = v;
        this.people = v;
        this._syncBudgetWithPeople();
        this._updateBudgetHint();
        this._updateStickyBar();
      });
      document.getElementById("bg-people")?.addEventListener("change", (e) => {
        const v = Math.min(100, Math.max(1, parseInt(e.target.value, 10) || 2));
        e.target.value = v;
        this.people = v;
        this._syncBudgetWithPeople();
        this._updateBudgetHint();
        this._updateStickyBar();
      });

      // Câu 2: Duration radio -> đồng bộ #bg-days & gợi ý lưu trú nếu >= 2 ngày
      document.querySelectorAll('input[name="iti_days_opt"]').forEach((radio) => {
        radio.addEventListener("change", () => {
          const hiddenDays = document.getElementById("bg-days");
          if (hiddenDays) hiddenDays.value = radio.value;
          const daysNum = parseFloat(radio.value) || 1;
          const stayEl = document.getElementById("bg-stay");
          const prefStay = document.getElementById("iti-pref-stay");
          if (daysNum >= 2) {
            if (stayEl) stayEl.value = "true";
            if (prefStay) prefStay.checked = true;
          } else {
            if (stayEl) stayEl.value = "false";
          }
        });
      });

      // Câu 5: Budget preset chips -> tự điền số tiền hoặc chọn Tùy chỉnh
      document.querySelectorAll(".budget-preset-chip").forEach((chip) => {
        chip.addEventListener("click", () => {
          document.querySelectorAll(".budget-preset-chip").forEach((c) => c.classList.remove("active"));
          chip.classList.add("active");
          const presetVal = chip.dataset.perPerson || "0";
          this.activeBudgetPreset = presetVal;
          const inp = document.getElementById("bg-max-budget");

          if (presetVal === "custom") {
            if (inp) {
              inp.focus();
              inp.select();
            }
            this._updateBudgetHint();
            return;
          }

          const perPerson = Number(presetVal || 0);
          if (inp) {
            inp.value = perPerson > 0 ? perPerson * this.people : "";
          }
          if (perPerson === 0) this.tier = "standard";
          else if (perPerson <= 200000) this.tier = "budget";
          else if (perPerson >= 1000000) this.tier = "comfort";
          else this.tier = "standard";

          this._updateBudgetHint();
          this._updateStickyBar();
        });
      });

      // Người dùng tự nhập số tiền trực tiếp -> tự chuyển sang chip Tùy chỉnh / Không giới hạn
      document.getElementById("bg-max-budget")?.addEventListener("input", (e) => {
        const val = Number(e.target.value) || 0;
        const targetPreset = val > 0 ? "custom" : "0";
        this.activeBudgetPreset = targetPreset;
        document.querySelectorAll(".budget-preset-chip").forEach((c) => {
          c.classList.toggle("active", c.dataset.perPerson === targetPreset);
        });
        if (val > 0) {
          const perPerson = val / Math.max(1, this.people);
          if (perPerson <= 250000) this.tier = "budget";
          else if (perPerson >= 900000) this.tier = "comfort";
          else this.tier = "standard";
        } else {
          this.tier = "standard";
        }
        this._updateBudgetHint();
        this._updateStickyBar();
      });

      // Tier quick-select in sticky bar
      document.querySelectorAll(".iti-tier-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          document.querySelectorAll(".iti-tier-btn").forEach((b) => b.classList.remove("active"));
          btn.classList.add("active");
          this.tier = btn.dataset.tier || "standard";
          this._updateStickyBar();
          this._renderTimeline(); // re-render với giá mới
        });
      });
    },

    _bindActionButtons() {
      // "Lập kế hoạch & tính chi phí"
      document.getElementById("btn-calc-budget")?.addEventListener("click", async () => {
        const btn = document.getElementById("btn-calc-budget");
        if (btn) {
          btn.disabled = true;
          btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Đang tính...';
        }
        try {
          await this.computeAndRender();
        } finally {
          if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<i class="fa-solid fa-wand-magic-sparkles"></i> Lập Kế Hoạch & Tính Chi Phí';
          }
        }
      });

      // "Vẽ lộ trình" (legacy btn-generate-route)
      document.getElementById("btn-generate-route")?.addEventListener("click", async () => {
        const btn = document.getElementById("btn-generate-route");
        if (btn) {
          btn.disabled = true;
          btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Đang vẽ...';
        }
        try {
          if (this.currentPlan.length === 0) await this.computeAndRender();
          await this._drawRouteOnMap();
        } finally {
          if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<i class="fa-solid fa-map-location-dot"></i> Vẽ Lộ Trình Lên Bản Đồ';
          }
        }
      });
    },

    _bindClearRoute() {
      document.getElementById("btn-clear-route")?.addEventListener("click", () => {
        (window.itineraryMarkers || []).forEach((m) => m.remove());
        window.itineraryMarkers = [];
        const src = window.map?.getSource?.("route-src");
        if (src)
          src.setData({
            type: "Feature",
            properties: {},
            geometry: { type: "LineString", coordinates: [] },
          });
        document.getElementById("btn-clear-route").style.display = "none";
        window.Toast?.show("Đã xóa lộ trình trên bản đồ.", "info");
      });
    },

    // ── Sync form từ trạng thái (khi applyPlan từ chatbot) ──
    _syncFormFromState() {
      const peopleEl = document.getElementById("bg-people");
      if (peopleEl) peopleEl.value = this.people;

      const compVal =
        this.people === 1 ? "solo" : this.people === 2 ? "couple" : "friends";
      const compRadio = document.querySelector(
        `input[name="iti_companion"][value="${compVal}"]`,
      );
      if (compRadio) compRadio.checked = true;
      this._syncCompanionPeopleUI(false);

      // Sync tier buttons
      document.querySelectorAll(".iti-tier-btn").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.tier === this.tier);
      });
    },
  };

  // ── Public export ──────────────────────────────────────────
  window.ItineraryModule = ITI;

  // Auto-init khi DOM sẵn sàng
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => ITI.init());
  } else {
    ITI.init();
  }
})();
