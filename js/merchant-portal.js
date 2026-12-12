// ============================================================
// NUISAP MAP – MERCHANT SELF-SERVICE & VIETQR PORTAL (js/merchant-portal.js)
// Hỗ trợ:
//   1. Đăng ký cơ sở mới (merchant_applications)
//   2. Tạo đơn mua/gia hạn gói Ghim nổi bật (sponsorship_orders)
//   3. Sinh ảnh VietQR Quick Link điền sẵn số tiền & nội dung NSTV-<ID>-<4 số>
// ============================================================
(function () {
  "use strict";

  const esc = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  const fmtMoney = (n) =>
    new Intl.NumberFormat("vi-VN").format(Math.round(Number(n) || 0)) + " đ";

  const ZONE_LABELS = {
    ho_ong_thoai: "Hồ Ông Thoại – Đền thờ",
    truc_lam: "Thiền viện Trúc Lâm",
    trung_tam: "Trung tâm Núi Sập – Đồi Mộng Mơ",
  };

  function getVietQrConfig() {
    return (
      window.VIETQR_CONFIG || {
        packages: [
          { days: 7, amount: 50000, label_vi: "Gói 7 ngày", badge: "Dùng thử" },
          { days: 30, amount: 150000, label_vi: "Gói 30 ngày", badge: "Phổ biến", popular: true },
          { days: 90, amount: 390000, label_vi: "Gói Quý 90 ngày", badge: "Tiết kiệm" },
        ],
      }
    );
  }

  // Gọi Backend (Supabase Edge Function api-proxy) để lấy ảnh VietQR & thông tin tài khoản
  async function fetchVietQrFromBackend({ amount, transferContent }) {
    if (!window.supabaseClient?.functions) {
      throw new Error("Kết nối máy chủ thanh toán chưa sẵn sàng.");
    }
    const { data, error } = await window.supabaseClient.functions.invoke(
      "api-proxy",
      {
        body: {
          action: "vietqr",
          amount: Math.max(0, Math.round(Number(amount) || 0)),
          transferContent: transferContent || "",
        },
      },
    );
    if (error || !data?.qrDataUrl) {
      throw new Error(data?.error || error?.message || "Không thể tạo mã VietQR từ máy chủ.");
    }
    return data;
  }

  async function copyText(text, successMsg) {
    let ok = false;
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        ok = true;
      } catch (_) {}
    }
    if (!ok) {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand("copy");
        document.body.removeChild(ta);
      } catch (_) {}
    }
    if (ok) window.Toast?.show(successMsg || "Đã sao chép!", "success");
    else window.Toast?.show("Không thể sao chép tự động, vui lòng copy thủ công.", "warning");
  }

  const MerchantPortal = {
    supabase: null,
    user: null,
    role: "user",
    ownedAssets: [],
    selectedTarget: null,
    selectedPkgDays: 30,

    async init() {
      this.supabase = window.supabaseClient;
      if (!this.supabase) return;

      const {
        data: { session },
      } = await this.supabase.auth.getSession();

      const guestBox = document.getElementById("mer-guest-box");
      const authedRoot = document.getElementById("mer-authed-root");

      if (!session?.user) {
        if (guestBox) guestBox.style.display = "block";
        if (authedRoot) authedRoot.style.display = "none";
        return;
      }

      this.user = session.user;
      if (guestBox) guestBox.style.display = "none";
      if (authedRoot) authedRoot.style.display = "block";

      const { data: profile } = await this.supabase
        .from("profiles")
        .select("role")
        .eq("id", this.user.id)
        .maybeSingle();
      this.role = profile?.role || "user";

      this._bindEvents();
      await Promise.all([this.loadOwnedAssets(), this.loadHistory()]);
    },

    _switchTab(tabName) {
      document.querySelectorAll("[data-mer-tab]").forEach((btn) => {
        btn.classList.toggle("active", btn.getAttribute("data-mer-tab") === tabName);
      });
      ["assets", "apply", "history"].forEach((t) => {
        const el = document.getElementById(`mer-panel-${t}`);
        if (el) el.style.display = t === tabName ? "block" : "none";
      });
    },

    _bindEvents() {
      document.querySelectorAll("[data-mer-tab]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this._switchTab(btn.getAttribute("data-mer-tab"));
        });
      });

      document.getElementById("btn-mer-go-apply")?.addEventListener("click", () => {
        this._switchTab("apply");
      });

      // Đồng bộ danh mục theo loại hình (Địa điểm vs Đặc sản)
      const typeSelect = document.getElementById("ma-type");
      const catSelect = document.getElementById("ma-category");
      typeSelect?.addEventListener("change", () => {
        if (!catSelect) return;
        if (typeSelect.value === "specialty") {
          catSelect.innerHTML = `
            <option value="qua-bieu">Quà biếu đặc sản</option>
            <option value="an-vat">Món ăn vặt địa phương</option>
            <option value="nong-san">Nông sản Thoại Sơn</option>
            <option value="khac">Đặc sản khác</option>`;
        } else {
          catSelect.innerHTML = `
            <option value="Quán ăn">Quán ăn / Ẩm thực</option>
            <option value="Khách sạn">Khách sạn / Nhà nghỉ</option>
            <option value="Du lịch">Điểm tham quan / Dịch vụ</option>`;
        }
      });

      // Nút lấy GPS cho form đăng ký
      document.getElementById("btn-ma-gps")?.addEventListener("click", () => {
        if (!navigator.geolocation) {
          return window.Toast?.show("Trình duyệt không hỗ trợ GPS.", "warning");
        }
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            document.getElementById("ma-lat").value = pos.coords.latitude.toFixed(6);
            document.getElementById("ma-lng").value = pos.coords.longitude.toFixed(6);
            window.Toast?.show("Đã điền tọa độ GPS hiện tại!", "success");
          },
          () => window.Toast?.show("Không lấy được GPS, bạn có thể bỏ trống hoặc tự nhập.", "info"),
          { enableHighAccuracy: true, timeout: 6000 },
        );
      });

      // Gửi hồ sơ đăng ký cơ sở mới
      document.getElementById("mer-apply-form")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        await this._submitApplication();
      });

      // Đóng modal VietQR
      document.getElementById("mer-modal-close")?.addEventListener("click", () => {
        document.getElementById("mer-vietqr-modal")?.classList.remove("open");
      });
      document.getElementById("mer-vietqr-modal")?.addEventListener("click", (e) => {
        if (e.target.id === "mer-vietqr-modal") {
          e.currentTarget.classList.remove("open");
        }
      });

      // Nút tạo đơn VietQR
      document.getElementById("btn-mer-create-order")?.addEventListener("click", async () => {
        await this._createOrderAndShowQr();
      });

      document.getElementById("btn-copy-transfer")?.addEventListener("click", () => {
        const code = document.getElementById("mer-qr-content")?.textContent?.trim() || "";
        if (code) copyText(code, `Đã sao chép nội dung CK: ${code}`);
      });

      document.getElementById("btn-copy-acc")?.addEventListener("click", () => {
        const acc = document.getElementById("mer-qr-acc")?.textContent?.trim() || "";
        if (acc) copyText(acc, "Đã sao chép số tài khoản!");
      });
    },

    async loadOwnedAssets() {
      const listEl = document.getElementById("mer-assets-list");
      if (!listEl) return;
      listEl.innerHTML = `<div style="color:#64748b;font-size:13.5px;">Đang tải danh sách cơ sở...</div>`;

      let locQuery = this.supabase
        .from("locations")
        .select("id, name, status, zone, is_sponsored, sponsored_until, owner_id")
        .order("id", { ascending: false });

      let specQuery = this.supabase
        .from("specialties")
        .select("id, name, is_active, zone, is_featured, featured_until, owner_id")
        .order("created_at", { ascending: false });

      if (this.role !== "admin") {
        locQuery = locQuery.eq("owner_id", this.user.id);
        specQuery = specQuery.eq("owner_id", this.user.id);
      } else {
        locQuery = locQuery.limit(12);
        specQuery = specQuery.limit(12);
      }

      const [locRes, specRes] = await Promise.all([locQuery, specQuery]);
      const assets = [];

      (locRes.data || []).forEach((l) => {
        const expTs = l.sponsored_until ? new Date(l.sponsored_until).getTime() : 0;
        const activeBoost = l.is_sponsored === true && (!l.sponsored_until || expTs > Date.now());
        assets.push({
          target_type: "location",
          target_id: String(l.id),
          name: l.name,
          zone: l.zone || "ho_ong_thoai",
          is_public: l.status === "active",
          activeBoost,
          expiresAt: l.sponsored_until,
        });
      });

      (specRes.data || []).forEach((s) => {
        const expTs = s.featured_until ? new Date(s.featured_until).getTime() : 0;
        const activeBoost = s.is_featured === true && (!s.featured_until || expTs > Date.now());
        assets.push({
          target_type: "specialty",
          target_id: String(s.id),
          name: s.name,
          zone: s.zone || "ho_ong_thoai",
          is_public: s.is_active === true,
          activeBoost,
          expiresAt: s.featured_until,
        });
      });

      this.ownedAssets = assets;

      if (assets.length === 0) {
        listEl.innerHTML = `
          <div style="grid-column:1/-1;text-align:center;padding:24px;background:#fafafa;border-radius:8px;border:1px dashed #d1d5db;">
            <p style="margin:0 0 12px;color:#4b5563;font-size:14px;">
              Tài khoản của bạn hiện chưa có cơ sở hoặc đặc sản nào được gắn quyền sở hữu.
            </p>
            <button type="button" id="btn-empty-apply" class="mer-btn mer-btn-primary">
              Đăng ký cơ sở đầu tiên
            </button>
          </div>`;
        document.getElementById("btn-empty-apply")?.addEventListener("click", () => {
          this._switchTab("apply");
        });
        return;
      }

      listEl.innerHTML = "";
      assets.forEach((a) => {
        const expStr = a.expiresAt
          ? new Date(a.expiresAt).toLocaleDateString("vi-VN")
          : "Không giới hạn";
        const card = document.createElement("div");
        card.className = `mer-asset-item ${a.activeBoost ? "is-boosted" : ""}`;
        card.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
            <span class="mer-badge ${a.target_type === "specialty" ? "pending" : "approved"}">
              ${a.target_type === "specialty" ? "Đặc sản" : "Địa điểm"}
            </span>
            <span style="font-size:12px;color:#6b7280;">${esc(ZONE_LABELS[a.zone] || "Núi Sập")}</span>
          </div>
          <div style="font-weight:700;font-size:15px;color:#1f2937;">${esc(a.name)}</div>
          <div style="font-size:12.5px;color:${a.activeBoost ? "#0f766e" : "#6b7280"};">
            ${
              a.activeBoost
                ? `<strong>Đang Ghim nổi bật</strong> (hạn: ${esc(expStr)})`
                : `Chưa kích hoạt gói Ghim nổi bật`
            }
          </div>
          <div style="margin-top:auto;padding-top:6px;">
            <button type="button" class="mer-btn mer-btn-gold btn-open-boost" style="width:100%">
              ${a.activeBoost ? "Gia hạn thêm ngày" : "Đăng ký Ghim nổi bật"}
            </button>
          </div>
        `;
        card.querySelector(".btn-open-boost")?.addEventListener("click", () => {
          this.openBoostModal(a);
        });
        listEl.appendChild(card);
      });
    },

    openBoostModal(asset) {
      this.selectedTarget = asset;
      const cfg = getVietQrConfig();
      const pkgs = cfg.packages || [];
      this.selectedPkgDays = pkgs.find((p) => p.popular)?.days || pkgs[0]?.days || 30;

      document.getElementById("mer-modal-target-label").innerHTML =
        `Mục áp dụng: <strong>${esc(asset.name)}</strong> (${asset.target_type === "specialty" ? "Đặc sản" : "Địa điểm"})`;

      document.getElementById("mer-step-choose").style.display = "block";
      document.getElementById("mer-step-qr").style.display = "none";

      const renderPkgs = () => {
        const container = document.getElementById("mer-pkg-container");
        if (!container) return;
        container.innerHTML = "";
        pkgs.forEach((p) => {
          const isSel = Number(p.days) === Number(this.selectedPkgDays);
          const div = document.createElement("div");
          div.className = `mer-pkg-option ${isSel ? "selected" : ""}`;
          div.innerHTML = `
            <div>
              <div style="font-weight:700;font-size:14px;color:#0f172a;">
                ${esc(p.label_vi || `${p.days} ngày`)}
                ${p.badge ? `<span style="margin-left:6px;font-size:10.5px;background:#fef3c7;color:#92400e;padding:2px 7px;border-radius:999px;">${esc(p.badge)}</span>` : ""}
              </div>
              <div style="font-size:12px;color:#64748b;">Cộng dồn trực tiếp +${p.days} ngày ưu tiên đầu trang</div>
            </div>
            <div style="font-weight:800;font-size:15px;color:#b45309;white-space:nowrap;">
              ${fmtMoney(p.amount)}
            </div>
          `;
          div.addEventListener("click", () => {
            this.selectedPkgDays = p.days;
            renderPkgs();
          });
          container.appendChild(div);
        });
      };

      renderPkgs();
      document.getElementById("mer-vietqr-modal")?.classList.add("open");
    },

    async _createOrderAndShowQr() {
      if (!this.selectedTarget) return;
      const cfg = getVietQrConfig();
      const pkg = (cfg.packages || []).find((p) => Number(p.days) === Number(this.selectedPkgDays));
      if (!pkg) return;

      const btn = document.getElementById("btn-mer-create-order");
      btn.disabled = true;
      btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Đang khởi tạo mã đơn...';

      try {
        const { data, error } = await this.supabase
          .from("sponsorship_orders")
          .insert([
            {
              merchant_id: this.user.id,
              target_type: this.selectedTarget.target_type,
              target_id: this.selectedTarget.target_id,
              target_name: this.selectedTarget.name,
              package_days: pkg.days,
              amount: pkg.amount,
              // transfer_content sẽ được PostgreSQL Trigger ghi đè chuẩn NSTV-<ID>-<4 số>
              transfer_content: `TEMP-${Date.now()}`,
            },
          ])
          .select("*")
          .single();

        if (error) throw error;

        this._displayOrderVietQr(data);
        await this.loadHistory();
      } catch (err) {
        window.Toast?.show(
          err.message || "Chưa thể tạo đơn (hãy chắc chắn đã chạy SQL Migration 07).",
          "error",
        );
      } finally {
        btn.disabled = false;
        btn.textContent = "Tạo đơn & Nhận mã VietQR";
      }
    },

    async _displayOrderVietQr(order) {
      document.getElementById("mer-step-choose").style.display = "none";
      document.getElementById("mer-step-qr").style.display = "block";
      document.getElementById("mer-qr-img").removeAttribute("src");
      document.getElementById("mer-qr-bank").textContent = "Đang tải...";
      document.getElementById("mer-qr-acc").textContent = "...";
      document.getElementById("mer-qr-name").textContent = "...";
      document.getElementById("mer-qr-amount").textContent = fmtMoney(order.amount);
      document.getElementById("mer-qr-content").textContent = order.transfer_content;
      document.getElementById("mer-vietqr-modal")?.classList.add("open");

      try {
        const qrData = await fetchVietQrFromBackend({
          amount: order.amount,
          transferContent: order.transfer_content,
        });
        document.getElementById("mer-qr-img").src = qrData.qrDataUrl;
        document.getElementById("mer-qr-bank").textContent =
          qrData.bankName || qrData.bankId || "";
        document.getElementById("mer-qr-acc").textContent = qrData.accountNo || "";
        document.getElementById("mer-qr-name").textContent = qrData.accountName || "";
      } catch (err) {
        window.Toast?.show(
          err.message || "Không thể tải mã VietQR từ máy chủ.",
          "error",
        );
      }
    },

    async _submitApplication() {
      const btn = document.getElementById("btn-ma-submit");
      const latRaw = document.getElementById("ma-lat").value.trim().replace(",", ".");
      const lngRaw = document.getElementById("ma-lng").value.trim().replace(",", ".");
      const lat = latRaw ? parseFloat(latRaw) : null;
      const lng = lngRaw ? parseFloat(lngRaw) : null;

      const payload = {
        applicant_id: this.user.id,
        target_type: document.getElementById("ma-type").value,
        category_label: document.getElementById("ma-category").value,
        zone: document.getElementById("ma-zone").value,
        phone: document.getElementById("ma-phone").value.trim(),
        business_name: document.getElementById("ma-name").value.trim(),
        business_name_en: document.getElementById("ma-name-en").value.trim() || null,
        address: document.getElementById("ma-address").value.trim(),
        lat: Number.isFinite(lat) ? lat : null,
        lng: Number.isFinite(lng) ? lng : null,
        price_hint: document.getElementById("ma-price").value.trim() || null,
        image_url: document.getElementById("ma-image").value.trim() || null,
        description: document.getElementById("ma-desc").value.trim() || null,
        description_en: document.getElementById("ma-desc-en").value.trim() || null,
      };

      btn.disabled = true;
      btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Đang gửi hồ sơ...';

      try {
        const { error } = await this.supabase
          .from("merchant_applications")
          .insert([payload]);
        if (error) throw error;

        window.Toast?.show(
          "Đã gửi hồ sơ đăng ký! Ban quản trị sẽ xét duyệt sớm nhất.",
          "success",
        );
        document.getElementById("mer-apply-form")?.reset();
        await this.loadHistory();
        this._switchTab("history");
      } catch (err) {
        window.Toast?.show(
          err.message || "Lỗi gửi hồ sơ (kiểm tra SQL Migration 07).",
          "error",
        );
      } finally {
        btn.disabled = false;
        btn.textContent = "Gửi hồ sơ đăng ký";
      }
    },

    async loadHistory() {
      const ordersEl = document.getElementById("mer-orders-list");
      const appsEl = document.getElementById("mer-apps-list");
      if (!ordersEl || !appsEl) return;

      const [ordRes, appRes] = await Promise.all([
        this.supabase
          .from("sponsorship_orders")
          .select("*")
          .eq("merchant_id", this.user.id)
          .order("created_at", { ascending: false }),
        this.supabase
          .from("merchant_applications")
          .select("*")
          .eq("applicant_id", this.user.id)
          .order("created_at", { ascending: false }),
      ]);

      const orders = ordRes.data || [];
      if (orders.length === 0) {
        ordersEl.innerHTML = `<p style="color:#64748b;font-size:13px;">Chưa có đơn gói Ghim nổi bật nào.</p>`;
      } else {
        ordersEl.innerHTML = orders
          .map((o) => {
            const stLabel =
              o.status === "approved"
                ? "Đã kích hoạt"
                : o.status === "rejected"
                  ? "Từ chối"
                  : "Chờ xác nhận CK";
            return `
              <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;padding:12px;border:1px solid #e2e8f0;border-radius:12px;margin-bottom:8px;">
                <div>
                  <div style="font-weight:700;font-size:14px;">${esc(o.target_name)} (+${o.package_days} ngày)</div>
                  <div style="font-size:12px;color:#475569;">
                    Mã CK: <strong style="font-family:monospace;color:#92400e;">${esc(o.transfer_content)}</strong> • ${fmtMoney(o.amount)}
                  </div>
                </div>
                <div style="display:flex;align-items:center;gap:8px;">
                  <span class="mer-badge ${esc(o.status)}">${stLabel}</span>
                  ${
                    o.status === "pending"
                      ? `<button type="button" class="mer-btn mer-btn-outline btn-reopen-qr" data-order-id="${o.id}" style="padding:5px 10px;font-size:12px;"><i class="fa-solid fa-qrcode"></i> Mã QR</button>`
                      : ""
                  }
                </div>
              </div>`;
          })
          .join("");

        ordersEl.querySelectorAll(".btn-reopen-qr").forEach((btn) => {
          btn.addEventListener("click", () => {
            const oid = Number(btn.getAttribute("data-order-id"));
            const found = orders.find((x) => Number(x.id) === oid);
            if (found) {
              document.getElementById("mer-modal-target-label").innerHTML =
                `Đơn #${found.id}: <strong>${esc(found.target_name)}</strong> (+${found.package_days} ngày)`;
              this._displayOrderVietQr(found);
            }
          });
        });
      }

      const apps = appRes.data || [];
      if (apps.length === 0) {
        appsEl.innerHTML = `<p style="color:#64748b;font-size:13px;">Chưa có hồ sơ đăng ký cơ sở mới nào.</p>`;
      } else {
        appsEl.innerHTML = apps
          .map((a) => {
            const stLabel =
              a.status === "approved"
                ? "Đã duyệt & Hiển thị"
                : a.status === "rejected"
                  ? "Từ chối"
                  : "Đang chờ duyệt";
            return `
              <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;padding:12px;border:1px solid #e2e8f0;border-radius:12px;margin-bottom:8px;">
                <div>
                  <div style="font-weight:700;font-size:14px;">${esc(a.business_name)}</div>
                  <div style="font-size:12px;color:#64748b;">${esc(a.category_label)} • ${esc(ZONE_LABELS[a.zone] || a.zone)} • ${esc(a.address)}</div>
                </div>
                <span class="mer-badge ${esc(a.status)}">${stLabel}</span>
              </div>`;
          })
          .join("");
      }
    },
  };

  window.MerchantPortal = MerchantPortal;
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => MerchantPortal.init());
  } else {
    MerchantPortal.init();
  }
})();
