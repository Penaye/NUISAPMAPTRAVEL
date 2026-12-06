/* =====================================================================
   NUISAPMAPTRAVEL – motion.js (v3)
   Chuyển động tinh tế, cuộn-hiện tự nhiên, phản hồi nút bấm & thanh điều hướng.
   Không can thiệp sự kiện kéo/chạm của bản đồ #map.
   ===================================================================== */
(function () {
  "use strict";
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const REVEAL_SELECTORS = [
    ".hero-copy",
    ".hero-photo",
    ".split-heading",
    ".editorial-body > p",
    ".tier-list li",
    ".principle-row",
    ".spec-cell",
    ".about-cta-panel",
    ".spec-hero-copy",
    ".spec-hero-action",
    ".spec-card",
    ".mer-hero",
    ".mer-card",
    ".mer-asset-item",
    ".chart-card",
    ".table-container",
    ".profile-wrapper .card.reviews-section",
    ".section-header",
  ].join(", ");

  let io = null;

  function attachReveal(root = document) {
    if (reduce || !("IntersectionObserver" in window)) return;
    if (!io) {
      io = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              entry.target.classList.add("in");
              io.unobserve(entry.target);
            }
          });
        },
        { threshold: 0.08, rootMargin: "0px 0px -24px 0px" },
      );
    }

    root.querySelectorAll(REVEAL_SELECTORS).forEach((el, idx) => {
      if (el.dataset.revealBound === "1") return;
      el.dataset.revealBound = "1";
      el.style.setProperty("--d", `${(idx % 5) * 55}ms`);
      el.classList.add("reveal");
      io.observe(el);
    });
  }

  /* Theo dõi các danh sách render động (Đặc sản, Tiểu thương) */
  function observeDynamicLists() {
    if (reduce || !("MutationObserver" in window)) return;
    ["spec-list", "mer-assets-list"].forEach((id) => {
      const container = document.getElementById(id);
      if (!container) return;
      new MutationObserver(() => attachReveal(container)).observe(container, {
        childList: true,
      });
    });
  }

  /* Đếm số mượt cho bảng thống kê quản trị */
  function animateNumber(el, to) {
    const from = parseFloat(el.dataset.prev || "0") || 0;
    if (from === to || reduce) {
      el.textContent = to;
      el.dataset.prev = to;
      return;
    }
    const dur = 750;
    const t0 = performance.now();
    const isInt = Number.isInteger(to);
    (function tick(t) {
      const p = Math.min((t - t0) / dur, 1);
      const k = 1 - Math.pow(1 - p, 3);
      const v = from + (to - from) * k;
      el.textContent = isInt ? Math.round(v) : v.toFixed(1);
      if (p < 1) requestAnimationFrame(tick);
      else el.dataset.prev = to;
    })(t0);
  }

  function initCounters() {
    document.querySelectorAll(".stat-num").forEach((el) => {
      let busy = false;
      new MutationObserver(() => {
        if (busy) return;
        if (!/^\d+(\.\d+)?$/.test(el.textContent.trim())) return;
        const n = parseFloat(el.textContent);
        if (isNaN(n) || String(n) === el.dataset.prev) return;
        busy = true;
        animateNumber(el, n);
        setTimeout(() => (busy = false), 850);
      }).observe(el, { childList: true, characterData: true, subtree: true });
    });
  }

  /* Hiệu ứng gợn nhẹ khi bấm nút hành động chính */
  function initRipple() {
    if (reduce) return;
    const sel =
      ".modern-submit-btn, .btn-primary, .iti-btn-primary, .iti-btn-success, .button-submit, .btn-save, .about-btn.primary, .mer-btn-primary";
    document.addEventListener(
      "pointerdown",
      (e) => {
        if (e.target.closest("#map")) return;
        const b = e.target.closest(sel);
        if (!b || b.disabled) return;
        const cs = getComputedStyle(b);
        if (cs.position === "static") b.style.position = "relative";
        b.style.overflow = "hidden";
        const r = b.getBoundingClientRect();
        const s = Math.max(r.width, r.height) * 0.65;
        const d = document.createElement("span");
        d.className = "ripple-dot";
        d.style.cssText = `width:${s}px;height:${s}px;left:${e.clientX - r.left - s / 2}px;top:${e.clientY - r.top - s / 2}px`;
        b.appendChild(d);
        setTimeout(() => d.remove(), 600);
      },
      { passive: true },
    );
  }

  /* Tuyết rơi nhẹ nhàng trên thanh điều hướng đầu trang (không cản chuột) */
  function initHeaderSnow() {
    if (reduce) return;
    const nav = document.querySelector(".site-navbar");
    if (!nav || nav.querySelector(".xmas-header-snow")) return;

    const layer = document.createElement("div");
    layer.className = "xmas-header-snow";
    layer.setAttribute("aria-hidden", "true");

    const flakeSvg =
      '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"><path d="M8 1.5v13M1.5 8h13M3.4 3.4l9.2 9.2M12.6 3.4l-9.2 9.2"/></svg>';

    const count = 20;
    for (let i = 0; i < count; i++) {
      const item = document.createElement("span");
      const isFlake = i % 3 === 0;
      item.className = isFlake ? "xmas-snow-item is-flake" : "xmas-snow-item is-dot";
      if (isFlake) item.innerHTML = flakeSvg;

      const left = ((i * 100) / count + (i % 5) * 1.1).toFixed(1);
      const dur = (6.5 + (i % 6) * 1.15).toFixed(2);
      const delay = (-1 * ((i * 1.37) % 9)).toFixed(2);
      const size = isFlake ? 8 + (i % 4) * 1.5 : 2.5 + (i % 3) * 1.1;
      const drift = (i % 2 === 0 ? 1 : -1) * (8 + (i % 4) * 4);

      item.style.cssText = `left:${left}%;width:${size}px;height:${size}px;animation-duration:${dur}s;animation-delay:${delay}s;--snow-drift:${drift}px;`;
      layer.appendChild(item);
    }

    nav.insertBefore(layer, nav.firstChild);
  }

  /* Đổ bóng nhẹ cho thanh điều hướng khi cuộn trang */
  function initNavbar() {
    const nav = document.querySelector(".site-navbar");
    if (!nav) return;
    window.addEventListener(
      "scroll",
      () => nav.classList.toggle("scrolled", window.scrollY > 8),
      { passive: true },
    );
  }

  function boot() {
    initHeaderSnow();
    attachReveal(document);
    observeDynamicLists();
    initCounters();
    initRipple();
    initNavbar();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
