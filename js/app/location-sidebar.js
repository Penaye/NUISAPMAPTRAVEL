// ============================================================
// NUISAP MAP – LOCATION SIDEBAR, CAROUSEL, TTS, CHECK-IN & BOOKMARK
// File: js/app/location-sidebar.js
// ============================================================
import { AppState, synth } from "./state.js";
import {
  escapeHTML,
  sanitizeUrl,
  getDistanceFromLatLonInKm,
  updateAudioBtnUI,
  copyTextToClipboard,
} from "./utils.js";
import { drawRoute } from "./routing.js";
import { loadLocationReviews, resetReviewForm } from "./reviews-ui.js";
import { loadLocationPrices } from "./price-report-ui.js";

// ── Fullscreen Image Lightbox Viewer (có Zoom & Kéo ảnh) ────
let lightboxState = {
  el: null,
  images: [],
  index: 0,
  caption: "",
  scale: 1,
  tx: 0,
  ty: 0,
};

function ensureLightboxDOM() {
  if (lightboxState.el) return lightboxState.el;

  const overlay = document.createElement("div");
  overlay.id = "img-lightbox-overlay";
  overlay.className = "img-lightbox-overlay";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", "Xem ảnh phóng to");
  overlay.innerHTML = `
    <div class="img-lightbox-topbar">
      <div class="img-lightbox-meta">
        <span id="img-lightbox-counter" class="img-lightbox-counter">1 / 1</span>
        <span id="img-lightbox-caption" class="img-lightbox-caption"></span>
      </div>
      <div class="img-lightbox-controls">
        <div class="img-lightbox-zoom-group" aria-label="Điều khiển thu phóng">
          <button type="button" id="img-lightbox-zoom-out" class="img-lightbox-tool-btn" title="Thu nhỏ (-)" aria-label="Thu nhỏ">
            <i class="fa-solid fa-magnifying-glass-minus"></i>
          </button>
          <button type="button" id="img-lightbox-zoom-reset" class="img-lightbox-tool-btn img-lightbox-zoom-label" title="Đặt lại 100%">
            100%
          </button>
          <button type="button" id="img-lightbox-zoom-in" class="img-lightbox-tool-btn" title="Phóng to (+)" aria-label="Phóng to">
            <i class="fa-solid fa-magnifying-glass-plus"></i>
          </button>
        </div>
        <button type="button" id="img-lightbox-close" class="img-lightbox-close" aria-label="Đóng ảnh">
          <i class="fa-solid fa-xmark"></i>
        </button>
      </div>
    </div>
    <button type="button" id="img-lightbox-prev" class="img-lightbox-nav prev" aria-label="Ảnh trước">
      <i class="fa-solid fa-chevron-left"></i>
    </button>
    <div class="img-lightbox-stage">
      <img id="img-lightbox-img" class="img-lightbox-img" alt="Ảnh địa điểm" />
    </div>
    <button type="button" id="img-lightbox-next" class="img-lightbox-nav next" aria-label="Ảnh tiếp theo">
      <i class="fa-solid fa-chevron-right"></i>
    </button>
  `;
  document.body.appendChild(overlay);

  const imgEl = overlay.querySelector("#img-lightbox-img");
  const zoomInBtn = overlay.querySelector("#img-lightbox-zoom-in");
  const zoomOutBtn = overlay.querySelector("#img-lightbox-zoom-out");
  const zoomResetBtn = overlay.querySelector("#img-lightbox-zoom-reset");

  const applyTransform = () => {
    if (!imgEl) return;
    if (lightboxState.scale <= 1) {
      lightboxState.scale = 1;
      lightboxState.tx = 0;
      lightboxState.ty = 0;
    }
    imgEl.style.transform = `translate3d(${lightboxState.tx}px, ${lightboxState.ty}px, 0) scale(${lightboxState.scale})`;
    imgEl.classList.toggle("is-zoomed", lightboxState.scale > 1);
    if (zoomResetBtn) {
      zoomResetBtn.textContent = `${Math.round(lightboxState.scale * 100)}%`;
    }
    if (zoomOutBtn) zoomOutBtn.disabled = lightboxState.scale <= 1;
    if (zoomInBtn) zoomInBtn.disabled = lightboxState.scale >= 3.5;
  };

  const resetZoom = () => {
    lightboxState.scale = 1;
    lightboxState.tx = 0;
    lightboxState.ty = 0;
    applyTransform();
  };

  const setZoom = (nextScale) => {
    lightboxState.scale = Math.min(3.5, Math.max(1, Number(nextScale.toFixed(2))));
    applyTransform();
  };

  const closeLightbox = () => {
    resetZoom();
    overlay.classList.remove("active");
  };

  const renderSlide = () => {
    const imgs = lightboxState.images;
    if (!imgs.length) return;
    const total = imgs.length;
    lightboxState.index = ((lightboxState.index % total) + total) % total;
    resetZoom();

    const counterEl = overlay.querySelector("#img-lightbox-counter");
    const captionEl = overlay.querySelector("#img-lightbox-caption");
    const prevBtn = overlay.querySelector("#img-lightbox-prev");
    const nextBtn = overlay.querySelector("#img-lightbox-next");

    if (imgEl) {
      imgEl.src = imgs[lightboxState.index];
      imgEl.alt = lightboxState.caption || "Ảnh địa điểm";
    }
    if (counterEl) {
      counterEl.textContent = `${lightboxState.index + 1} / ${total}`;
      counterEl.style.display = total > 1 ? "inline-block" : "none";
    }
    if (captionEl) captionEl.textContent = lightboxState.caption || "";
    if (prevBtn) prevBtn.style.display = total > 1 ? "flex" : "none";
    if (nextBtn) nextBtn.style.display = total > 1 ? "flex" : "none";
  };

  overlay._renderSlide = renderSlide;
  overlay._closeLightbox = closeLightbox;

  zoomInBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    setZoom(lightboxState.scale + 0.5);
  });
  zoomOutBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    setZoom(lightboxState.scale - 0.5);
  });
  zoomResetBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    resetZoom();
  });

  // Double-click vào ảnh để phóng to 200% / thu về 100%
  imgEl?.addEventListener("dblclick", (e) => {
    e.stopPropagation();
    setZoom(lightboxState.scale > 1 ? 1 : 2);
  });

  // Cuộn chuột để thu phóng
  overlay.addEventListener(
    "wheel",
    (e) => {
      if (!overlay.classList.contains("active")) return;
      e.preventDefault();
      setZoom(lightboxState.scale + (e.deltaY < 0 ? 0.25 : -0.25));
    },
    { passive: false },
  );

  // Kéo ảnh bằng chuột khi đang zoom
  let isDragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let origTx = 0;
  let origTy = 0;

  imgEl?.addEventListener("mousedown", (e) => {
    if (lightboxState.scale <= 1) return;
    e.preventDefault();
    isDragging = true;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    origTx = lightboxState.tx;
    origTy = lightboxState.ty;
    imgEl.classList.add("is-dragging");
  });

  window.addEventListener("mousemove", (e) => {
    if (!isDragging) return;
    lightboxState.tx = origTx + (e.clientX - dragStartX);
    lightboxState.ty = origTy + (e.clientY - dragStartY);
    applyTransform();
  });

  window.addEventListener("mouseup", () => {
    if (!isDragging) return;
    isDragging = false;
    imgEl?.classList.remove("is-dragging");
  });

  overlay.querySelector("#img-lightbox-close")?.addEventListener("click", closeLightbox);
  overlay.querySelector("#img-lightbox-prev")?.addEventListener("click", (e) => {
    e.stopPropagation();
    lightboxState.index -= 1;
    renderSlide();
  });
  overlay.querySelector("#img-lightbox-next")?.addEventListener("click", (e) => {
    e.stopPropagation();
    lightboxState.index += 1;
    renderSlide();
  });

  // Bấm vào nền tối để đóng
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay || e.target.classList.contains("img-lightbox-stage")) {
      closeLightbox();
    }
  });

  // Phím mũi tên, +/- và Esc
  document.addEventListener("keydown", (e) => {
    if (!overlay.classList.contains("active")) return;
    if (e.key === "Escape") closeLightbox();
    else if (e.key === "+" || e.key === "=") setZoom(lightboxState.scale + 0.5);
    else if (e.key === "-" || e.key === "_") setZoom(lightboxState.scale - 0.5);
    else if (e.key === "0") resetZoom();
    else if (e.key === "ArrowLeft" && lightboxState.images.length > 1) {
      lightboxState.index -= 1;
      renderSlide();
    } else if (e.key === "ArrowRight" && lightboxState.images.length > 1) {
      lightboxState.index += 1;
      renderSlide();
    }
  });

  // Vuốt trái/phải đổi ảnh khi ở 100%, kéo ảnh khi đang zoom
  let touchStartX = 0;
  let touchStartY = 0;
  let touchOrigTx = 0;
  let touchOrigTy = 0;

  overlay.addEventListener(
    "touchstart",
    (e) => {
      if (e.touches.length === 1) {
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
        touchOrigTx = lightboxState.tx;
        touchOrigTy = lightboxState.ty;
        if (lightboxState.scale > 1) imgEl?.classList.add("is-dragging");
      }
    },
    { passive: true },
  );

  overlay.addEventListener(
    "touchmove",
    (e) => {
      if (lightboxState.scale > 1 && e.touches.length === 1) {
        lightboxState.tx = touchOrigTx + (e.touches[0].clientX - touchStartX);
        lightboxState.ty = touchOrigTy + (e.touches[0].clientY - touchStartY);
        applyTransform();
      }
    },
    { passive: true },
  );

  overlay.addEventListener(
    "touchend",
    (e) => {
      imgEl?.classList.remove("is-dragging");
      if (lightboxState.scale > 1) return;
      if (lightboxState.images.length <= 1 || !e.changedTouches.length) return;
      const dx = e.changedTouches[0].clientX - touchStartX;
      if (Math.abs(dx) > 45) {
        lightboxState.index += dx < 0 ? 1 : -1;
        renderSlide();
      }
    },
    { passive: true },
  );

  lightboxState.el = overlay;
  return overlay;
}

