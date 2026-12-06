// ============================================================
// NUISAP MAP – QUẢN LÝ ĐẶC SẢN ADMIN (js/admin-specialties.js)
// CRUD đầy đủ, quản lý gói Ghim nổi bật (cảnh báo hết hạn),
// bật/tắt nhanh trên bảng & thống kê View / Click mua hàng.
// ============================================================
(function () {
  "use strict";

  const SPECIALTY_BUCKET = "specialties-images";
  const MAX_RAW_IMAGE_BYTES = 10 * 1024 * 1024; // 10MB
  const TARGET_WEBP_BYTES = 150 * 1024; // 150KB
  const MAX_IMAGE_WIDTH = 1200;
  const ALLOWED_IMAGE_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);
  const ALLOWED_IMAGE_EXT = /\.(jpe?g|png|webp)$/i;

  const FALLBACK_THUMB =
    "data:image/svg+xml;charset=UTF-8," +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80" viewBox="0 0 80 80">
        <rect width="80" height="80" fill="#fef3c7"/>
        <text x="40" y="48" text-anchor="middle" font-size="28">🌾</text>
      </svg>`,
    );

  const CATEGORY_NAMES = {
    "qua-bieu": "Quà biếu",
    "an-vat": "Ăn vặt",
    "nong-san": "Nông sản",
    khac: "Khác",
  };

  const esc = (str) =>
    String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  function validateHttpImageUrl(raw) {
    const s = String(raw || "").trim();
    if (!s) return { ok: true, value: null };
    try {
      const u = new URL(s);
      if (u.protocol === "http:" || u.protocol === "https:") {
        return { ok: true, value: u.href };
      }
    } catch (_) {}
    return { ok: false, error: "Link ảnh chỉ chấp nhận giao thức http:// hoặc https://!" };
  }

  function validateContactLink(raw) {
    const s = String(raw || "").trim();
    if (!s) return { ok: true, value: null };
    if (/^tel:[+\d\s().-]{3,25}$/i.test(s)) {
      return { ok: true, value: s.replace(/\s+/g, "") };
    }
    try {
      const u = new URL(s);
      if (u.protocol === "http:" || u.protocol === "https:") {
        return { ok: true, value: u.href };
      }
    } catch (_) {}
    return {
      ok: false,
      error: "Link liên hệ/mua hàng chỉ chấp nhận http://, https:// hoặc tel:!",
    };
  }

  function toDatetimeLocalValue(isoStr) {
    if (!isoStr) return "";
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return "";
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
      d.getHours(),
    )}:${pad(d.getMinutes())}`;
  }

  function formatKB(bytes) {
    return `${(Number(bytes || 0) / 1024).toFixed(1)} KB`;
  }

  // Rút trích bucket + object path từ public URL Supabase (hỗ trợ cả bucket dự phòng)
  function extractStorageInfo(publicUrl) {
    if (!publicUrl || typeof publicUrl !== "string") return null;
    const buckets = [SPECIALTY_BUCKET, "location-images", "review-images"];
    for (const b of buckets) {
      const marker = `/storage/v1/object/public/${b}/`;
      const idx = publicUrl.indexOf(marker);
      if (idx !== -1) {
        const rawPath = publicUrl.slice(idx + marker.length).split("?")[0];
        try {
          return { bucket: b, path: decodeURIComponent(rawPath) };
        } catch (_) {
          return { bucket: b, path: rawPath };
        }
      }
    }
    return null;
  }

  function extractStoragePath(publicUrl) {
    const info = extractStorageInfo(publicUrl);
    return info ? info.path : null;
  }

  function validateRawImageFile(file) {
    if (!file) return { ok: false, error: "Chưa chọn file ảnh." };
    const typeOk =
      ALLOWED_IMAGE_MIME.has((file.type || "").toLowerCase()) ||
      ALLOWED_IMAGE_EXT.test(file.name || "");
    if (!typeOk) {
      return {
        ok: false,
        error: "Chỉ chấp nhận ảnh định dạng JPG, PNG hoặc WebP!",
      };
    }
    if (file.size > MAX_RAW_IMAGE_BYTES) {
      return {
        ok: false,
        error: "Ảnh gốc vượt quá giới hạn 10MB. Vui lòng chọn ảnh nhẹ hơn!",
      };
    }
    return { ok: true };
  }

  function canvasToBlob(canvas, mime, quality) {
    return new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error("Trình duyệt không hỗ trợ nén ảnh WebP."));
        },
        mime,
        quality,
      );
    });
  }

  // Nén & resize ảnh bằng HTML5 <canvas> sang WebP <= 150KB
  async function compressImageToWebP(
    file,
    { maxWidth = MAX_IMAGE_WIDTH, maxBytes = TARGET_WEBP_BYTES } = {},
  ) {
    const check = validateRawImageFile(file);
    if (!check.ok) throw new Error(check.error);

    const img = await new Promise((resolve, reject) => {
      const objectUrl = URL.createObjectURL(file);
      const el = new Image();
      el.onload = () => {
        URL.revokeObjectURL(objectUrl);
        resolve(el);
      };
      el.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error("Không thể đọc dữ liệu ảnh. Vui lòng thử ảnh khác!"));
      };
      el.src = objectUrl;
    });

    let targetW = img.naturalWidth || img.width;
    let targetH = img.naturalHeight || img.height;
    if (targetW > maxWidth) {
      targetH = Math.round((targetH * maxWidth) / targetW);
      targetW = maxWidth;
    }

    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");

    const drawScaled = (w, h) => {
      canvas.width = Math.max(1, w);
      canvas.height = Math.max(1, h);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    };

    drawScaled(targetW, targetH);

    // Tự điều chỉnh quality giảm dần để đạt <= 150KB
    const qualities = [0.85, 0.75, 0.65, 0.55, 0.45, 0.35];
    let blob = null;
    for (const q of qualities) {
      blob = await canvasToBlob(canvas, "image/webp", q);
      if (blob.size <= maxBytes) break;
    }

    // Nếu ảnh quá nhiều chi tiết vẫn > 150KB, thu nhỏ nhẹ độ phân giải rồi nén lại
    let scalePass = 0;
    while (blob && blob.size > maxBytes && scalePass < 3 && targetW > 480) {
      scalePass++;
      targetW = Math.round(targetW * 0.8);
      targetH = Math.round(targetH * 0.8);
      drawScaled(targetW, targetH);
      blob = await canvasToBlob(canvas, "image/webp", 0.55);
    }

    const baseName =
      String(file.name || "specialty")
        .replace(/\.[^.]+$/, "")
        .replace(/[^a-zA-Z0-9_-]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 40) || "specialty";

    return {
      blob,
      fileName: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${baseName}.webp`,
      width: canvas.width,
      height: canvas.height,
      sizeBytes: blob.size,
      originalBytes: file.size,
    };
  }

  function formatViDate(isoStr) {
    if (!isoStr) return "Không giới hạn";
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return "Không hợp lệ";
    return d.toLocaleDateString("vi-VN", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  }

  const AdminSpecialties = {
    items: [],
    filterStatus: "all",
    searchKeyword: "",
    isSaving: false,
    initialized: false,
    pendingImage: null, // { blob, fileName, width, height, sizeBytes, originalBytes, previewUrl }
    editingOldImageUrl: null,

    get db() {
      return window.DashboardApp?.supabase || window.supabaseClient;
    },

    init() {
      if (!document.getElementById("view-manage-specialties")) return;
      if (!this.initialized) {
        this.initialized = true;
        this._bindEvents();
      }
      this.loadList();
    },

    _bindEvents() {
      document
        .getElementById("btn-add-specialty")
        ?.addEventListener("click", () => this.openModal(null));

      document
        .getElementById("close-specialty-modal")
        ?.addEventListener("click", () => this.closeModal());

      document
        .getElementById("cancel-specialty-btn")
        ?.addEventListener("click", () => this.closeModal());

      document
        .getElementById("specialty-form")
        ?.addEventListener("submit", (e) => this._handleSave(e));

      document
        .getElementById("spec-image-file")
        ?.addEventListener("change", (e) => this._handleImageFileSelect(e));

      document
        .getElementById("spec-remove-image-btn")
        ?.addEventListener("click", () => this._clearSelectedImage());

      document
        .getElementById("spec-image-url")
        ?.addEventListener("input", (e) => {
          const val = (e.target.value || "").trim();
          if (val) {
            this._revokePendingPreview();
            this.pendingImage = null;
            const fileInput = document.getElementById("spec-image-file");
            if (fileInput) fileInput.value = "";
            const check = validateHttpImageUrl(val);
            if (check.ok && check.value) {
              this._setImagePreview(check.value, "Đang dùng link ảnh ngoài.");
            }
          } else if (!this.pendingImage) {
            this._setImagePreview(null);
          }
        });

      // Filter buttons
      document.querySelectorAll(".spec-admin-filter-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          document
            .querySelectorAll(".spec-admin-filter-btn")
            .forEach((b) => b.classList.remove("active"));
          btn.classList.add("active");
          this.filterStatus = btn.dataset.status || "all";
          this._renderTable();
        });
      });

      // Debounced search
      let timer = null;
      document
        .getElementById("spec-admin-search")
        ?.addEventListener("input", (e) => {
          clearTimeout(timer);
          timer = setTimeout(() => {
            this.searchKeyword = (e.target.value || "").trim().toLowerCase();
            this._renderTable();
          }, 220);
        });

      // Bật/tắt hiển thị ô chọn ngày hết hạn ghim trong modal
      const featCheckbox = document.getElementById("spec-is-featured");
      const untilWrap = document.getElementById("spec-featured-until-wrap");
      featCheckbox?.addEventListener("change", () => {
        if (untilWrap) {
          untilWrap.style.display = featCheckbox.checked ? "block" : "none";
        }
      });

      // Các nút chọn nhanh thời hạn ghim (+7 ngày, +30 ngày, Không thời hạn)
      document.querySelectorAll(".spec-preset-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const days = parseInt(btn.dataset.days || "0", 10);
          const untilInput = document.getElementById("spec-featured-until");
          if (!untilInput) return;
          if (!days) {
            untilInput.value = "";
          } else {
            const target = new Date(Date.now() + days * 86400000);
            untilInput.value = toDatetimeLocalValue(target.toISOString());
          }
        });
      });

      // Event delegation cho bảng danh sách
      const tbody = document.getElementById("specialties-table-body");
      tbody?.addEventListener("change", (e) => {
        const toggle = e.target.closest(".js-spec-toggle");
        if (!toggle) return;
        const id = toggle.dataset.id;
        const field = toggle.dataset.field;
        this._handleQuickToggle(id, field, toggle.checked, toggle);
      });

      tbody?.addEventListener("click", (e) => {
        const qrBtn = e.target.closest(".js-spec-qr");
        if (qrBtn) {
          const item = this.items.find((x) => x.id === qrBtn.dataset.id);
          if (item && window.AdminQRModal) {
            window.AdminQRModal.openForSpecialty(item);
          }
          return;
        }
        const editBtn = e.target.closest(".js-spec-edit");
        if (editBtn) {
          const item = this.items.find((x) => x.id === editBtn.dataset.id);
          if (item) this.openModal(item);
          return;
        }
        const delBtn = e.target.closest(".js-spec-delete");
        if (delBtn) {
          const item = this.items.find((x) => x.id === delBtn.dataset.id);
          if (item) this._handleDelete(item, delBtn);
        }
      });
    },

    async loadList() {
      const tbody = document.getElementById("specialties-table-body");
      if (!tbody || !this.db) return;

      tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;padding:28px;color:#64748b;">
        <i class="fa-solid fa-spinner fa-spin"></i> Đang tải danh sách đặc sản...
      </td></tr>`;

      try {
        const { data, error } = await this.db
          .from("specialties")
          .select("*")
          .order("created_at", { ascending: false });

        if (error) throw error;

        this.items = Array.isArray(data) ? data : [];
        this._updateStatsSummary();
        this._renderTable();
      } catch (err) {
        console.error("[AdminSpecialties] Lỗi tải bảng specialties:", err);
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;padding:24px;color:#dc2626;">
          Không thể tải dữ liệu đặc sản (${esc(
            err.message || "Hãy kiểm tra đã chạy file 03_specialties.sql trên Supabase chưa",
          )}).
        </td></tr>`;
      }
    },

    _isFeaturedValid(item) {
      if (!item.is_featured) return false;
      if (!item.featured_until) return true;
      return new Date(item.featured_until).getTime() >= Date.now();
    },

    _isFeaturedExpired(item) {
      if (!item.is_featured || !item.featured_until) return false;
      return new Date(item.featured_until).getTime() < Date.now();
    },

    _updateStatsSummary() {
      const total = this.items.length;
      const activeFeatured = this.items.filter(
        (x) => x.is_active && this._isFeaturedValid(x),
      ).length;
      const totalViews = this.items.reduce((s, x) => s + (Number(x.view_count) || 0), 0);
      const totalClicks = this.items.reduce((s, x) => s + (Number(x.click_count) || 0), 0);

      const setEl = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.textContent = Number(val).toLocaleString("vi-VN");
      };
      setEl("spec-stat-total", total);
      setEl("spec-stat-featured", activeFeatured);
      setEl("spec-stat-views", totalViews);
      setEl("spec-stat-clicks", totalClicks);
    },

    _renderTable() {
      const tbody = document.getElementById("specialties-table-body");
      if (!tbody) return;

      const filtered = this.items.filter((item) => {
        if (this.filterStatus === "featured" && !this._isFeaturedValid(item)) return false;
        if (this.filterStatus === "expired" && !this._isFeaturedExpired(item)) return false;
        if (this.filterStatus === "inactive" && item.is_active !== false) return false;

        if (this.searchKeyword) {
          const hay = `${item.name || ""} ${item.seller_name || ""} ${
            item.address || ""
          }`.toLowerCase();
          if (!hay.includes(this.searchKeyword)) return false;
        }
        return true;
      });

      if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;padding:26px;color:#64748b;">
          Chưa có đặc sản nào khớp bộ lọc hiện tại.
        </td></tr>`;
        return;
      }

      tbody.innerHTML = filtered
        .map((item) => {
          const validImg = validateHttpImageUrl(item.image_url);
          const thumbSrc = validImg.ok && validImg.value ? validImg.value : FALLBACK_THUMB;
          const catLabel = CATEGORY_NAMES[item.category] || item.category;
          const expired = this._isFeaturedExpired(item);
          const validFeat = this._isFeaturedValid(item);

          let pinMetaHtml = `<span class="spec-pin-meta" style="color:#94a3b8;">Chưa ghim</span>`;
          if (item.is_featured) {
            if (expired) {
              pinMetaHtml = `<span class="spec-pin-meta expired" title="Đã hết hạn ghim, tự động xếp xuống dưới">
                <i class="fa-solid fa-triangle-exclamation"></i> Hết hạn: ${esc(
                  formatViDate(item.featured_until),
                )}
              </span>`;
            } else if (validFeat) {
              pinMetaHtml = `<span class="spec-pin-meta valid">
                <i class="fa-solid fa-star"></i> ${
                  item.featured_until
                    ? `Đến: ${esc(formatViDate(item.featured_until))}`
                    : "Không giới hạn"
                }
              </span>`;
            }
          }

          return `
            <tr>
              <td>
                <img src="${esc(thumbSrc)}" alt="${esc(
                  item.name,
                )}" class="spec-admin-thumb" onerror="this.onerror=null;this.src='${FALLBACK_THUMB}';" />
              </td>
              <td>
                <div style="font-weight:700;color:#0f172a;">${esc(item.name)}</div>
                <span class="status-badge" style="background:#e0f2fe;color:#0369a1;display:inline-block;margin-top:4px;">
                  ${esc(catLabel)}
                </span>
              </td>
              <td>
                <div style="font-weight:700;color:#059669;font-size:13px;">${esc(
                  item.price_range,
                )}</div>
                <div style="font-size:12.5px;color:#475569;margin-top:2px;">
                  <i class="fa-solid fa-store" style="color:#94a3b8;"></i> ${esc(
                    item.seller_name,
                  )}
                </div>
              </td>
              <td>
                <label class="spec-switch featured" title="Bật/tắt Ghim nổi bật">
                  <input type="checkbox" class="js-spec-toggle" data-id="${esc(
                    item.id,
                  )}" data-field="is_featured" ${item.is_featured ? "checked" : ""} />
                  <span class="spec-slider"></span>
                </label>
                ${pinMetaHtml}
              </td>
              <td>
                <label class="spec-switch" title="Bật/tắt hiển thị công khai">
                  <input type="checkbox" class="js-spec-toggle" data-id="${esc(
                    item.id,
                  )}" data-field="is_active" ${item.is_active ? "checked" : ""} />
                  <span class="spec-slider"></span>
                </label>
                <span style="display:block;font-size:11px;margin-top:4px;color:${
                  item.is_active ? "#059669" : "#94a3b8"
                };font-weight:600;">
                  ${item.is_active ? "Đang hiện" : "Đang ẩn"}
                </span>
              </td>
              <td>
                <div style="display:flex;flex-direction:column;gap:5px;align-items:flex-start;">
                  <span class="spec-stat-pill views" title="Lượt mở xem chi tiết">
                    <i class="fa-solid fa-eye"></i> ${Number(item.view_count || 0).toLocaleString(
                      "vi-VN",
                    )} xem
                  </span>
                  <span class="spec-stat-pill clicks" title="Lượt bấm Liên hệ / Mua ngay">
                    <i class="fa-solid fa-bag-shopping"></i> ${Number(
                      item.click_count || 0,
                    ).toLocaleString("vi-VN")} mua
                  </span>
                </div>
              </td>
              <td>
                <div class="action-cell">
                  <button type="button" class="btn-icon js-spec-qr" data-id="${esc(
                    item.id,
                  )}" style="color:#2563eb;" title="Tạo mã QR in tại quầy">
                    <i class="fa-solid fa-qrcode"></i>
                  </button>
                  <button type="button" class="btn-icon edit js-spec-edit" data-id="${esc(
                    item.id,
                  )}" title="Chỉnh sửa">
                    <i class="fa-solid fa-pen-to-square"></i>
                  </button>
                  <button type="button" class="btn-icon delete js-spec-delete" data-id="${esc(
                    item.id,
                  )}" title="Xóa đặc sản">
                    <i class="fa-solid fa-trash"></i>
                  </button>
                </div>
              </td>
            </tr>`;
        })
        .join("");
    },

    async _handleQuickToggle(id, field, checked, inputEl) {
      if (!id || !["is_active", "is_featured"].includes(field) || !this.db) return;
      inputEl.disabled = true;

      const payload = { [field]: checked };
      // Nếu bật ghim nhanh trên bảng mà gói ghim trước đó đã hết hạn, tự gia hạn mặc định +30 ngày
      const targetItem = this.items.find((x) => x.id === id);
      if (field === "is_featured" && checked && targetItem && this._isFeaturedExpired(targetItem)) {
        payload.featured_until = new Date(Date.now() + 30 * 86400000).toISOString();
      }

      try {
        const { error } = await this.db
          .from("specialties")
          .update(payload)
          .eq("id", id);

        if (error) throw error;

        if (targetItem) {
          Object.assign(targetItem, payload);
        }
        this._updateStatsSummary();
        this._renderTable();
        window.Toast?.show(
          field === "is_featured"
            ? checked
              ? "Đã bật Ghim nổi bật!"
              : "Đã tắt Ghim nổi bật."
            : checked
              ? "Đã hiển thị đặc sản công khai."
              : "Đã ẩn đặc sản.",
          "success",
        );
      } catch (err) {
        inputEl.checked = !checked;
        inputEl.disabled = false;
        window.Toast?.show("Lỗi cập nhật trạng thái: " + (err.message || ""), "error");
      }
    },

    openModal(item = null) {
      const modal = document.getElementById("specialty-modal");
      const form = document.getElementById("specialty-form");
      if (!modal || !form) return;

      form.reset();
      this._revokePendingPreview();
      this.pendingImage = null;
      this.editingOldImageUrl = item?.image_url || null;

      document.getElementById("spec-id").value = item?.id || "";
      document.getElementById("specialty-modal-title").textContent = item
        ? "Chỉnh sửa Đặc sản"
        : "Thêm Đặc sản mới";

      document.getElementById("spec-name").value = item?.name || "";
      const specNameEnEl = document.getElementById("spec-name-en");
      if (specNameEnEl) specNameEnEl.value = item?.name_en || "";
      const specZoneEl = document.getElementById("spec-zone");
      if (specZoneEl) specZoneEl.value = item?.zone || "ho_ong_thoai";
      document.getElementById("spec-category").value = item?.category || "qua-bieu";
      document.getElementById("spec-price-range").value = item?.price_range || "";
      const specPriceEnEl = document.getElementById("spec-price-range-en");
      if (specPriceEnEl) specPriceEnEl.value = item?.price_range_en || "";
      document.getElementById("spec-seller-name").value = item?.seller_name || "";
      document.getElementById("spec-address").value = item?.address || "";
      document.getElementById("spec-lat").value =
        item?.lat !== null && item?.lat !== undefined ? item.lat : "";
      document.getElementById("spec-lng").value =
        item?.lng !== null && item?.lng !== undefined ? item.lng : "";
      document.getElementById("spec-image-url").value = item?.image_url || "";
      document.getElementById("spec-contact-link").value = item?.contact_link || "";
      document.getElementById("spec-description").value = item?.description || "";
      const specDescEnEl = document.getElementById("spec-description-en");
      if (specDescEnEl) specDescEnEl.value = item?.description_en || "";

      const validInitImg = validateHttpImageUrl(item?.image_url);
      if (validInitImg.ok && validInitImg.value) {
        const isStorage = Boolean(extractStoragePath(validInitImg.value));
        this._setImagePreview(
          validInitImg.value,
          isStorage
            ? "Ảnh đang lưu trên Supabase Storage."
            : "Đang dùng link ảnh ngoài.",
        );
      } else {
        this._setImagePreview(null);
      }

      const isFeaturedEl = document.getElementById("spec-is-featured");
      const untilWrap = document.getElementById("spec-featured-until-wrap");
      const untilInput = document.getElementById("spec-featured-until");
      const isActiveEl = document.getElementById("spec-is-active");

      isFeaturedEl.checked = Boolean(item?.is_featured);
      untilWrap.style.display = isFeaturedEl.checked ? "block" : "none";
      untilInput.value = toDatetimeLocalValue(item?.featured_until);
      isActiveEl.checked = item ? Boolean(item.is_active) : true;

      modal.classList.add("active");

      // Khởi tạo / cập nhật bộ chọn vị trí 2 chế độ (Pin trên bản đồ / Tọa độ)
      setTimeout(() => {
        window.DashboardMap?.initSpecialtyPicker?.(item?.lat, item?.lng);
      }, 150);
    },

    closeModal() {
      this._revokePendingPreview();
      this.pendingImage = null;
      document.getElementById("specialty-modal")?.classList.remove("active");
    },

    _revokePendingPreview() {
      if (this.pendingImage?.previewUrl) {
        URL.revokeObjectURL(this.pendingImage.previewUrl);
      }
    },

    _setImagePreview(src, metaText = null) {
      const previewEl = document.getElementById("spec-image-preview");
      const placeholderEl = document.getElementById("spec-upload-placeholder");
      const removeBtn = document.getElementById("spec-remove-image-btn");
      const metaEl = document.getElementById("spec-image-meta");

      if (src) {
        if (previewEl) {
          previewEl.src = src;
          previewEl.style.display = "block";
        }
        if (placeholderEl) placeholderEl.style.display = "none";
        if (removeBtn) removeBtn.style.display = "inline-flex";
      } else {
        if (previewEl) {
          previewEl.removeAttribute("src");
          previewEl.style.display = "none";
        }
        if (placeholderEl) placeholderEl.style.display = "flex";
        if (removeBtn) removeBtn.style.display = "none";
      }

      if (metaEl) {
        metaEl.textContent =
          metaText ||
          "Hỗ trợ JPG, PNG, WebP (gốc ≤ 10MB). Tự động tối ưu WebP ≤ 150KB trước khi tải lên.";
      }
    },

    _clearSelectedImage() {
      this._revokePendingPreview();
      this.pendingImage = null;
      const fileInput = document.getElementById("spec-image-file");
      const urlInput = document.getElementById("spec-image-url");
      if (fileInput) fileInput.value = "";
      if (urlInput) urlInput.value = "";
      this._setImagePreview(null);
    },

    async _handleImageFileSelect(e) {
      const file = e.target.files?.[0];
      if (!file) return;

      const metaEl = document.getElementById("spec-image-meta");
      if (metaEl) {
        metaEl.innerHTML =
          '<i class="fa-solid fa-spinner fa-spin"></i> Đang nén ảnh sang WebP...';
      }

      try {
        const compressed = await compressImageToWebP(file);
        this._revokePendingPreview();
        const previewUrl = URL.createObjectURL(compressed.blob);
        this.pendingImage = { ...compressed, previewUrl };

        const urlInput = document.getElementById("spec-image-url");
        if (urlInput) urlInput.value = "";

        this._setImagePreview(
          previewUrl,
          `Đã nén WebP (${compressed.width}×${compressed.height}px): ${formatKB(
            compressed.originalBytes,
          )} → ${formatKB(compressed.sizeBytes)}`,
        );
      } catch (err) {
        e.target.value = "";
        window.Toast?.show(err.message || "Không thể xử lý ảnh.", "warning");
        const fallbackUrl = document.getElementById("spec-image-url")?.value.trim();
        this._setImagePreview(fallbackUrl || null);
      }
    },

    async _removeStorageImageIfOwned(imageUrl) {
      const info = extractStorageInfo(imageUrl);
      if (!info || !this.db) return;
      try {
        const { error } = await this.db.storage
          .from(info.bucket)
          .remove([info.path]);
        if (error) {
          console.warn("[AdminSpecialties] Không thể xóa ảnh cũ trên Storage:", error.message);
        }
      } catch (err) {
        console.warn("[AdminSpecialties] Lỗi xóa ảnh Storage:", err);
      }
    },

    // Tải ảnh lên bucket chính specialties-images; nếu chưa tạo bucket thì tự dự phòng sang location-images
    async _uploadSpecialtyBlob(fileName, blob) {
      const candidates = [
        { bucket: SPECIALTY_BUCKET, path: fileName },
        { bucket: "location-images", path: `specialties_${fileName}` },
        { bucket: "review-images", path: `specialties_${fileName}` },
      ];
      let lastErr = null;
      for (const target of candidates) {
        const { error } = await this.db.storage
          .from(target.bucket)
          .upload(target.path, blob, {
            contentType: "image/webp",
            cacheControl: "31536000",
            upsert: false,
          });
        if (!error) {
          const { data } = this.db.storage
            .from(target.bucket)
            .getPublicUrl(target.path);
          return data.publicUrl;
        }
        lastErr = error;
        console.warn(
          `[AdminSpecialties] Upload vào "${target.bucket}" thất bại (${error.message}), thử bucket dự phòng...`,
        );
      }
      throw lastErr || new Error("Không thể tải ảnh lên Supabase Storage.");
    },

    async _handleSave(e) {
      e.preventDefault();
      if (this.isSaving || !this.db) return;

      const id = document.getElementById("spec-id").value.trim();
      const name = document.getElementById("spec-name").value.trim();
      const category = document.getElementById("spec-category").value;
      const price_range = document.getElementById("spec-price-range").value.trim();
      const seller_name = document.getElementById("spec-seller-name").value.trim();
      const address = document.getElementById("spec-address").value.trim();
      const latRaw = document.getElementById("spec-lat").value.trim();
      const lngRaw = document.getElementById("spec-lng").value.trim();
      const imageRaw = document.getElementById("spec-image-url").value.trim();
      const contactRaw = document.getElementById("spec-contact-link").value.trim();
      const description = document.getElementById("spec-description").value.trim();
      const is_featured = document.getElementById("spec-is-featured").checked;
      const untilRaw = document.getElementById("spec-featured-until").value;
      const is_active = document.getElementById("spec-is-active").checked;

      if (!name || !price_range || !seller_name || !address) {
        window.Toast?.show("Vui lòng điền đầy đủ các trường bắt buộc (*)!", "warning");
        return;
      }

      const imgCheck = this.pendingImage
        ? { ok: true, value: null }
        : validateHttpImageUrl(imageRaw);
      if (!imgCheck.ok) {
        window.Toast?.show(imgCheck.error, "warning");
        return;
      }

      const contactCheck = validateContactLink(contactRaw);
      if (!contactCheck.ok) {
        window.Toast?.show(contactCheck.error, "warning");
        return;
      }

      let lat = null;
      let lng = null;
      if (latRaw !== "" || lngRaw !== "") {
        const coordCheck = window.DashboardMap?.normalizeCoordPair
          ? window.DashboardMap.normalizeCoordPair(latRaw, lngRaw)
          : {
              empty: false,
              ok:
                Number.isFinite(parseFloat(latRaw.replace(/,/g, "."))) &&
                Number.isFinite(parseFloat(lngRaw.replace(/,/g, "."))),
              lat: parseFloat(latRaw.replace(/,/g, ".")),
              lng: parseFloat(lngRaw.replace(/,/g, ".")),
            };

        if (!coordCheck.ok || coordCheck.lat === null || coordCheck.lng === null) {
          window.Toast?.show(
            "Tọa độ Vĩ độ / Kinh độ không hợp lệ (hãy để trống cả hai hoặc chọn/nhập đúng tọa độ)!",
            "warning",
          );
          return;
        }
        lat = coordCheck.lat;
        lng = coordCheck.lng;
      }

      let featured_until = null;
      if (is_featured && untilRaw) {
        const parsedDate = new Date(untilRaw);
        if (Number.isNaN(parsedDate.getTime())) {
          window.Toast?.show("Ngày hết hạn ghim không hợp lệ!", "warning");
          return;
        }
        featured_until = parsedDate.toISOString();
      }

      const payload = {
        name,
        name_en: document.getElementById("spec-name-en")?.value.trim() || null,
        zone: document.getElementById("spec-zone")?.value || "ho_ong_thoai",
        category,
        price_range,
        price_range_en:
          document.getElementById("spec-price-range-en")?.value.trim() || null,
        description: description || null,
        description_en:
          document.getElementById("spec-description-en")?.value.trim() || null,
        image_url: imgCheck.value,
        seller_name,
        address,
        lat,
        lng,
        contact_link: contactCheck.value,
        is_featured,
        featured_until,
        is_active,
      };

      const saveBtn = document.getElementById("save-specialty-btn");
      const originalHtml = saveBtn ? saveBtn.innerHTML : "";
      this.isSaving = true;
      if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Đang lưu...';
      }

      let newlyUploadedUrl = null;
      try {
        if (this.pendingImage) {
          if (saveBtn) {
            saveBtn.innerHTML =
              '<i class="fa-solid fa-spinner fa-spin"></i> Đang tải ảnh lên...';
          }
          newlyUploadedUrl = await this._uploadSpecialtyBlob(
            this.pendingImage.fileName,
            this.pendingImage.blob,
          );
          payload.image_url = newlyUploadedUrl;
        }

        const execSave = async (dataObj) =>
          id
            ? await this.db.from("specialties").update(dataObj).eq("id", id)
            : await this.db.from("specialties").insert([dataObj]);

        let res = await execSave(payload);
        if (
          res.error &&
          /name_en|zone|price_range_en|description_en|column/i.test(res.error.message || "")
        ) {
          const fallbackPayload = { ...payload };
          delete fallbackPayload.name_en;
          delete fallbackPayload.zone;
          delete fallbackPayload.price_range_en;
          delete fallbackPayload.description_en;
          res = await execSave(fallbackPayload);
        }
        if (res.error) throw res.error;

        // Dọn ảnh cũ trên Storage nếu Admin thay ảnh mới hoặc xóa ảnh
        if (
          id &&
          this.editingOldImageUrl &&
          this.editingOldImageUrl !== payload.image_url
        ) {
          await this._removeStorageImageIfOwned(this.editingOldImageUrl);
        }

        window.Toast?.show(
          id ? "Đã cập nhật đặc sản thành công!" : "Đã thêm đặc sản mới thành công!",
          "success",
        );
        this.closeModal();
        await this.loadList();
      } catch (err) {
        // Nếu upload ảnh mới xong nhưng lưu DB lỗi -> xóa file mồ côi vừa upload
        if (newlyUploadedUrl) {
          await this._removeStorageImageIfOwned(newlyUploadedUrl);
        }
        window.Toast?.show("Lỗi khi lưu đặc sản: " + (err.message || ""), "error");
      } finally {
        this.isSaving = false;
        if (saveBtn) {
          saveBtn.disabled = false;
          saveBtn.innerHTML = originalHtml;
        }
      }
    },

    async _handleDelete(item, btnEl) {
      if (!item || !this.db) return;
      const confirmed = window.ConfirmModal
        ? await window.ConfirmModal.show(
            `Bạn có chắc chắn muốn xóa đặc sản "${item.name}" của "${item.seller_name}"?`,
            "Xóa đặc sản",
            "Hủy",
            "danger",
          )
        : false;

      if (!confirmed) return;

      btnEl.disabled = true;
      btnEl.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>';

      try {
        const { error } = await this.db.from("specialties").delete().eq("id", item.id);
        if (error) throw error;

        if (item.image_url) {
          await this._removeStorageImageIfOwned(item.image_url);
        }

        this.items = this.items.filter((x) => x.id !== item.id);
        this._updateStatsSummary();
        this._renderTable();
        window.Toast?.show(`Đã xóa "${item.name}"!`, "success");
      } catch (err) {
        btnEl.disabled = false;
        btnEl.innerHTML = '<i class="fa-solid fa-trash"></i>';
        window.Toast?.show("Không thể xóa đặc sản: " + (err.message || ""), "error");
      }
    },
  };

  window.AdminSpecialties = AdminSpecialties;
})();
