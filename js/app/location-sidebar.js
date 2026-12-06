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
    btn.innerHTML = `<i class="fa-solid fa-bookmark"></i> Đã lưu`;
  } else {
    btn.classList.remove("active");
    btn.innerHTML = `<i class="fa-regular fa-bookmark"></i> Lưu`;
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
        ${phone ? `<a href="tel:${escapeHTML(phone)}"><i class="fa-solid fa-phone"></i> ${escapeHTML(phone)}</a>` : ""}
        ${website ? `<a href="${sanitizeUrl(website)}" target="_blank" rel="noopener noreferrer"><i class="fa-solid fa-globe"></i> Website</a>` : ""}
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
    distanceTag.innerHTML = `<i class="fa-solid fa-location-arrow"></i> Cách ${dist.toFixed(1)} km`;
  } else {
    distanceTag.style.display = "none";
  }

  let images = ["https://placehold.co/600x400/ccc/white?text=No+Image"];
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
  indContainer.innerHTML = "";

  images.forEach((url, index) => {
    const safeSrc =
      sanitizeUrl(url) ||
      "https://placehold.co/600x400/ccc/white?text=No+Image";
    const img = document.createElement("img");
    img.src = safeSrc;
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

  if (synth && synth.speaking) synth.cancel();
  updateAudioBtnUI(false);
  document.getElementById("btn-audio").onclick = () => {
    if (!synth) return;
    if (synth.speaking && !synth.paused) {
      synth.pause();
      updateAudioBtnUI(false);
    } else if (synth.paused) {
      synth.resume();
      updateAudioBtnUI(true);
    } else {
      const textToRead = document.getElementById("sb-desc").textContent;
      if (!textToRead) return;
      AppState.currentUtterance = new SpeechSynthesisUtterance(textToRead);
      AppState.currentUtterance.lang = "vi-VN";
      AppState.currentUtterance.onend = () => updateAudioBtnUI(false);
      AppState.currentUtterance.onerror = () => updateAudioBtnUI(false);
      synth.speak(AppState.currentUtterance);
      updateAudioBtnUI(true);
    }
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
      btnCheckin.innerHTML = `<i class="fa-solid fa-map-pin"></i> Check-in`;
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