export function openImageLightbox(images, startIndex = 0, caption = "") {
  const valid = (Array.isArray(images) ? images : [images])
    .map((u) => sanitizeUrl(u))
    .filter(Boolean);
  if (!valid.length) return;

  const overlay = ensureLightboxDOM();
  lightboxState.images = valid;
  lightboxState.index = Math.max(0, Math.min(valid.length - 1, Number(startIndex) || 0));
  lightboxState.caption = caption || "";
  overlay._renderSlide();
  overlay.classList.add("active");
}

window.openImageLightbox = openImageLightbox;

export function closeSidebar() {
  const sidebar = document.getElementById("info-sidebar");
  sidebar?.classList.remove("open");
  if (synth && synth.speaking) synth.cancel();
  updateAudioBtnUI(false);
  resetReviewForm();

  // Dọn tham số ?loc= trên thanh địa chỉ khi đóng sidebar mà không reload trang
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has("loc")) {
      url.searchParams.delete("loc");
      window.history.replaceState({}, "", url.pathname + url.search + url.hash);
    }
  } catch (_) {}
}

export function updateBookmarkButtonUI() {
  const btn = document.getElementById("btn-bookmark");
  if (!btn) return;
  if (AppState.userBookmarkedIds.includes(AppState.activeLocationId)) {
    btn.classList.add("active");
    btn.innerHTML = '<i class="fa-solid fa-bookmark"></i><span>Đã lưu</span>';
  } else {
    btn.classList.remove("active");
    btn.innerHTML = '<i class="fa-regular fa-bookmark"></i><span>Lưu</span>';
  }
}

