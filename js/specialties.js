// ============================================================
// NUISAP MAP – ĐẶC SẢN THOẠI SƠN, AN GIANG (js/specialties.js)
// Hoạt động trên:
//   1. specialties.html: Trang danh sách, lọc, chi tiết & đếm View/Click RPC.
//   2. index.html: Nhận yêu cầu "Chỉ đường" từ specialties.html và focus bản đồ.
// ============================================================
(function () {
  "use strict";
  if (window.SpecialtiesModule) return;

  const FOCUS_STORAGE_KEY = "nuisap_specialty_focus";

  const FALLBACK_IMG =
    "data:image/svg+xml;charset=UTF-8," +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="260" viewBox="0 0 400 260">
        <rect width="400" height="260" fill="#fef3c7"/>
        <circle cx="200" cy="108" r="40" fill="#fde68a"/>
        <text x="200" y="122" text-anchor="middle" font-size="36">🌾</text>
        <text x="200" y="182" text-anchor="middle" font-family="sans-serif" font-size="16" font-weight="700" fill="#92400e">Đặc sản Thoại Sơn</text>
      </svg>`,
    );

  const CATEGORY_LABELS = {
    "qua-bieu": "Quà biếu",
    "an-vat": "Ăn vặt",
    "nong-san": "Nông sản",
    khac: "Khác",
  };

  const escapeHTML = (str) =>
    String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  const removeTones = (str) =>
    String(str || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/gi, "d")
      .toLowerCase()
      .trim();

  // Chỉ chấp nhận http:// hoặc https:// cho ảnh
  function sanitizeImageUrl(url) {
    const raw = String(url || "").trim();
    if (!raw) return FALLBACK_IMG;
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        return parsed.href;
      }
    } catch (_) {}
    return FALLBACK_IMG;
  }

  // Chỉ chấp nhận http://, https:// hoặc tel: cho link liên hệ / mua hàng
  function sanitizeContactUrl(url) {
    const raw = String(url || "").trim();
    if (!raw) return "";
    if (/^tel:[+\d\s().-]{3,25}$/i.test(raw)) {
      return raw.replace(/\s+/g, "");
    }
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        return parsed.href;
      }
    } catch (_) {}
    return "";
  }

  // Kiểm tra mục đang được ghim hợp lệ: is_featured === true && (featured_until === null || >= now)
  function isValidFeatured(item) {
    if (!item || item.is_featured !== true) return false;
    if (
      item.featured_until === null ||
      item.featured_until === undefined ||
      item.featured_until === ""
    ) {
      return true;
    }
    const expiry = new Date(item.featured_until).getTime();
    if (Number.isNaN(expiry)) return false;
    return expiry >= Date.now();
  }

  // Đưa mục đang ghim hợp lệ lên đầu; còn lại xếp theo created_at mới nhất
  function sortSpecialties(list) {
    return [...list].sort((a, b) => {
      const featA = isValidFeatured(a) ? 1 : 0;
      const featB = isValidFeatured(b) ? 1 : 0;
      if (featA !== featB) return featB - featA;
      const timeA = new Date(a.created_at || 0).getTime() || 0;
      const timeB = new Date(b.created_at || 0).getTime() || 0;
      return timeB - timeA;
    });
  }

  const SpecialtiesModule = {
    items: [],
    loaded: false,
    loading: false,
    loadError: null,
    deepLinkHandled: false,
    selectedCategory: "all",
    selectedZone: "all",
    searchQuery: "",
    activeItem: null,
    mapMarker: null,
    el: {},

    init() {
      // Trường hợp 1: Đang ở trang độc lập specialties.html
      if (document.getElementById("specialties-page-root")) {
        this._initStandalonePage();
        return;
      }

      // Trường hợp 2: Đang ở trang bản đồ index.html -> kiểm tra yêu cầu "Chỉ đường" từ specialties.html
      if (document.getElementById("map")) {
        this._consumeMapFocusRequest();
      }
    },

    // ========================================================
    // 1. LOGIC TRANG ĐỘC LẬP (specialties.html)
    // ========================================================
    _initStandalonePage() {
      this.el = {
        searchInput: document.getElementById("spec-search-input"),
        clearSearch: document.getElementById("spec-clear-search"),
        cats: document.getElementById("spec-cats"),
        zoneSelect: document.getElementById("spec-zone-select"),
        meta: document.getElementById("spec-result-meta"),
        list: document.getElementById("spec-list"),
        modal: document.getElementById("spec-detail-modal"),
        modalDialog: document.getElementById("spec-modal-dialog"),
        modalClose: document.getElementById("spec-modal-close"),
        detailContent: document.getElementById("spec-detail-content"),
      };

      this._bindPageEvents();
      this.fetchSpecialties();

      // Tự động render lại theo ngôn ngữ mới (VI / EN)
      window.I18n?.onChange?.(() => {
        this._renderList();
        if (this.activeItem && this.el.modal?.classList.contains("open")) {
          this.openDetail(this.activeItem);
        }
      });

      // Tự động đồng bộ lại danh sách đặc sản khi thiết bị có mạng trở lại
      window.OfflineCache?.onReconnect?.(() => {
        this.fetchSpecialties(true);
      });
    },

    _bindPageEvents() {
      this.el.searchInput?.addEventListener("input", () => {
        this.searchQuery = this.el.searchInput.value;
        this.el.clearSearch?.classList.toggle("visible", Boolean(this.searchQuery.trim()));
        this._renderList();
      });

      this.el.clearSearch?.addEventListener("click", () => {
        this.el.searchInput.value = "";
        this.searchQuery = "";
        this.el.clearSearch.classList.remove("visible");
        this._renderList();
        this.el.searchInput.focus();
      });

      this.el.cats?.addEventListener("click", (e) => {
        const chip = e.target.closest(".spec-cat-chip");
        if (!chip) return;
        this.selectedCategory = chip.dataset.cat || "all";
        this.el.cats
          .querySelectorAll(".spec-cat-chip")
          .forEach((b) => b.classList.toggle("active", b === chip));
        this._renderList();
      });

      this.el.zoneSelect?.addEventListener("change", (e) => {
        this.selectedZone = e.target.value || "all";
        this._renderList();
      });

      this.el.modalClose?.addEventListener("click", () => this.closeDetail());
      this.el.modal?.addEventListener("click", (e) => {
        if (e.target === this.el.modal) this.closeDetail();
      });

      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && this.el.modal?.classList.contains("open")) {
          this.closeDetail();
        }
      });

      // Vuốt xuống để đóng Bottom Sheet chi tiết trên điện thoại
      let touchStartY = 0;
      let canSwipe = false;
      this.el.modalDialog?.addEventListener(
        "touchstart",
        (e) => {
          touchStartY = e.changedTouches[0].screenY;
          canSwipe = (this.el.detailContent?.scrollTop || 0) <= 0;
        },
        { passive: true },
      );
      this.el.modalDialog?.addEventListener(
        "touchend",
        (e) => {
          if (canSwipe && e.changedTouches[0].screenY - touchStartY > 95) {
            this.closeDetail();
          }
        },
        { passive: true },
      );
    },

    async fetchSpecialties(force = false) {
      if (this.loading) return;
      if (this.loaded && !force) return;

      const db = window.supabaseClient;
      this.loading = true;
      this.loadError = null;
      this._renderLoading();

      const fetchFromSupabase = async () => {
        if (!db) throw new Error("SUPABASE_UNINITIALIZED");
        const { data, error } = await db
          .from("specialties")
          .select("*")
          .eq("is_active", true)
          .order("created_at", { ascending: false });
        if (error) throw error;
        return Array.isArray(data) ? data : [];
      };

      try {
        const result = window.OfflineCache
          ? await window.OfflineCache.fetchWithCache(
              "specialties_public",
              fetchFromSupabase,
            )
          : { data: await fetchFromSupabase(), fromCache: false };

        this.items = Array.isArray(result.data) ? result.data : [];
        this.loaded = true;
      } catch (err) {
        console.warn("[Specialties] Lỗi tải dữ liệu:", err);
        this.loadError =
          navigator.onLine === false
            ? "Bạn đang ngoại tuyến và chưa có dữ liệu đặc sản được lưu trước đó. Vui lòng kết nối mạng lần đầu để tải dữ liệu."
            : "Chưa thể tải danh sách đặc sản lúc này. Vui lòng thử lại sau.";
      } finally {
        this.loading = false;
        this._renderList();
        if (this.loaded && !this.deepLinkHandled) {
          this.deepLinkHandled = true;
          this._handleInitialSpecialtyDeepLink();
        }
      }
    },

    _renderLoading() {
      if (!this.el.list) return;
      if (this.el.meta) this.el.meta.textContent = "Đang tải danh sách đặc sản...";
      this.el.list.innerHTML = Array.from({ length: 4 })
        .map(
          () => `
        <div class="spec-card" style="pointer-events:none;">
          <div class="skeleton spec-card-media"></div>
          <div class="spec-card-info" style="gap:9px;">
            <div class="skeleton" style="height:17px;width:76%;"></div>
            <div class="skeleton" style="height:14px;width:48%;"></div>
            <div class="skeleton" style="height:12px;width:64%;"></div>
          </div>
        </div>`,
        )
        .join("");
    },

    _inferZone(item) {
      if (item.zone && ["ho_ong_thoai", "truc_lam", "trung_tam"].includes(item.zone)) {
        return item.zone;
      }
      const txt = `${item.name || ""} ${item.address || ""}`.toLowerCase();
      if (txt.includes("trúc lâm") || txt.includes("truc lam")) return "truc_lam";
      if (
        txt.includes("mộng mơ") ||
        txt.includes("nguyễn huệ") ||
        txt.includes("chợ núi sập")
      ) {
        return "trung_tam";
      }
      return "ho_ong_thoai";
    },

    _getFilteredSortedItems() {
      const q = removeTones(this.searchQuery);
      const filtered = this.items.filter((item) => {
        if (item.is_active === false) return false;
        if (this.selectedCategory !== "all" && item.category !== this.selectedCategory) {
          return false;
        }
        if (this.selectedZone !== "all" && this._inferZone(item) !== this.selectedZone) {
          return false;
        }
        if (!q) return true;
        const hay = removeTones(
          `${item.name || ""} ${item.name_en || ""} ${item.seller_name || ""} ${item.address || ""}`,
        );
        return hay.includes(q);
      });
      return sortSpecialties(filtered);
    },

    _renderList() {
      if (!this.el.list) return;

      if (this.loadError) {
        if (this.el.meta) this.el.meta.textContent = "";
        this.el.list.innerHTML = `
          <div class="spec-state-box">
            <i class="fa-solid fa-cloud-bolt"></i>
            <div>${escapeHTML(this.loadError)}</div>
            <button type="button" class="spec-retry-btn" id="spec-btn-retry">
              <i class="fa-solid fa-rotate-right"></i> Thử tải lại
            </button>
          </div>`;
        this.el.list
          .querySelector("#spec-btn-retry")
          ?.addEventListener("click", () => this.fetchSpecialties(true));
        return;
      }

      const list = this._getFilteredSortedItems();
      if (this.el.meta) {
        this.el.meta.textContent =
          list.length > 0 ? `Hiển thị ${list.length} đặc sản địa phương` : "";
      }

      if (list.length === 0) {
        this.el.list.innerHTML = `
          <div class="spec-state-box">
            <i class="fa-solid fa-box-open"></i>
            <div>${
              this.items.length === 0
                ? "Hiện chưa có đặc sản nào được đăng tải."
                : "Không tìm thấy đặc sản phù hợp với bộ lọc của bạn."
            }</div>
          </div>`;
        return;
      }

      this.el.list.innerHTML = "";
      list.forEach((item) => {
        const featured = isValidFeatured(item);
        const card = document.createElement("article");
        card.className = `spec-card ${featured ? "is-featured" : ""}`;
        card.dataset.specId = String(item.id || "");
        card.tabIndex = 0;
        card.setAttribute("role", "button");

        const media = document.createElement("div");
        media.className = "spec-card-media";

        const img = document.createElement("img");
        img.className = "spec-card-thumb";
        img.src = sanitizeImageUrl(item.image_url);
        img.alt = item.name || "Đặc sản Thoại Sơn";
        img.loading = "lazy";
        img.onerror = function () {
          this.onerror = null;
          this.src = FALLBACK_IMG;
        };
        media.appendChild(img);

        const displayName = window.I18n ? window.I18n.pick(item, "name") : item.name;
        const displayPrice = window.I18n
          ? window.I18n.pick(item, "price_range")
          : item.price_range;
        const zoneName = window.I18n
          ? window.I18n.zoneLabel(this._inferZone(item))
          : "";

        if (featured) {
          const badge = document.createElement("span");
          badge.className = "spec-featured-badge";
          badge.innerHTML = `<i class="fa-solid fa-star" aria-hidden="true"></i> ${
            window.I18n && window.I18n.getLang() === "en" ? "Featured" : "Nổi bật"
          }`;
          media.appendChild(badge);
        }

        const info = document.createElement("div");
        info.className = "spec-card-info";
        info.innerHTML = `
          <h3 class="spec-card-title">${escapeHTML(displayName)}</h3>
          <div class="spec-card-price">${escapeHTML(displayPrice)}</div>
          <div class="spec-card-seller">
            <i class="fa-solid fa-store" aria-hidden="true"></i>
            <span>${escapeHTML(item.seller_name)}${zoneName ? ` • ${escapeHTML(zoneName)}` : ""}</span>
          </div>
        `;

        card.appendChild(media);
        card.appendChild(info);

        const open = () => this.openDetail(item);
        card.addEventListener("click", open);
        card.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            open();
          }
        });

        this.el.list.appendChild(card);
      });
    },

    openDetail(item) {
      if (!item || !this.el.modal || !this.el.detailContent) return;
      this.activeItem = item;

      // Đếm lượt xem an toàn: mỗi phiên trình duyệt chỉ cộng 1 lần cho mỗi đặc sản
      this._trackViewOnce(item.id);

      // Đồng bộ tham số ?spec=<id> lên thanh địa chỉ
      try {
        if (item.id) {
          const url = new URL(window.location.href);
          url.searchParams.set("spec", String(item.id));
          window.history.replaceState({}, "", url.pathname + url.search + url.hash);
        }
      } catch (_) {}

      const featured = isValidFeatured(item);
      const isEn = window.I18n && window.I18n.getLang() === "en";
      const catLabel = window.I18n
        ? window.I18n.categoryLabel(item.category)
        : CATEGORY_LABELS[item.category] || "Đặc sản";
      const zoneLabel = window.I18n
        ? window.I18n.zoneLabel(this._inferZone(item))
        : "";
      const displayName = window.I18n ? window.I18n.pick(item, "name") : item.name;
      const displayPrice = window.I18n
        ? window.I18n.pick(item, "price_range")
        : item.price_range;
      const displayDesc = window.I18n
        ? window.I18n.pick(item, "description")
        : item.description;
      const safeContact = sanitizeContactUrl(item.contact_link);

      this.el.detailContent.innerHTML = `
        <div class="spec-detail-hero">
          <img id="spec-detail-img" alt="${escapeHTML(displayName)}" />
        </div>

        <div class="spec-detail-badges">
          <span class="spec-cat-tag">
            <i class="fa-solid fa-tag" aria-hidden="true"></i>
            ${escapeHTML(catLabel)}
          </span>
          ${
            zoneLabel
              ? `<span class="spec-cat-tag" style="background:#eff6ff;color:#1d4ed8;"><i class="fa-solid fa-location-dot" aria-hidden="true"></i> ${escapeHTML(zoneLabel)}</span>`
              : ""
          }
          ${
            featured
              ? `<span class="spec-featured-badge"><i class="fa-solid fa-star" aria-hidden="true"></i> ${isEn ? "Featured" : "Nổi bật"}</span>`
              : ""
          }
        </div>

        <h2 class="spec-detail-name">${escapeHTML(displayName)}</h2>

        <div class="spec-detail-price-box">
          <span class="spec-detail-price-label">${isEn ? "Reference Price" : "Giá tham khảo"}</span>
          <span class="spec-detail-price-val">${escapeHTML(displayPrice)}</span>
        </div>

        ${
          displayDesc
            ? `<div class="spec-detail-card">
                <p class="spec-detail-desc">${escapeHTML(displayDesc)}</p>
              </div>`
            : ""
        }

        <div class="spec-detail-card">
          <div class="spec-meta-row">
            <i class="fa-solid fa-store" aria-hidden="true"></i>
            <div><strong>${isEn ? "Seller:" : "Cơ sở bán:"}</strong> ${escapeHTML(item.seller_name)}</div>
          </div>
          <div class="spec-meta-row">
            <i class="fa-solid fa-location-dot" aria-hidden="true"></i>
            <div><strong>${isEn ? "Address:" : "Địa chỉ:"}</strong> ${escapeHTML(item.address)}</div>
          </div>
        </div>

        <div class="spec-detail-actions">
          <button type="button" class="spec-action-btn spec-btn-route" id="spec-btn-directions">
            <i class="fa-solid fa-diamond-turn-right" aria-hidden="true"></i>
            ${isEn ? "Directions" : "Chỉ đường"}
          </button>
          ${
            safeContact
              ? `<a class="spec-action-btn spec-btn-buy" id="spec-btn-contact" href="${escapeHTML(
                  safeContact,
                )}" target="_blank" rel="noopener noreferrer">
                  <i class="fa-solid fa-bag-shopping" aria-hidden="true"></i>
                  ${isEn ? "Contact / Buy" : "Liên hệ / Mua ngay"}
                </a>`
              : ""
          }
          <button type="button" class="spec-action-btn spec-btn-copy" id="spec-btn-copy-link">
            <i class="fa-solid fa-link" aria-hidden="true"></i>
            ${isEn ? "Copy Link" : "Sao chép liên kết"}
          </button>
        </div>
      `;

      const detailImg = this.el.detailContent.querySelector("#spec-detail-img");
      if (detailImg) {
        detailImg.src = sanitizeImageUrl(item.image_url);
        detailImg.onerror = function () {
          this.onerror = null;
          this.src = FALLBACK_IMG;
        };
      }

      this.el.detailContent
        .querySelector("#spec-btn-directions")
        ?.addEventListener("click", () => this._handleDirectionsFromPage(item));

      const contactBtn = this.el.detailContent.querySelector("#spec-btn-contact");
      if (contactBtn && safeContact) {
        contactBtn.addEventListener("click", () => this._trackClick(item.id));
      }

      this.el.detailContent
        .querySelector("#spec-btn-copy-link")
        ?.addEventListener("click", () => this._copySpecialtyLink(item));

      this.el.modal.classList.add("open");
      document.body.style.overflow = "hidden";
      this.el.detailContent.scrollTop = 0;
    },

    closeDetail() {
      this.activeItem = null;
      this.el.modal?.classList.remove("open");
      document.body.style.overflow = "";

      try {
        const url = new URL(window.location.href);
        if (url.searchParams.has("spec")) {
          url.searchParams.delete("spec");
          window.history.replaceState({}, "", url.pathname + url.search + url.hash);
        }
      } catch (_) {}
    },

    _handleInitialSpecialtyDeepLink() {
      let rawSpecId = null;
      try {
        const params = new URLSearchParams(window.location.search);
        if (!params.has("spec")) return;
        rawSpecId = (params.get("spec") || "").trim();
      } catch (_) {
        return;
      }

      if (!rawSpecId) {
        this._clearStaleSpecParam();
        window.Toast?.show("Liên kết đặc sản không hợp lệ.", "info");
        return;
      }

      const target = this.items.find((x) => String(x.id) === rawSpecId);
      if (!target) {
        this._clearStaleSpecParam();
        window.Toast?.show(
          "Đặc sản này không tồn tại hoặc đã ngừng hiển thị.",
          "info",
        );
        return;
      }

      // Cuộn mượt tới thẻ đặc sản tương ứng rồi mở modal chi tiết
      const cardEl = this.el.list?.querySelector(
        `[data-spec-id="${CSS.escape ? CSS.escape(rawSpecId) : rawSpecId.replace(/"/g, "")}"]`,
      );
      cardEl?.scrollIntoView({ behavior: "smooth", block: "center" });
      this.openDetail(target);
    },

    _clearStaleSpecParam() {
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete("spec");
        window.history.replaceState({}, "", url.pathname + url.search + url.hash);
      } catch (_) {}
    },

    async _copySpecialtyLink(item) {
      if (!item || !item.id) return;
      const shareUrl = new URL(
        `specialties.html?spec=${encodeURIComponent(item.id)}`,
        window.location.href,
      ).href;

      let copied = false;
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        try {
          await navigator.clipboard.writeText(shareUrl);
          copied = true;
        } catch (_) {}
      }
      if (!copied) {
        try {
          const ta = document.createElement("textarea");
          ta.value = shareUrl;
          ta.setAttribute("readonly", "");
          ta.style.position = "fixed";
          ta.style.opacity = "0";
          document.body.appendChild(ta);
          ta.select();
          copied = document.execCommand("copy");
          document.body.removeChild(ta);
        } catch (_) {}
      }

      if (copied) {
        window.Toast?.show("Đã sao chép liên kết đặc sản!", "success");
      } else {
        window.Toast?.show(
          "Không thể sao chép tự động, vui lòng copy trên thanh địa chỉ.",
          "warning",
        );
      }
    },

    _getOrCreateViewerKey() {
      const KEY = "nuisap_viewer_id";
      try {
        let vid = localStorage.getItem(KEY);
        if (!vid || vid.length < 8) {
          vid =
            typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
              ? `v:${crypto.randomUUID()}`
              : `v:${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
          localStorage.setItem(KEY, vid);
        }
        return vid;
      } catch (_) {
        return null;
      }
    },

    _trackViewOnce(specialtyId) {
      if (!specialtyId || !window.supabaseClient || navigator.onLine === false) return;
      const COOLDOWN_MS = 30 * 60 * 1000; // 30 phút (đồng bộ với RPC DB)
      const MAP_KEY = "nuisap_spec_view_ts";
      const now = Date.now();

      try {
        const raw = localStorage.getItem(MAP_KEY);
        const map = raw ? JSON.parse(raw) : {};
        const lastTs = Number(map[specialtyId]) || 0;
        if (lastTs && now - lastTs < COOLDOWN_MS) return;

        // Dọn các key cũ hơn 24h để giữ localStorage gọn
        Object.keys(map).forEach((k) => {
          if (now - Number(map[k] || 0) > 24 * 60 * 60 * 1000) delete map[k];
        });
        map[specialtyId] = now;
        localStorage.setItem(MAP_KEY, JSON.stringify(map));
      } catch (_) {}

      const viewerKey = this._getOrCreateViewerKey();
      const params = viewerKey
        ? { specialty_id: specialtyId, p_viewer_key: viewerKey }
        : { specialty_id: specialtyId };

      window.supabaseClient
        .rpc("increment_specialty_view", params)
        .then(({ error }) => {
          if (error && viewerKey && /p_viewer_key|function/i.test(error.message || "")) {
            // Tương thích ngược nếu chưa chạy migration 06
            return window.supabaseClient.rpc("increment_specialty_view", {
              specialty_id: specialtyId,
            });
          }
          if (error) console.warn("[Specialties] increment_specialty_view:", error.message);
        })
        .catch(() => {});
    },

    _trackClick(specialtyId) {
      if (!specialtyId || !window.supabaseClient || navigator.onLine === false) return;
      window.supabaseClient
        .rpc("increment_specialty_click", { specialty_id: specialtyId })
        .then(({ error }) => {
          if (error) console.warn("[Specialties] increment_specialty_click:", error.message);
        })
        .catch(() => {});
    },

    _handleDirectionsFromPage(item) {
      const lat = parseFloat(item.lat);
      const lng = parseFloat(item.lng);
      const hasCoords =
        Number.isFinite(lat) &&
        Number.isFinite(lng) &&
        lat >= -90 &&
        lat <= 90 &&
        lng >= -180 &&
        lng <= 180;

      if (hasCoords) {
        try {
          sessionStorage.setItem(
            FOCUS_STORAGE_KEY,
            JSON.stringify({
              name: item.name || "",
              seller_name: item.seller_name || "",
              address: item.address || "",
              lat,
              lng,
              ts: Date.now(),
            }),
          );
          window.location.href = "index.html";
          return;
        } catch (_) {}
      }

      // Fallback mở Google Maps nếu cơ sở chưa nhập tọa độ lat/lng
      const gmapUrl = hasCoords
        ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
            `${lat},${lng}`,
          )}`
        : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
            `${item.seller_name || ""} ${item.address || "Thoại Sơn, An Giang"}`.trim(),
          )}`;
      window.open(gmapUrl, "_blank", "noopener,noreferrer");
    },

    // ========================================================
    // 2. NHẬN ĐIỀU HƯỚNG BẢN ĐỒ TẠI index.html
    // ========================================================
    _consumeMapFocusRequest() {
      let payload = null;
      try {
        const raw = sessionStorage.getItem(FOCUS_STORAGE_KEY);
        if (!raw) return;
        sessionStorage.removeItem(FOCUS_STORAGE_KEY);
        payload = JSON.parse(raw);
      } catch (_) {
        return;
      }

      if (!payload || Date.now() - Number(payload.ts || 0) > 120000) return;

      const lat = parseFloat(payload.lat);
      const lng = parseFloat(payload.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

      let attempts = 0;
      const timer = setInterval(() => {
        attempts++;
        if (window.map && typeof window.map.flyTo === "function" && window.map.loaded()) {
          clearInterval(timer);
          this._focusOnMapInstance({ ...payload, lat, lng });
        } else if (attempts > 50) {
          clearInterval(timer);
        }
      }, 150);
    },

    _focusOnMapInstance(target) {
      const { lat, lng, name, seller_name, address } = target;
      if (this.mapMarker) {
        this.mapMarker.remove();
        this.mapMarker = null;
      }

      if (window.maplibregl) {
        const el = document.createElement("div");
        el.style.cssText =
          "width:36px;height:36px;border-radius:50%;background:linear-gradient(135deg,#f59e0b,#d97706);color:#fff;display:flex;align-items:center;justify-content:center;border:3px solid #fff;box-shadow:0 6px 16px rgba(217,119,6,0.5);cursor:pointer;font-size:15px;";
        el.innerHTML = '<i class="fa-solid fa-basket-shopping"></i>';

        const popupHtml = `
          <div style="font-size:13px;line-height:1.4;max-width:220px;">
            <div style="font-weight:800;color:#0f172a;margin-bottom:2px;">${escapeHTML(name)}</div>
            <div style="color:#b45309;font-weight:700;font-size:12px;">${escapeHTML(
              seller_name,
            )}</div>
            <div style="color:#64748b;font-size:11.5px;margin-top:3px;">${escapeHTML(address)}</div>
          </div>`;

        const popup = new window.maplibregl.Popup({ offset: 20 }).setHTML(popupHtml);
        this.mapMarker = new window.maplibregl.Marker({ element: el })
          .setLngLat([lng, lat])
          .setPopup(popup)
          .addTo(window.map);
        this.mapMarker.togglePopup();
      }

      window.map.flyTo({ center: [lng, lat], zoom: 16, speed: 1.2 });

      const userLoc =
        typeof window.getUserLocation === "function" ? window.getUserLocation() : null;
      if (userLoc && typeof window.drawRoute === "function") {
        window.drawRoute(userLoc, [lng, lat]);
        window.Toast?.show(`Đang vẽ đường đến ${seller_name}`, "success");
      } else {
        window.Toast?.show(`Đã định vị cơ sở: ${seller_name}`, "info");
      }
    },
  };

  window.SpecialtiesModule = SpecialtiesModule;

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => SpecialtiesModule.init());
  } else {
    SpecialtiesModule.init();
  }
})();
