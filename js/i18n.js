// ============================================================
// NUISAP MAP – LIGHTWEIGHT BILINGUAL ENGINE (js/i18n.js)
// Hỗ trợ Việt (vi) – Anh (en) cho cả giao diện tĩnh (data-i18n)
// và dữ liệu động Supabase (locations, specialties) không cần reload.
// ============================================================
(function () {
  "use strict";
  if (window.I18n) return;

  const STORAGE_KEY = "nuisap_lang";
  const SUPPORTED = ["vi", "en"];

  // Bộ từ điển dự phòng tối thiểu ngay trong RAM (phòng khi mạng đứt trước lúc tải JSON)
  const FALLBACK_DICTS = {
    vi: {
      "nav.map": "Bản đồ",
      "nav.specialties": "Đặc sản",
      "nav.merchant": "Tiểu thương",
      "nav.about": "Về chúng tôi",
      "zone.all": "Toàn xã Thoại Sơn",
      "zone.ho_ong_thoai": "Hồ Ông Thoại – Đền thờ",
      "zone.truc_lam": "Thiền viện Trúc Lâm",
      "zone.trung_tam": "Núi Sập – Đồi Mộng Mơ",
      "filter.all": "Tất cả",
      "filter.tourism": "Du lịch",
      "filter.food": "Quán ăn",
      "filter.hotel": "Khách sạn",
      "filter.near_me": "Gần tôi (5km)",
    },
    en: {
      "nav.map": "Map",
      "nav.specialties": "Specialties",
      "nav.merchant": "Merchants",
      "nav.about": "About",
      "zone.all": "All Thoai Son Commune",
      "zone.ho_ong_thoai": "Ong Thoai Lake – Temple",
      "zone.truc_lam": "Truc Lam Monastery",
      "zone.trung_tam": "Nui Sap – Dreamy Hill",
      "filter.all": "All",
      "filter.tourism": "Attractions",
      "filter.food": "Dining",
      "filter.hotel": "Hotels",
      "filter.near_me": "Near Me (5km)",
    },
  };

  const CATEGORY_EN_MAP = {
    "Du lịch": "Attractions",
    "Quán ăn": "Dining",
    "Khách sạn": "Hotels",
    "qua-bieu": "Gifts",
    "an-vat": "Snacks",
    "nong-san": "Produce",
    khac: "Other",
  };

  const CATEGORY_VI_MAP = {
    "qua-bieu": "Quà biếu",
    "an-vat": "Ăn vặt",
    "nong-san": "Nông sản",
    khac: "Khác",
  };

  const dicts = {
    vi: { ...FALLBACK_DICTS.vi },
    en: { ...FALLBACK_DICTS.en },
  };
  const loaded = { vi: false, en: false };
  const listeners = new Set();

  function detectInitialLang() {
    try {
      const urlLang = new URLSearchParams(window.location.search)
        .get("lang")
        ?.toLowerCase();
      if (urlLang && SUPPORTED.includes(urlLang)) {
        localStorage.setItem(STORAGE_KEY, urlLang);
        return urlLang;
      }
      const saved = localStorage.getItem(STORAGE_KEY)?.toLowerCase();
      if (saved && SUPPORTED.includes(saved)) return saved;
    } catch (_) {}
    return "vi";
  }

  let currentLang = detectInitialLang();

  async function loadDictionary(lang) {
    if (!SUPPORTED.includes(lang) || loaded[lang]) return;
    try {
      const res = await fetch(`lang/${lang}.json`, { cache: "no-cache" });
      if (res.ok) {
        const json = await res.json();
        if (json && typeof json === "object") {
          dicts[lang] = { ...dicts[lang], ...json };
          loaded[lang] = true;
        }
      }
    } catch (_) {
      // Giữ bộ từ điển fallback trong RAM nếu offline lần đầu
    }
  }

  function t(key, vars) {
    const activeDict = dicts[currentLang] || dicts.vi;
    let raw = activeDict[key];
    if (raw === undefined || raw === null || raw === "") {
      raw = dicts.vi[key] ?? key;
    }
    if (vars && typeof vars === "object") {
      Object.keys(vars).forEach((k) => {
        raw = String(raw).replace(new RegExp(`\\{${k}\\}`, "g"), String(vars[k]));
      });
    }
    return String(raw);
  }

  // Lấy giá trị cột đa ngôn ngữ từ bản ghi Supabase (tự động fallback về Tiếng Việt)
  function pick(record, field) {
    if (!record || !field) return "";
    if (currentLang === "en") {
      const enVal = record[`${field}_en`];
      if (typeof enVal === "string" && enVal.trim().length > 0) {
        return enVal.trim();
      }
    }
    const viVal = record[field];
    return viVal !== undefined && viVal !== null ? String(viVal) : "";
  }

  function zoneLabel(zoneKey) {
    const k = String(zoneKey || "ho_ong_thoai").trim();
    return t(`zone.${k}`);
  }

  function categoryLabel(catRaw) {
    const raw = String(catRaw || "").trim();
    if (!raw) return "";
    if (currentLang === "en") {
      return CATEGORY_EN_MAP[raw] || raw;
    }
    return CATEGORY_VI_MAP[raw] || raw;
  }

  function syncToggleButtons() {
    document.querySelectorAll("[data-lang-toggle]").forEach((btn) => {
      const isEn = currentLang === "en";
      btn.innerHTML = isEn
        ? '<span style="opacity:.6">VI</span><span style="margin:0 3px;opacity:.4">|</span><strong style="color:#0052cc">EN</strong>'
        : '<strong style="color:#0052cc">VI</strong><span style="margin:0 3px;opacity:.4">|</span><span style="opacity:.6">EN</span>';
      btn.setAttribute(
        "title",
        isEn ? "Chuyển sang Tiếng Việt" : "Switch to English",
      );
      btn.setAttribute("aria-label", isEn ? "Switch to Vietnamese" : "Switch to English");
    });
  }

  function applyDOM(root = document) {
    if (!root || !root.querySelectorAll) return;
    if (document.documentElement) {
      document.documentElement.lang = currentLang;
    }

    root.querySelectorAll("[data-i18n]").forEach((el) => {
      const key = el.getAttribute("data-i18n");
      if (!key) return;
      el.textContent = t(key);
    });

    root.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
      const key = el.getAttribute("data-i18n-placeholder");
      if (!key) return;
      el.setAttribute("placeholder", t(key));
    });

    root.querySelectorAll("[data-i18n-title]").forEach((el) => {
      const key = el.getAttribute("data-i18n-title");
      if (!key) return;
      const val = t(key);
      el.setAttribute("title", val);
      el.setAttribute("aria-label", val);
    });

    syncToggleButtons();
  }

  function bindToggleButtons() {
    document.querySelectorAll("[data-lang-toggle]").forEach((btn) => {
      if (btn.dataset.i18nBound === "1") return;
      btn.dataset.i18nBound = "1";
      btn.addEventListener("click", () => {
        setLang(currentLang === "vi" ? "en" : "vi");
      });
    });
  }

  async function setLang(nextLang) {
    const normalized = String(nextLang || "vi").toLowerCase();
    if (!SUPPORTED.includes(normalized)) return;
    currentLang = normalized;
    try {
      localStorage.setItem(STORAGE_KEY, currentLang);
    } catch (_) {}

    await loadDictionary(currentLang);
    applyDOM(document);
    listeners.forEach((cb) => {
      try {
        cb(currentLang);
      } catch (e) {
        console.warn("[I18n] listener error:", e);
      }
    });
  }

  function onChange(cb) {
    if (typeof cb === "function") listeners.add(cb);
    return () => listeners.delete(cb);
  }

  async function init() {
    bindToggleButtons();
    applyDOM(document);
    await Promise.all([loadDictionary("vi"), loadDictionary(currentLang)]);
    bindToggleButtons();
    applyDOM(document);
    // Phát sự kiện lần đầu sau khi tải xong từ điển để các module động đồng bộ nhãn
    listeners.forEach((cb) => {
      try {
        cb(currentLang);
      } catch (_) {}
    });
  }

  window.I18n = {
    getLang: () => currentLang,
    setLang,
    toggleLang: () => setLang(currentLang === "vi" ? "en" : "vi"),
    t,
    pick,
    zoneLabel,
    categoryLabel,
    applyDOM,
    onChange,
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
