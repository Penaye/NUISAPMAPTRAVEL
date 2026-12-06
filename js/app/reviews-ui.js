// ============================================================
// NUISAP MAP – LOCATION REVIEWS & MULTI-IMAGE UPLOAD (js/app/reviews-ui.js)
// ============================================================
import { AppState } from "./state.js";
import { escapeHTML, sanitizeUrl } from "./utils.js";

const MAX_REVIEW_IMAGE_SIZE = 5 * 1024 * 1024; // 5MB
const MAX_REVIEW_IMAGE_COUNT = 5;

export async function loadLocationReviews(locId) {
  const listEl = document.getElementById("reviews-list");
  const countEl = document.getElementById("review-count");
  if (!listEl) return;

  if (navigator.onLine === false || !AppState.supabase) {
    if (countEl) countEl.textContent = "–";
    listEl.innerHTML =
      "<p style='color:#64748b; font-size:13px;'>Đang ngoại tuyến — bình luận mới nhất sẽ hiển thị khi có mạng.</p>";
    window.OfflineCache?.syncOnlineOnlyButtons?.(true);
    return;
  }

  listEl.innerHTML =
    '<div style="text-align:center;"><i class="fa-solid fa-spinner fa-spin"></i></div>';

  try {
    const { data } = await AppState.supabase
      .from("reviews")
      .select("*")
      .eq("location_id", locId)
      .order("created_at", { ascending: false });

    const reviews = data || [];
    if (countEl) countEl.textContent = reviews.length;

    if (reviews.length === 0) {
      listEl.innerHTML =
        "<p style='color:#64748b; font-size:14px;'>Chưa có đánh giá.</p>";
      return;
    }

    listEl.innerHTML = "";
    reviews.forEach((r) => {
      const itemDiv = document.createElement("div");
      itemDiv.className = "review-item";

      const ratingCount = Math.min(5, Math.max(1, parseInt(r.rating) || 5));
      itemDiv.innerHTML = `
        <div class="review-header">
          <span class="reviewer-name">${escapeHTML(r.guest_name)}</span>
          <span class="review-stars">${"⭐".repeat(ratingCount)}</span>
        </div>
        <p class="review-comment">${escapeHTML(r.comment)}</p>
      `;

      if (r.image_url) {
        let urls = [];
        try {
          const parsed = JSON.parse(r.image_url);
          urls = Array.isArray(parsed) ? parsed : [r.image_url];
        } catch (_) {
          urls = [r.image_url];
        }

        const validUrls = urls
          .map((u) => sanitizeUrl(u))
          .filter((u) => u !== "");

        if (validUrls.length > 0) {
          const grid = document.createElement("div");
          grid.className = "review-images-grid";
          validUrls.forEach((safeUrl, idx) => {
            const img = document.createElement("img");
            img.src = safeUrl;
            img.className = "review-image-display";
            img.style.marginTop = "0";
            img.style.cursor = "zoom-in";
            img.title = "Bấm để xem ảnh lớn";
            img.addEventListener("click", () => {
              if (typeof window.openImageLightbox === "function") {
                window.openImageLightbox(
                  validUrls,
                  idx,
                  `Ảnh đánh giá của ${r.guest_name || "du khách"}`,
                );
              } else {
                window.open(safeUrl, "_blank", "noopener,noreferrer");
              }
            });
            grid.appendChild(img);
          });
          itemDiv.appendChild(grid);
        }
      }

      listEl.appendChild(itemDiv);
    });
  } catch (_) {
    listEl.innerHTML = "Lỗi tải đánh giá.";
  }
}

export function resetReviewForm() {
  const reviewText = document.getElementById("review-text");
  const reviewRating = document.getElementById("review-rating");
  const fileNameSpan = document.getElementById("review-file-name");

  if (reviewText) reviewText.value = "";
  if (reviewRating) reviewRating.value = "5";
  AppState.selectedReviewFiles = [];
  renderReviewImagePreviews();

  if (fileNameSpan) fileNameSpan.textContent = "Đính kèm ảnh (Tùy chọn)";
}

function renderReviewImagePreviews() {
  const container = document.getElementById("review-image-preview-container");
  if (!container) return;
  container.innerHTML = "";

  AppState.selectedReviewFiles.forEach((file, index) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const wrap = document.createElement("div");
      wrap.className = "review-img-wrap";
      const img = document.createElement("img");
      img.src = e.target.result;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "remove-review-img-btn";
      btn.innerHTML = '<i class="fa-solid fa-xmark"></i>';
      btn.onclick = () => {
        AppState.selectedReviewFiles.splice(index, 1);
        renderReviewImagePreviews();
        const fileNameSpan = document.getElementById("review-file-name");
        if (fileNameSpan) {
          fileNameSpan.textContent =
            AppState.selectedReviewFiles.length > 0
              ? `Đã chọn ${AppState.selectedReviewFiles.length} ảnh`
              : "Đính kèm ảnh (Tùy chọn)";
        }
      };
      wrap.appendChild(img);
      wrap.appendChild(btn);
      container.appendChild(wrap);
    };
    reader.readAsDataURL(file);
  });
}

