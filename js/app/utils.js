// ============================================================
// NUISAP MAP – PURE UTILITIES & UI HELPERS (js/app/utils.js)
// ============================================================

export const escapeHTML = (str) =>
  window.Phase2Engine
    ? window.Phase2Engine.escapeHTML(str)
    : String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");

export const sanitizeUrl = (url) => {
  if (window.Phase2Engine) return window.Phase2Engine.sanitizeUrl(url);
  const s = String(url || "").trim();
  if (/^javascript:/i.test(s) || /^data:/i.test(s) || /^vbscript:/i.test(s)) {
    return "";
  }
  return s;
};

// Thuật toán tính khoảng cách Haversine (km)
export function getDistanceFromLatLonInKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * (Math.PI / 180);
  const dLon = (lon2 - lon1) * (Math.PI / 180);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * (Math.PI / 180)) *
      Math.cos(lat2 * (Math.PI / 180)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

export function removeVietnameseTones(str) {
  return String(str || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function getLevenshteinDistance(a, b) {
  const m = [];
  for (let i = 0; i <= b.length; i++) m[i] = [i];
  for (let j = 0; j <= a.length; j++) m[0][j] = j;
  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      m[i][j] =
        b.charAt(i - 1) === a.charAt(j - 1)
          ? m[i - 1][j - 1]
          : Math.min(m[i - 1][j - 1] + 1, m[i][j - 1] + 1, m[i - 1][j] + 1);
    }
  }
  return m[b.length][a.length];
}

export function getFuzzyDistance(searchKey, target) {
  if (searchKey.length >= target.length) {
    return getLevenshteinDistance(searchKey, target);
  }
  let min = Infinity;
  for (let i = 0; i <= target.length - searchKey.length; i++) {
    const dist = getLevenshteinDistance(
      searchKey,
      target.substring(i, i + searchKey.length),
    );
    if (dist < min) min = dist;
  }
  return min;
}

export function updateAudioBtnUI(isPlaying) {
  const btn = document.getElementById("btn-audio");
  if (!btn) return;
  if (isPlaying) {
    btn.innerHTML = '<i class="fa-solid fa-stop"></i><span>Dừng</span>';
    btn.classList.add("active");
  } else {
    btn.innerHTML = '<i class="fa-solid fa-volume-high"></i><span>Nghe</span>';
    btn.classList.remove("active");
  }
}

export function removeLoadingScreen() {
  const loader = document.getElementById("global-loader");
  if (loader && loader.style.display !== "none") {
    loader.style.pointerEvents = "none";
    loader.style.opacity = "0";
    setTimeout(() => (loader.style.display = "none"), 300);
  }
}

// Sao chép liên kết vào Clipboard an toàn (có fallback cho môi trường HTTP nội bộ)
export async function copyTextToClipboard(text) {
  const value = String(text || "");
  if (!value) return false;

  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch (_) {}
  }

  try {
    const ta = document.createElement("textarea");
    ta.value = value;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    ta.style.pointerEvents = "none";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch (_) {
    return false;
  }
}