export function openLocationSidebar(feature) {
  const sidebar = document.getElementById("info-sidebar");
  if (!sidebar || !feature) return;

  AppState.activeLocationFeature = feature;
  AppState.activeLocationId = feature.id || feature.properties.id;
  const localizedName = window.I18n
    ? window.I18n.pick(feature.properties, "name")
    : feature.properties.name;
  const localizedDesc = window.I18n
    ? window.I18n.pick(feature.properties, "description")
    : feature.properties.description;
  const localizedCat = window.I18n
    ? window.I18n.categoryLabel(feature.properties.category)
    : feature.properties.category;
  const zoneTag = window.I18n && feature.properties.zone
    ? ` • ${window.I18n.zoneLabel(feature.properties.zone)}`
    : "";

  AppState.activeLocationName = localizedName || "";

  // Đồng bộ URL Deep-link ?loc=<id> để người dùng có thể copy cả từ thanh địa chỉ
  try {
    if (AppState.activeLocationId !== null && AppState.activeLocationId !== undefined) {
      const url = new URL(window.location.href);
      url.searchParams.set("loc", String(AppState.activeLocationId));
      window.history.replaceState({}, "", url.pathname + url.search + url.hash);
    }
  } catch (_) {}

  loadLocationReviews(AppState.activeLocationId);
  loadLocationPrices(AppState.activeLocationId);

  document.getElementById("sb-title").textContent = localizedName;
  document.getElementById("sb-category").textContent = `${localizedCat}${zoneTag}`;
  document.getElementById("sb-desc").textContent = localizedDesc;

  // Sponsored badge
  const sponsoredBadgeEl = document.getElementById("sb-sponsored-badge");
  if (sponsoredBadgeEl) {
    sponsoredBadgeEl.style.display = feature.properties.isSponsored
      ? "inline-flex"
      : "none";
  }

  // Phone / Website contact info
  const sbContactEl = document.getElementById("sb-contact-info");
  if (sbContactEl) {
    const phone = feature.properties.phone;
    const website = feature.properties.website;
    if (phone || website) {
      sbContactEl.style.display = "flex";
      sbContactEl.innerHTML = `
        ${phone ? `<a href="tel:${escapeHTML(phone)}">Điện thoại: ${escapeHTML(phone)}</a>` : ""}
        ${website ? `<a href="${sanitizeUrl(website)}" target="_blank" rel="noopener noreferrer">Trang web</a>` : ""}
      `;
    } else {
      sbContactEl.style.display = "none";
    }
  }

  const distanceTag = document.getElementById("sb-distance");
  if (AppState.userLocation) {
    const dist = getDistanceFromLatLonInKm(
      AppState.userLocation[1],
      AppState.userLocation[0],
      feature.geometry.coordinates[1],
      feature.geometry.coordinates[0],
    );
    distanceTag.style.display = "inline-block";
    distanceTag.textContent = `Cách ${dist.toFixed(1)} km`;
  } else {
    distanceTag.style.display = "none";
  }

  const FALLBACK_IMG =
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='600' height='400' viewBox='0 0 600 400'%3E%3Crect width='600' height='400' fill='%23e2e8f0'/%3E%3Ctext x='50%25' y='50%25' dominant-baseline='middle' text-anchor='middle' fill='%2364748b' font-family='sans-serif' font-size='24'%3ECh%C6%B0a c%C3%B3 %E1%BA%A3nh%3C/text%3E%3C/svg%3E";
  let images = [FALLBACK_IMG];
  try {
    if (feature.properties.imageUrls) {
      images = JSON.parse(feature.properties.imageUrls);
    }
  } catch (_) {}

  const carouselContainer = document.getElementById("sb-carousel");
  const prevBtn = document.getElementById("sb-carousel-prev");
  const nextBtn = document.getElementById("sb-carousel-next");
  const indContainer = document.getElementById("sb-carousel-indicators");
  carouselContainer.innerHTML = "";
  carouselContainer.style.transform = "translateX(0%)";
  indContainer.innerHTML = "";

  const safeImages = images.map(
    (url) => sanitizeUrl(url) || FALLBACK_IMG,
  );

  safeImages.forEach((safeSrc, index) => {
    const img = document.createElement("img");
    img.src = safeSrc;
    img.alt = localizedName || "Ảnh địa điểm";
    img.title = "Bấm để xem ảnh lớn";
    img.addEventListener("click", () => {
      openImageLightbox(safeImages, index, localizedName || "");
    });
    carouselContainer.appendChild(img);
    const ind = document.createElement("div");
    ind.className = `indicator ${index === 0 ? "active" : ""}`;
    indContainer.appendChild(ind);
  });

  let currentSlide = 0;
  if (images.length > 1) {
    prevBtn.style.display = "flex";
    nextBtn.style.display = "flex";
    indContainer.style.display = "flex";
  } else {
    prevBtn.style.display = "none";
    nextBtn.style.display = "none";
    indContainer.style.display = "none";
  }

  const updateSlider = () => {
    carouselContainer.style.transform = `translateX(-${currentSlide * 100}%)`;
    Array.from(indContainer.children).forEach((dot, idx) =>
      dot.classList.toggle("active", idx === currentSlide),
    );
  };
  prevBtn.onclick = () => {
    currentSlide = currentSlide > 0 ? currentSlide - 1 : images.length - 1;
    updateSlider();
  };
  nextBtn.onclick = () => {
    currentSlide = currentSlide < images.length - 1 ? currentSlide + 1 : 0;
    updateSlider();
  };
  Array.from(indContainer.children).forEach(
    (dot, idx) =>
      (dot.onclick = () => {
        currentSlide = idx;
        updateSlider();
      }),
  );

  updateBookmarkButtonUI();

  if (synth && (synth.speaking || synth.paused)) synth.cancel();
  updateAudioBtnUI(false);
  document.getElementById("btn-audio").onclick = () => {
    if (!synth || typeof SpeechSynthesisUtterance === "undefined") {
      window.Toast?.show("Trình duyệt chưa hỗ trợ đọc thuyết minh.", "warning");
      return;
    }

    const audioBtn = document.getElementById("btn-audio");
    const isCurrentlyPlaying =
      audioBtn?.classList.contains("active") || synth.speaking;

    if (isCurrentlyPlaying) {
      synth.cancel();
      AppState.currentUtterance = null;
      updateAudioBtnUI(false);
      return;
    }

    const titleText = (document.getElementById("sb-title")?.textContent || "").trim();
    const catText = (document.getElementById("sb-category")?.textContent || "").trim();
    const descText = (document.getElementById("sb-desc")?.textContent || "").trim();
    const parts = [titleText, catText, descText].filter(Boolean);
    const textToRead = parts.join(". ");

    if (!textToRead) {
      window.Toast?.show("Địa điểm này chưa có nội dung thuyết minh.", "info");
      return;
    }

    synth.cancel();
    const utter = new SpeechSynthesisUtterance(textToRead);
    const isEn = window.I18n?.getLang?.() === "en";
    utter.lang = isEn ? "en-US" : "vi-VN";
    utter.rate = 0.98;

    const voices = synth.getVoices ? synth.getVoices() : [];
    const targetPrefix = isEn ? "en" : "vi";
    const matchedVoice = voices.find((v) =>
      String(v.lang || "").toLowerCase().startsWith(targetPrefix),
    );
    if (matchedVoice) utter.voice = matchedVoice;

    utter.onstart = () => updateAudioBtnUI(true);
    utter.onend = () => {
      AppState.currentUtterance = null;
      updateAudioBtnUI(false);
    };
    utter.onerror = (e) => {
      AppState.currentUtterance = null;
      updateAudioBtnUI(false);
      if (e?.error && e.error !== "canceled" && e.error !== "interrupted") {
        window.Toast?.show("Không thể phát giọng đọc trên thiết bị này.", "warning");
      }
    };

    AppState.currentUtterance = utter;
    updateAudioBtnUI(true);
    synth.speak(utter);
  };

  document.getElementById("btn-directions").onclick = () => {
    if (AppState.userLocation) {
      drawRoute(AppState.userLocation, feature.geometry.coordinates);
      if (window.innerWidth <= 768) closeSidebar();
    } else {
      window.open(
        `https://www.google.com/maps/dir/?api=1&destination=${feature.geometry.coordinates[1]},${feature.geometry.coordinates[0]}`,
        "_blank",
      );
    }
  };

  const btnCheckin = document.getElementById("btn-checkin");
  btnCheckin.onclick = async () => {
    if (!AppState.currentAuthUser) {
      return window.Toast?.show("Cần đăng nhập để Check-in!", "info");
    }
    if (!AppState.userLocation) {
      return window.Toast?.show("Đang dò tọa độ GPS...", "info");
    }
    btnCheckin.disabled = true;
    btnCheckin.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i>`;
    try {
      const { data, error } = await AppState.supabase.rpc("perform_check_in", {
        p_location_id: AppState.activeLocationId,
        p_lat: AppState.userLocation[1],
        p_lng: AppState.userLocation[0],
      });
      if (error) throw error;
      if (data.success) {
        window.AlertModal
          ? window.AlertModal.show("Thành Công!", data.message, "success")
          : window.Toast?.show(data.message, "success");
      } else {
        window.AlertModal
          ? window.AlertModal.show("Chưa đạt yêu cầu", data.message, "error")
          : window.Toast?.show(data.message, "error");
      }
    } catch (err) {
      console.error(err);
    } finally {
      btnCheckin.disabled = false;
      btnCheckin.innerHTML = '<i class="fa-solid fa-location-dot"></i><span>Check-in</span>';
    }
  };

  sidebar.scrollTop = 0;
  const sbContent = sidebar.querySelector(".sb-content");
  if (sbContent) sbContent.scrollTop = 0;
  sidebar.classList.add("open");
}

// Giữ hợp đồng biến toàn cục cho Chatbot & Itinerary
window.openLocationSidebar = openLocationSidebar;

export function initLocationSidebar() {
  const sidebar = document.getElementById("info-sidebar");
  let touchStartY = 0;
  let touchStartedOnScrollableTop = false;

  sidebar?.addEventListener(
    "touchstart",
    (e) => {
      touchStartY = e.changedTouches[0].screenY;
      // Chỉ cho phép vuốt xuống để đóng khi ngăn kéo đang cuộn ở đỉnh trên cùng
      touchStartedOnScrollableTop = sidebar.scrollTop <= 2;
    },
    { passive: true },
  );

  sidebar?.addEventListener(
    "touchend",
    (e) => {
      if (
        touchStartedOnScrollableTop &&
        e.changedTouches[0].screenY - touchStartY > 100
      ) {
        closeSidebar();
      }
    },
    { passive: true },
  );

  document
    .getElementById("close-sidebar")
    ?.addEventListener("click", closeSidebar);

  document
    .getElementById("btn-bookmark")
    ?.addEventListener("click", async () => {
      if (!AppState.currentAuthUser) {
        return window.Toast?.show("Cần đăng nhập!", "info");
      }
      const btn = document.getElementById("btn-bookmark");
      const isBookmarked = AppState.userBookmarkedIds.includes(
        AppState.activeLocationId,
      );
      btn.disabled = true;
      if (isBookmarked) {
        const { error } = await AppState.supabase
          .from("user_bookmarks")
          .delete()
          .eq("user_id", AppState.currentAuthUser.id)
          .eq("location_id", AppState.activeLocationId);
        if (!error) {
          AppState.userBookmarkedIds = AppState.userBookmarkedIds.filter(
            (id) => id !== AppState.activeLocationId,
          );
        }
      } else {
        const { error } = await AppState.supabase
          .from("user_bookmarks")
          .insert([
            {
              user_id: AppState.currentAuthUser.id,
              location_id: AppState.activeLocationId,
            },
          ]);
        if (!error) {
          AppState.userBookmarkedIds.push(AppState.activeLocationId);
        }
      }
      btn.disabled = false;
      updateBookmarkButtonUI();
    });

  document
    .getElementById("btn-copy-loc-link")
    ?.addEventListener("click", async () => {
      if (
        AppState.activeLocationId === null ||
        AppState.activeLocationId === undefined
      ) {
        return;
      }
      const shareUrl = new URL(
        `index.html?loc=${encodeURIComponent(AppState.activeLocationId)}`,
        window.location.href,
      ).href;
      const copied = await copyTextToClipboard(shareUrl);
      if (copied) {
        window.Toast?.show("Đã sao chép liên kết địa điểm!", "success");
      } else {
        window.Toast?.show("Không thể sao chép tự động, vui lòng copy trên thanh địa chỉ.", "warning");
      }
    });
}
