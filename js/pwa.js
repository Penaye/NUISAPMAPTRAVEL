// ============================================================
// NUISAPMAPTRAVEL – PROGRESSIVE WEB APP (PWA) MANAGER
// File: js/pwa.js
// Chức năng:
//   1. Đăng ký Service Worker an toàn & thông báo khi có bản cập nhật mới
//   2. Bắt sự kiện beforeinstallprompt (Android / Chrome / Edge / PC) để cài 1 chạm
//   3. Nhận diện iOS Safari / trình duyệt khác để hiện hướng dẫn "Thêm vào MH chính"
//   4. Gắn nút "Cài App" tinh gọn (Desktop Header + Hộp Menu bản đồ + Thẻ gợi ý thông minh)
// ============================================================
(function () {
  "use strict";
  if (window.NuiSapPWA) return;

  const DISMISS_KEY = "nuisap_pwa_banner_dismissed_at";
  const INSTALLED_KEY = "nuisap_pwa_installed";
  const DISMISS_COOLDOWN_MS = 3 * 24 * 60 * 60 * 1000; // 3 ngày

  let deferredPrompt = null;
  let swRegistration = null;

  function getLang() {
    if (window.I18N && typeof window.I18N.getLang === "function") {
      return window.I18N.getLang();
    }
    return (localStorage.getItem("nuisap_lang") || "vi").toLowerCase() === "en"
      ? "en"
      : "vi";
  }

  const TEXT = {
    vi: {
      navBtn: "Cài App",
      navTitle: "Cài ứng dụng NUISAPMAPTRAVEL ra máy",
      menuBtn: "Cài ứng dụng về điện thoại",
      bannerTitle: "Cài ứng dụng NUISAPMAP",
      bannerDesc: "Mở toàn màn hình, tra cứu giá ngay cả khi sóng yếu",
      installNow: "Cài ngay",
      guideBtn: "Cách cài",
      closeLabel: "Đóng gợi ý cài ứng dụng",
      installedToast: "Đã cài đặt ứng dụng NUISAPMAPTRAVEL thành công!",
      alreadyStandalone: "Bạn đang sử dụng phiên bản ứng dụng đã cài đặt.",
      iosTitle: "Cài ứng dụng lên iPhone / iPad",
      iosIntro:
        "Mở NUISAPMAPTRAVEL toàn màn hình như ứng dụng gốc chỉ với 2 bước trên trình duyệt Safari:",
      iosStep1:
        "Nhấn nút <strong>Chia sẻ</strong> (biểu tượng ô vuông có mũi tên hướng lên) ở thanh công cụ trình duyệt.",
      iosStep2:
        "Kéo xuống chọn <strong>“Thêm vào MH chính”</strong> <em>(Add to Home Screen)</em> rồi nhấn <strong>Thêm</strong>.",
      genericTitle: "Cài đặt ứng dụng NUISAPMAPTRAVEL",
      genericIntro:
        "Bạn có thể đưa ứng dụng ra màn hình chính hoặc màn hình máy tính để mở nhanh và dùng ngoại tuyến:",
      genericStep1:
        "<strong>Trên điện thoại Android (Chrome / Cốc Cốc):</strong> Nhấn menu <strong>⋮</strong> ở góc trên phải trình duyệt → chọn <strong>“Cài đặt ứng dụng”</strong> hoặc <strong>“Thêm vào màn hình chính”</strong>.",
      genericStep2:
        "<strong>Trên máy tính (Chrome / Edge):</strong> Nhấn biểu tượng <strong>Cài đặt (ô màn hình có mũi tên tải xuống)</strong> nằm ở bên phải thanh địa chỉ web.",
      gotIt: "Đã hiểu",
      updateReady: "Đã có phiên bản mới của ứng dụng!",
      updateBtn: "Cập nhật",
    },
    en: {
      navBtn: "Install App",
      navTitle: "Install NUISAPMAPTRAVEL on your device",
      menuBtn: "Install App to Home Screen",
      bannerTitle: "Install NUISAPMAP App",
      bannerDesc: "Fullscreen map & offline service price lookup",
      installNow: "Install",
      guideBtn: "How to install",
      closeLabel: "Dismiss install banner",
      installedToast: "NUISAPMAPTRAVEL has been installed!",
      alreadyStandalone: "You are already running the installed app.",
      iosTitle: "Install on iPhone / iPad",
      iosIntro:
        "Add NUISAPMAPTRAVEL to your Home Screen for a fullscreen native-like experience:",
      iosStep1:
        "Tap the <strong>Share</strong> button (square with an upward arrow) in Safari's toolbar.",
      iosStep2:
        "Scroll down and tap <strong>“Add to Home Screen”</strong>, then tap <strong>Add</strong>.",
      genericTitle: "Install NUISAPMAPTRAVEL",
      genericIntro:
        "Add this app to your Home Screen or Desktop for quick launch and offline access:",
      genericStep1:
        "<strong>On Android (Chrome):</strong> Tap the <strong>⋮</strong> browser menu → choose <strong>“Install app”</strong> or <strong>“Add to Home screen”</strong>.",
      genericStep2:
        "<strong>On Desktop (Chrome / Edge):</strong> Click the <strong>Install icon</strong> on the right side of the address bar.",
      gotIt: "Got it",
      updateReady: "A new version of the app is ready!",
      updateBtn: "Refresh",
    },
  };

  function t(key) {
    const lang = getLang();
    return (TEXT[lang] && TEXT[lang][key]) || TEXT.vi[key] || key;
  }

  function isStandalone() {
    try {
      if (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) {
        return true;
      }
      if (window.matchMedia && window.matchMedia("(display-mode: fullscreen)").matches) {
        return true;
      }
      if (window.navigator && window.navigator.standalone === true) {
        return true;
      }
    } catch (_) {}
    return false;
  }

  function isIOSDevice() {
    const ua = window.navigator.userAgent || "";
    const iOS = /iPad|iPhone|iPod/.test(ua);
    const iPadOS13Up =
      window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1;
    return (iOS || iPadOS13Up) && !window.MSStream;
  }

  function wasBannerRecentlyDismissed() {
    try {
      if (localStorage.getItem(INSTALLED_KEY) === "1") return true;
      const ts = Number(localStorage.getItem(DISMISS_KEY) || 0);
      if (!ts) return false;
      return Date.now() - ts < DISMISS_COOLDOWN_MS;
    } catch (_) {
      return false;
    }
  }

  function markBannerDismissed() {
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch (_) {}
  }

  // ---------- 1. Đăng ký Service Worker & Kiểm tra bản cập nhật ----------
  function initServiceWorker() {
    if (
      typeof navigator === "undefined" ||
      !("serviceWorker" in navigator) ||
      !/^https?:$/i.test(window.location.protocol || "")
    ) {
      return;
    }

    const doRegister = () => {
      navigator.serviceWorker
        .register("sw.js")
        .then((reg) => {
          swRegistration = reg;

          if (reg.waiting && navigator.serviceWorker.controller) {
            showUpdateBar(reg.waiting);
          }

          reg.addEventListener("updatefound", () => {
            const newWorker = reg.installing;
            if (!newWorker) return;
            newWorker.addEventListener("statechange", () => {
              if (
                newWorker.state === "installed" &&
                navigator.serviceWorker.controller
              ) {
                showUpdateBar(newWorker);
              }
            });
          });
        })
        .catch((err) => {
          console.warn("[PWA] Không thể đăng ký Service Worker:", err?.message || err);
        });
    };

    if (document.readyState === "complete") {
      doRegister();
    } else {
      window.addEventListener("load", doRegister, { once: true });
    }
  }

  function showUpdateBar(waitingWorker) {
    if (document.getElementById("pwa-update-toast")) return;
    const bar = document.createElement("div");
    bar.id = "pwa-update-toast";
    bar.className = "pwa-update-toast";
    bar.innerHTML = `
      <span>${t("updateReady")}</span>
      <button type="button" class="pwa-update-btn">${t("updateBtn")}</button>
    `;
    document.body.appendChild(bar);

    bar.querySelector(".pwa-update-btn")?.addEventListener("click", () => {
      let reloaded = false;
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (reloaded) return;
        reloaded = true;
        window.location.reload();
      });
      try {
        waitingWorker.postMessage({ type: "SKIP_WAITING" });
      } catch (_) {
        window.location.reload();
      }
    });
  }

  // ---------- 2. Hành động Cài đặt Ứng dụng ----------
  async function triggerInstall() {
    if (isStandalone()) {
      window.Toast?.show?.(t("alreadyStandalone"), "info");
      return;
    }

    if (deferredPrompt) {
      try {
        deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice && choice.outcome === "accepted") {
          deferredPrompt = null;
          try {
            localStorage.setItem(INSTALLED_KEY, "1");
          } catch (_) {}
          hideInstallUI();
        }
      } catch (_) {
        openGuideModal();
      }
      return;
    }

    openGuideModal();
  }

  // ---------- 3. Modal hướng dẫn cài cho iOS Safari & Trình duyệt khác ----------
  function openGuideModal() {
    let modal = document.getElementById("pwa-guide-modal");
    if (!modal) {
      modal = document.createElement("div");
      modal.id = "pwa-guide-modal";
      modal.className = "pwa-guide-backdrop";
      modal.setAttribute("role", "dialog");
      modal.setAttribute("aria-modal", "true");
      document.body.appendChild(modal);

      modal.addEventListener("click", (e) => {
        if (e.target === modal || e.target.closest("[data-pwa-guide-close]")) {
          modal.classList.remove("is-open");
        }
      });
    }

    const ios = isIOSDevice();
    modal.innerHTML = `
      <div class="pwa-guide-card">
        <div class="pwa-guide-head">
          <div class="pwa-guide-brand">
            <img src="icons/icon-192.png" alt="NUISAPMAP" class="pwa-guide-icon" />
            <div>
              <h3>${ios ? t("iosTitle") : t("genericTitle")}</h3>
              <span>NUISAPMAPTRAVEL · Web App</span>
            </div>
          </div>
          <button type="button" class="pwa-guide-x" data-pwa-guide-close aria-label="Close">&times;</button>
        </div>
        <p class="pwa-guide-intro">${ios ? t("iosIntro") : t("genericIntro")}</p>
        <ol class="pwa-guide-steps">
          <li>
            <span class="pwa-step-num">1</span>
            <div>${ios ? t("iosStep1") : t("genericStep1")}</div>
          </li>
          <li>
            <span class="pwa-step-num">2</span>
            <div>${ios ? t("iosStep2") : t("genericStep2")}</div>
          </li>
        </ol>
        <button type="button" class="pwa-guide-done" data-pwa-guide-close>${t("gotIt")}</button>
      </div>
    `;

    requestAnimationFrame(() => {
      modal.classList.add("is-open");
    });
  }

  // ---------- 4. Gắn Nút Cài App (Desktop Header + Hộp Lọc Bản Đồ + Thẻ Gợi Ý) ----------
  function mountInstallTriggers() {
    if (isStandalone()) {
      document.documentElement.classList.add("is-pwa-standalone");
      document.body?.classList.add("is-pwa-standalone");
      return;
    }

    try {
      localStorage.removeItem(INSTALLED_KEY);
    } catch (_) {}

    // 4a. Nút "Cài App" nhỏ gọn trên thanh Header máy tính (ẩn trên điện thoại để chống tràn)
    const navLinks = document.querySelector(".site-nav-links");
    if (navLinks && !document.getElementById("pwa-nav-install-btn")) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.id = "pwa-nav-install-btn";
      btn.className = "pwa-nav-install-btn";
      btn.title = t("navTitle");
      btn.innerHTML = `
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M12 3v12m0 0 4-4m-4 4-4-4"/>
          <path d="M5 17v2a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2"/>
        </svg>
        <span data-pwa-label="navBtn">${t("navBtn")}</span>
      `;
      btn.addEventListener("click", triggerInstall);
      const langPill = navLinks.querySelector(".lang-toggle-pill");
      if (langPill) {
        navLinks.insertBefore(btn, langPill);
      } else {
        navLinks.appendChild(btn);
      }
    }

    // 4b. Nút "Cài ứng dụng về điện thoại" bên trong hộp Menu Lọc bản đồ (index.html)
    const filterDropdown = document.getElementById("filter-dropdown");
    if (filterDropdown && !document.getElementById("pwa-menu-install-btn")) {
      const menuBtn = document.createElement("button");
      menuBtn.type = "button";
      menuBtn.id = "pwa-menu-install-btn";
      menuBtn.className = "pwa-menu-install-btn";
      menuBtn.innerHTML = `
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="6" y="2" width="12" height="20" rx="2.5"/>
          <path d="M12 7v6m0 0 2.5-2.5M12 13 9.5 10.5"/>
          <line x1="10" y1="18.5" x2="14" y2="18.5"/>
        </svg>
        <span data-pwa-label="menuBtn">${t("menuBtn")}</span>
      `;
      menuBtn.addEventListener("click", () => {
        filterDropdown.classList.remove("show");
        document.getElementById("menu-toggle-btn")?.classList.remove("active");
        triggerInstall();
      });
      filterDropdown.appendChild(menuBtn);
    }

    // 4c. Thẻ gợi ý cài đặt thông minh (chỉ hiện trên các trang công khai và khi chưa tắt gần đây)
    const isDashboardOrAuth =
      !!document.querySelector(".dashboard-container") ||
      /auth\.html/i.test(window.location.pathname);

    if (!isDashboardOrAuth && !wasBannerRecentlyDismissed()) {
      setTimeout(() => {
        if (!isStandalone() && !wasBannerRecentlyDismissed()) {
          showFloatingInstallBanner();
        }
      }, 2200);
    }
  }

  function showFloatingInstallBanner() {
    if (document.getElementById("pwa-install-banner") || isStandalone()) return;

    const isMapPage = !!document.getElementById("map");
    const banner = document.createElement("div");
    banner.id = "pwa-install-banner";
    banner.className =
      "pwa-install-banner" + (isMapPage ? " is-map-page" : " is-sub-page");

    const actionText =
      deferredPrompt || !isIOSDevice() ? t("installNow") : t("guideBtn");

    banner.innerHTML = `
      <img src="icons/icon-192.png" alt="NUISAPMAP" class="pwa-banner-icon" />
      <div class="pwa-banner-copy">
        <strong data-pwa-label="bannerTitle">${t("bannerTitle")}</strong>
        <span data-pwa-label="bannerDesc">${t("bannerDesc")}</span>
      </div>
      <button type="button" class="pwa-banner-cta" data-pwa-install-action>
        ${actionText}
      </button>
      <button type="button" class="pwa-banner-close" aria-label="${t("closeLabel")}">&times;</button>
    `;

    document.body.appendChild(banner);

    banner
      .querySelector("[data-pwa-install-action]")
      ?.addEventListener("click", triggerInstall);

    banner.querySelector(".pwa-banner-close")?.addEventListener("click", () => {
      markBannerDismissed();
      banner.classList.remove("is-visible");
      setTimeout(() => banner.remove(), 260);
    });

    requestAnimationFrame(() => {
      banner.classList.add("is-visible");
    });
  }

  function hideInstallUI() {
    document.getElementById("pwa-install-banner")?.remove();
    document.getElementById("pwa-nav-install-btn")?.remove();
    document.getElementById("pwa-menu-install-btn")?.remove();
    document.getElementById("pwa-guide-modal")?.classList.remove("is-open");
  }

  function refreshLabels() {
    document.querySelectorAll("[data-pwa-label]").forEach((el) => {
      const key = el.getAttribute("data-pwa-label");
      if (key) el.textContent = t(key);
    });
    const navBtn = document.getElementById("pwa-nav-install-btn");
    if (navBtn) navBtn.title = t("navTitle");
    const cta = document.querySelector("#pwa-install-banner [data-pwa-install-action]");
    if (cta) {
      cta.textContent =
        deferredPrompt || !isIOSDevice() ? t("installNow") : t("guideBtn");
    }
  }

  // ---------- 5. Lắng nghe sự kiện hệ thống ----------
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e;
    const cta = document.querySelector("#pwa-install-banner [data-pwa-install-action]");
    if (cta) cta.textContent = t("installNow");
  });

  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    try {
      localStorage.setItem(INSTALLED_KEY, "1");
    } catch (_) {}
    hideInstallUI();
    window.Toast?.show?.(t("installedToast"), "success");
  });

  window.addEventListener("nuisap:langchange", refreshLabels);

  initServiceWorker();

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mountInstallTriggers);
  } else {
    mountInstallTriggers();
  }

  window.NuiSapPWA = {
    install: triggerInstall,
    openGuide: openGuideModal,
    isStandalone,
    getRegistration: () => swRegistration,
  };
})();