export function initReviewsUI() {
  const reviewImgInput = document.getElementById("review-image");
  reviewImgInput?.addEventListener("change", (e) => {
    const incoming = Array.from(e.target.files);

    const oversized = incoming.filter((f) => f.size > MAX_REVIEW_IMAGE_SIZE);
    if (oversized.length > 0) {
      window.Toast?.show(
        `Ảnh "${oversized[0].name}" vượt quá 5MB. Vui lòng chọn ảnh nhỏ hơn.`,
        "warning",
      );
    }
    const valid = incoming.filter((f) => f.size <= MAX_REVIEW_IMAGE_SIZE);

    const combined = AppState.selectedReviewFiles.concat(valid);
    if (combined.length > MAX_REVIEW_IMAGE_COUNT) {
      window.Toast?.show(
        `Tối đa ${MAX_REVIEW_IMAGE_COUNT} ảnh mỗi đánh giá.`,
        "warning",
      );
      AppState.selectedReviewFiles = combined.slice(0, MAX_REVIEW_IMAGE_COUNT);
    } else {
      AppState.selectedReviewFiles = combined;
    }

    const fileNameSpan = document.getElementById("review-file-name");
    if (fileNameSpan) {
      fileNameSpan.textContent =
        AppState.selectedReviewFiles.length > 0
          ? `Đã chọn ${AppState.selectedReviewFiles.length} ảnh`
          : "Đính kèm ảnh (Tùy chọn)";
    }

    renderReviewImagePreviews();
    e.target.value = "";
  });

  document
    .getElementById("submit-review-btn")
    ?.addEventListener("click", async () => {
      if (!AppState.activeLocationId || !AppState.supabase) return;
      const btn = document.getElementById("submit-review-btn");
      const name = document.getElementById("reviewer-name").value.trim();
      const comment = document.getElementById("review-text").value.trim();

      if (!navigator.onLine) {
        return window.Toast?.show("Mất kết nối mạng!", "error");
      }
      if (!name || !comment) {
        return window.Toast?.show("Vui lòng nhập tên và bình luận!", "info");
      }

      btn.innerHTML =
        '<i class="fa-solid fa-spinner fa-spin"></i> Đang xử lý...';
      btn.disabled = true;

      let uploadedUrls = [];

      if (AppState.selectedReviewFiles.length > 0) {
        const statusEl = document.getElementById("review-upload-status");
        if (statusEl) statusEl.style.display = "block";

        const uploadPromises = AppState.selectedReviewFiles.map(async (file) => {
          const fileExt = file.name.split(".").pop().toLowerCase();
          const allowedExts = ["jpg", "jpeg", "png", "webp", "gif"];
          if (!allowedExts.includes(fileExt)) return null;
          const fileName = `${Date.now()}_${Math.random().toString(36).substring(7)}.${fileExt}`;
          const { error } = await AppState.supabase.storage
            .from("review-images")
            .upload(fileName, file);
          if (!error) {
            return AppState.supabase.storage
              .from("review-images")
              .getPublicUrl(fileName).data.publicUrl;
          }
          return null;
        });

        const results = await Promise.all(uploadPromises);
        uploadedUrls = results.filter((url) => url !== null);
        if (statusEl) statusEl.style.display = "none";

        const failedCount =
          AppState.selectedReviewFiles.length - uploadedUrls.length;
        if (failedCount > 0) {
          window.Toast?.show(
            `${failedCount} ảnh không thể upload (sai định dạng hoặc lỗi mạng).`,
            "warning",
          );
        }
      }

      const finalImageUrlStr =
        uploadedUrls.length > 0 ? JSON.stringify(uploadedUrls) : null;

      const { error } = await AppState.supabase.from("reviews").insert([
        {
          location_id: AppState.activeLocationId,
          guest_name: name,
          rating:
            parseInt(document.getElementById("review-rating").value) || 5,
          comment: comment,
          user_id: AppState.currentAuthUser?.id || null,
          image_url: finalImageUrlStr,
        },
      ]);

      btn.innerHTML = '<i class="fa-solid fa-paper-plane"></i> Gửi Đánh Giá';
      btn.disabled = false;

      if (!error) {
        resetReviewForm();
        loadLocationReviews(AppState.activeLocationId);
        window.Toast?.show("Cảm ơn đánh giá của bạn!", "success");
      } else {
        window.Toast?.show("Lỗi: " + error.message, "error");
      }
    });
}
