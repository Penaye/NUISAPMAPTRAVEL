// ============================================================
// NUISAP MAP – OFFLINE DATA CACHE & TRANSPARENT UX GUARD
// File: js/offline-cache.js
// Chiến lược: Network-First (có Timeout) + Cache Fallback (IndexedDB -> localStorage)
// Bảo mật: CHỈ lưu 2 gói dữ liệu công khai (locations_bundle, specialties_public).
// TUYỆT ĐỐI không lưu token xác thực (Auth) hay dữ liệu nhạy cảm của Admin.
// ============================================================
(function () {
  "use strict";
  if (window.OfflineCache) return;

  const DB_NAME = "nuisap_public_offline_db";
  const DB_VERSION = 1;
  const STORE_NAME = "public_snapshots";
  const LS_PREFIX = "nuisap_pub_snap_";
  const DEFAULT_TIMEOUT_MS = 12000;

  // Whitelist cứng: chặn tuyệt đối việc cache nhầm dữ liệu Auth hoặc Admin
  const ALLOWED_CACHE_KEYS = new Set([
    "locations_bundle",
    "specialties_public",
  ]);

  // Danh sách selector các nút thao tác đòi hỏi kết nối mạng (Ghi dữ liệu / Xác thực)
  const ONLINE_ONLY_SELECTORS = [
    "#btn-open-actual-price",
    "#btn-open-discrepancy-report",
    "#submit-review-btn",
    "#btn-checkin",
    "#btn-bookmark",
    "#btn-profile",
    "#btn-leaderboard-in",
  ];

  const OFFLINE_TOOLTIP = "Cần kết nối Internet để sử dụng tính năng này";

  function assertAllowedKey(key) {
    if (!ALLOWED_CACHE_KEYS.has(key)) {
      throw new Error(`[OfflineCache] Từ chối cache khóa không nằm trong danh mục công khai: ${key}`);
    }
  }

  function formatViTimestamp(ts) {
    if (!ts) return "gần đây";
    const d = new Date(Number(ts));
    if (Number.isNaN(d.getTime())) return "gần đây";
    const pad = (n) => String(n).padStart(2, "0");
    return `${pad(d.getHours())}:${pad(d.getMinutes())} ${pad(d.getDate())}/${pad(
      d.getMonth() + 1,
    )}`;
  }

  function withTimeout(promise, ms) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error("NETWORK_TIMEOUT"));
      }, ms);
      Promise.resolve(promise).then(
        (val) => {
          clearTimeout(timer);
          resolve(val);
        },
        (err) => {
          clearTimeout(timer);
          reject(err);
        },
      );
    });
  }

  // ---------- Tầng lưu trữ kép: IndexedDB (chính) + localStorage (dự phòng) ----------
  let dbPromise = null;
  function openSnapshotDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === "undefined" || !indexedDB) {
        return reject(new Error("IDB_UNAVAILABLE"));
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "key" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("IDB_OPEN_FAILED"));
    });
    return dbPromise;
  }

  async function saveSnapshot(key, data) {
    assertAllowedKey(key);
    const record = {
      key,
      data,
      lastUpdated: Date.now(),
    };

    // 1. Ghi vào IndexedDB (chịu được dữ liệu lớn nhiều MB)
    try {
      const db = await openSnapshotDB();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch (_) {}

    // 2. Ghi bản sao vào localStorage (nếu dung lượng nhỏ, bỏ qua nếu đầy quota)
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(LS_PREFIX + key, JSON.stringify(record));
      }
    } catch (_) {}

    return record.lastUpdated;
  }

  async function readSnapshot(key) {
    assertAllowedKey(key);

    // 1. Ưu tiên đọc từ IndexedDB
    try {
      const db = await openSnapshotDB();
      const idbRecord = await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readonly");
        const req = tx.objectStore(STORE_NAME).get(key);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
      if (idbRecord && idbRecord.data !== undefined) {
        return idbRecord;
      }
    } catch (_) {}

    // 2. Fallback sang localStorage
    try {
      if (typeof localStorage !== "undefined") {
        const raw = localStorage.getItem(LS_PREFIX + key);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.data !== undefined) return parsed;
        }
      }
    } catch (_) {}

    return null;
  }

  // ---------- Quản lý Giao diện Ngoại tuyến (Banner & Nút cần mạng) ----------
  const reconnectCallbacks = new Set();
  let activeOfflineTimestamp = null;

  function ensureBannerDOM() {
    let banner = document.getElementById("nuisap-offline-banner");
    if (banner || !document.body) return banner;

    banner = document.createElement("div");
    banner.id = "nuisap-offline-banner";
    banner.className = "nuisap-offline-banner";
    banner.setAttribute("role", "status");
    banner.setAttribute("aria-live", "polite");
    banner.innerHTML = `
      <div class="nuisap-offline-banner__inner">
        <i class="fa-solid fa-cloud-arrow-down" aria-hidden="true"></i>
        <span id="nuisap-offline-banner-text">Đang xem dữ liệu ngoại tuyến</span>
        <button type="button" id="nuisap-offline-retry-btn" class="nuisap-offline-retry-btn">
          Thử kết nối lại
        </button>
      </div>
    `;
    document.body.appendChild(banner);

    banner
      .querySelector("#nuisap-offline-retry-btn")
      ?.addEventListener("click", () => {
        if (navigator.onLine === false) {
          window.Toast?.show(
            "Thiết bị vẫn đang mất kết nối mạng. Vui lòng bật Wi-Fi/4G!",
            "info",
          );
          return;
        }
        hideOfflineBanner();
        if (reconnectCallbacks.size === 0) {
          window.location.reload();
          return;
        }
        reconnectCallbacks.forEach((fn) => {
          try {
            fn();
          } catch (_) {}
        });
      });

    return banner;
  }

  function showOfflineBanner(lastUpdated) {
    // Không bao giờ hiện banner ngoại tuyến khi trình duyệt đang có kết nối mạng
    if (typeof navigator !== "undefined" && navigator.onLine !== false) {
      hideOfflineBanner();
      return;
    }

    activeOfflineTimestamp = lastUpdated || activeOfflineTimestamp;
    const banner = ensureBannerDOM();
    if (!banner) return;

    const textEl = banner.querySelector("#nuisap-offline-banner-text");
    if (textEl) {
      const timeLabel = formatViTimestamp(activeOfflineTimestamp);
      textEl.textContent = `Đang xem dữ liệu ngoại tuyến (cập nhật lúc ${timeLabel})`;
    }
    banner.classList.add("visible");
    document.body?.classList.add("is-viewing-offline");
    syncOnlineOnlyButtons(true);
  }

  function hideOfflineBanner() {
    activeOfflineTimestamp = null;
    const banner = document.getElementById("nuisap-offline-banner");
    banner?.classList.remove("visible");
    document.body?.classList.remove("is-viewing-offline");
    syncOnlineOnlyButtons(!navigator.onLine);
  }

  function syncOnlineOnlyButtons(isOfflineMode) {
    if (!document.querySelectorAll) return;
    ONLINE_ONLY_SELECTORS.forEach((sel) => {
      document.querySelectorAll(sel).forEach((el) => {
        if (isOfflineMode) {
          if (!el.hasAttribute("data-orig-title")) {
            el.setAttribute("data-orig-title", el.getAttribute("title") || "");
          }
          el.setAttribute("title", OFFLINE_TOOLTIP);
          el.setAttribute("aria-disabled", "true");
          el.classList.add("is-offline-disabled");
        } else {
          const orig = el.getAttribute("data-orig-title");
          if (orig !== null) {
            if (orig) el.setAttribute("title", orig);
            else el.removeAttribute("title");
            el.removeAttribute("data-orig-title");
          }
          el.removeAttribute("aria-disabled");
          el.classList.remove("is-offline-disabled");
        }
      });
    });
  }

  function bindGlobalGuardsAndEvents() {
    if (typeof document === "undefined" || !document.addEventListener) return;

    // Chặn nhẹ ở pha capture khi người dùng bấm vào nút đòi hỏi Internet lúc mất mạng
    document.addEventListener(
      "click",
      (e) => {
        const target = e.target?.closest?.(".is-offline-disabled");
        if (!target) return;
        if (!navigator.onLine || document.body?.classList.contains("is-viewing-offline")) {
          e.preventDefault();
          e.stopPropagation();
          window.Toast?.show(OFFLINE_TOOLTIP + "!", "info");
        }
      },
      true,
    );

    window.addEventListener("offline", () => {
      syncOnlineOnlyButtons(true);
      showOfflineBanner(activeOfflineTimestamp || Date.now());
    });

    window.addEventListener("online", () => {
      syncOnlineOnlyButtons(false);
      hideOfflineBanner();
      window.Toast?.show("Đã khôi phục kết nối mạng! Đang đồng bộ dữ liệu mới...", "success");
      reconnectCallbacks.forEach((fn) => {
        try {
          fn();
        } catch (_) {}
      });
    });

    // Khi quay lại tab lúc đã có mạng, tự ẩn banner offline nếu còn sót
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && navigator.onLine !== false) {
        hideOfflineBanner();
      }
    });
  }

  function registerServiceWorkerSafely() {
    if (
      typeof navigator === "undefined" ||
      !("serviceWorker" in navigator) ||
      !/^https?:$/i.test(window.location?.protocol || "")
    ) {
      return;
    }
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("sw.js").catch((err) => {
        console.warn("[SW] Không thể đăng ký Service Worker:", err.message);
      });
    });
  }

  // ---------- API Chính: Network-First with Timeout & Cache Fallback ----------
  async function fetchWithCache(
    key,
    networkFetcher,
    { timeoutMs = DEFAULT_TIMEOUT_MS } = {},
  ) {
    assertAllowedKey(key);

    // Nếu trình duyệt báo đang offline -> đọc thẳng từ cache ngay lập tức (< 5ms)
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      const cached = await readSnapshot(key);
      if (cached) {
        showOfflineBanner(cached.lastUpdated);
        return {
          data: cached.data,
          lastUpdated: cached.lastUpdated,
          fromCache: true,
        };
      }
      syncOnlineOnlyButtons(true);
      throw new Error("OFFLINE_NO_CACHE");
    }

    // Khi có mạng: gọi Supabase (có giới hạn thời gian tránh treo mạng yếu 3G)
    try {
      const freshData = await withTimeout(networkFetcher(), timeoutMs);
      const savedAt = await saveSnapshot(key, freshData);
      hideOfflineBanner();
      return {
        data: freshData,
        lastUpdated: savedAt,
        fromCache: false,
      };
    } catch (networkErr) {
      // Mạng chập chờn / timeout / máy chủ phản hồi chậm -> lùi về bản cache gần nhất
      const cached = await readSnapshot(key);
      if (cached) {
        console.warn(
          `[OfflineCache] Dùng tạm bản lưu "${key}" do lỗi mạng/timeout:`,
          networkErr.message || networkErr,
        );
        // Chỉ hiện banner "ngoại tuyến" khi thiết bị thực sự mất mạng; nếu vẫn online thì không khóa UI
        if (typeof navigator !== "undefined" && navigator.onLine === false) {
          showOfflineBanner(cached.lastUpdated);
        } else {
          hideOfflineBanner();
        }
        return {
          data: cached.data,
          lastUpdated: cached.lastUpdated,
          fromCache: true,
        };
      }
      throw networkErr;
    }
  }

  const OfflineCache = {
    fetchWithCache,
    saveSnapshot,
    readSnapshot,
    formatViTimestamp,
    showOfflineBanner,
    hideOfflineBanner,
    syncOnlineOnlyButtons,
    onReconnect(fn) {
      if (typeof fn === "function") reconnectCallbacks.add(fn);
      return () => reconnectCallbacks.delete(fn);
    },
  };

  window.OfflineCache = OfflineCache;

  bindGlobalGuardsAndEvents();
  registerServiceWorkerSafely();

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      syncOnlineOnlyButtons(!navigator.onLine);
    });
  } else {
    syncOnlineOnlyButtons(!navigator.onLine);
  }
})();
