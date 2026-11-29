// ============================================================
// NUISAP MAP – AUTH STATE, BOOKMARKS, LEADERBOARD & ITINERARY TRIGGER
// File: js/app/auth-bookmarks-ui.js
// ============================================================
import { AppState } from "./state.js";
import { escapeHTML } from "./utils.js";
import {
  openLocationSidebar,
  updateBookmarkButtonUI,
} from "./location-sidebar.js";

export async function checkGlobalAuth() {
  if (!AppState.supabase) return;
  try {
    const {
      data: { session },
    } = await AppState.supabase.auth.getSession();

    if (session) {
      AppState.currentAuthUser = session.user;

      const nameInput = document.getElementById("reviewer-name");
      if (nameInput) {
        nameInput.value =
          AppState.currentAuthUser.user_metadata?.full_name ||
          AppState.currentAuthUser.email.split("@")[0];
        nameInput.readOnly = true;
      }

      const { data: bmData } = await AppState.supabase
        .from("user_bookmarks")
        .select("location_id")
        .eq("user_id", AppState.currentAuthUser.id);
      if (bmData) {
        AppState.userBookmarkedIds = bmData.map((d) => d.location_id);
      }

      const { data: profileData } = await AppState.supabase
        .from("profiles")
        .select("role")
        .eq("id", AppState.currentAuthUser.id)
        .maybeSingle();

      if (
        profileData &&
        (profileData.role === "admin" || profileData.role === "manager")
      ) {
        const btnAdmin = document.getElementById("btn-admin");
        const adminSep = document.getElementById("admin-separator");
        if (btnAdmin) btnAdmin.style.display = "flex";
        if (adminSep) adminSep.style.display = "block";
      }
    }
  } catch (error) {
    console.error("Lỗi xác thực:", error);
  }
}

export function initAuthBookmarksUI() {
  if (
    window.AuthService &&
    typeof window.AuthService.initGlobalAuthListener === "function"
  ) {
    window.AuthService.initGlobalAuthListener({
      onSessionConfirmed() {
        checkGlobalAuth();
      },
    });
  }

  // Mở / đóng Modal Lộ trình & Chi phí
  document
    .getElementById("btn-open-itinerary")
    ?.addEventListener("click", () => {
      document.getElementById("itinerary-modal")?.classList.add("active");
    });

  document
    .getElementById("close-itinerary-modal")
    ?.addEventListener("click", () => {
      document.getElementById("itinerary-modal")?.classList.remove("active");
    });

  // Modal Bảng xếp hạng Check-in
  document
    .getElementById("btn-leaderboard-in")
    ?.addEventListener("click", async () => {
      document.getElementById("leaderboard-modal")?.classList.add("active");
      const listEl = document.getElementById("leaderboard-list");
      if (!listEl || !AppState.supabase) return;
      listEl.innerHTML =
        '<div style="text-align:center;"><i class="fa-solid fa-spinner fa-spin"></i></div>';

      const { data } = await AppState.supabase
        .from("check_ins")
        .select("user_name");
      if (data) {
        const counts = {};
        data.forEach((i) => {
          const name = i.user_name || "Ẩn danh";
          counts[name] = (counts[name] || 0) + 1;
        });
        const sorted = Object.keys(counts)
          .map((name) => ({ name, score: counts[name] }))
          .sort((a, b) => b.score - a.score);
        listEl.innerHTML = sorted
          .map(
            (u, i) =>
              `<li class="lb-item"><div class="lb-rank ${i < 3 ? "lb-rank-" + (i + 1) : ""}">${
                i < 3 ? '<i class="fa-solid fa-medal"></i>' : i + 1
              }</div><div class="lb-info"><p class="lb-name">${escapeHTML(
                u.name,
              )}</p></div><div class="lb-score">${u.score} Điểm</div></li>`,
          )
          .join("");
      }
    });

  document
    .getElementById("close-lb-modal")
    ?.addEventListener("click", () =>
      document.getElementById("leaderboard-modal")?.classList.remove("active"),
    );

  // Modal Địa điểm Đã lưu
  document
    .getElementById("btn-show-bookmarks")
    ?.addEventListener("click", () => {
      document.getElementById("bookmarks-modal")?.classList.add("active");
      const listEl = document.getElementById("bookmarks-list");
      if (!listEl) return;

      const bLocs = AppState.allLocations.filter((l) =>
        AppState.userBookmarkedIds.includes(l.id),
      );
      if (bLocs.length === 0) {
        listEl.innerHTML =
          "<div style='text-align:center; padding:15px; color:#64748b;'>Trống.</div>";
        return;
      }

      listEl.innerHTML = "";
      bLocs.forEach((loc) => {
        const li = document.createElement("li");
        li.innerHTML = `<div class="bm-info"><h4 class="bm-name">${escapeHTML(
          loc.properties.name,
        )}</h4><p class="bm-category">${escapeHTML(
          loc.properties.category,
        )}</p></div><button class="remove-bm"><i class="fa-solid fa-trash"></i></button>`;

        li.querySelector(".bm-info").onclick = () => {
          document
            .getElementById("bookmarks-modal")
            ?.classList.remove("active");
          AppState.map?.flyTo({ center: loc.geometry.coordinates, zoom: 15.5 });
          openLocationSidebar(loc);
        };

        li.querySelector(".remove-bm").onclick = async (e) => {
          e.stopPropagation();
          if (!AppState.currentAuthUser || !AppState.supabase) return;
          li.style.opacity = "0.5";
          const { error } = await AppState.supabase
            .from("user_bookmarks")
            .delete()
            .eq("user_id", AppState.currentAuthUser.id)
            .eq("location_id", loc.id);
          if (!error) {
            AppState.userBookmarkedIds = AppState.userBookmarkedIds.filter(
              (id) => id !== loc.id,
            );
            li.remove();
            if (AppState.activeLocationId === loc.id) updateBookmarkButtonUI();
          }
        };
        listEl.appendChild(li);
      });
    });

  document
    .getElementById("close-bm-modal")
    ?.addEventListener("click", () =>
      document.getElementById("bookmarks-modal")?.classList.remove("active"),
    );
}
