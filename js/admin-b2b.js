// ============================================================
// NUISAP MAP – ADMIN 1-TAP VIETQR & MERCHANT APPROVAL (js/admin-b2b.js)
// Xử lý:
//   1. Xác nhận đã nhận tiền VietQR 1 chạm -> gọi RPC review_sponsorship_order
//   2. Duyệt hồ sơ đăng ký cơ sở mới 1 chạm -> gọi RPC review_merchant_application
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

  window.AdminB2B = {
    initialized: false,

    init() {
      if (!this.initialized) {
        this.initialized = true;
        document
          .getElementById("btn-refresh-b2b")
          ?.addEventListener("click", () => this.loadAll());
      }
      this.loadAll();
    },

    async loadAll() {
      const supabase = window.DashboardApp?.supabase || window.supabaseClient;
      if (!supabase) return;

      const ordBody = document.getElementById("b2b-orders-tbody");
      const appBody = document.getElementById("b2b-apps-tbody");
      if (ordBody) {
        ordBody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:20px;color:#64748b;"><i class="fa-solid fa-spinner fa-spin"></i> Đang tải đơn VietQR...</td></tr>`;
      }
      if (appBody) {
        appBody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:20px;color:#64748b;"><i class="fa-solid fa-spinner fa-spin"></i> Đang tải hồ sơ tiểu thương...</td></tr>`;
      }

      const [ordRes, appRes] = await Promise.all([
        supabase
          .from("sponsorship_orders")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(50),
        supabase
          .from("merchant_applications")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(50),
      ]);

      const orders = ordRes.data || [];
      const apps = appRes.data || [];

      const pendingCount =
        orders.filter((o) => o.status === "pending").length +
        apps.filter((a) => a.status === "pending").length;

      const badgeEl = document.getElementById("b2b-pending-badge");
      if (badgeEl) {
        badgeEl.textContent = pendingCount;
        badgeEl.style.display = pendingCount > 0 ? "inline-flex" : "none";
      }

      this._renderOrders(orders, ordRes.error);
      this._renderApplications(apps, appRes.error);
    },

    _renderOrders(orders, error) {
      const tbody = document.getElementById("b2b-orders-tbody");
      if (!tbody) return;

      if (error) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:#dc2626;padding:20px;">Chưa có bảng sponsorship_orders (vui lòng chạy SQL Migration 07 trên Supabase).</td></tr>`;
        return;
      }

      if (orders.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:#64748b;padding:20px;">Chưa có đơn gói Ghim nổi bật nào.</td></tr>`;
        return;
      }

      // Đưa đơn pending lên đầu
      const sorted = [...orders].sort((a, b) => {
        const pa = a.status === "pending" ? 1 : 0;
        const pb = b.status === "pending" ? 1 : 0;
        if (pa !== pb) return pb - pa;
        return new Date(b.created_at) - new Date(a.created_at);
      });

      tbody.innerHTML = "";
      sorted.forEach((o) => {
        const tr = document.createElement("tr");
        const statusHtml =
          o.status === "approved"
            ? `<span class="status-badge active">Đã duyệt</span>${o.expires_at_after ? `<div style="font-size:11px;color:#059669;margin-top:2px;">Hạn: ${new Date(o.expires_at_after).toLocaleDateString("vi-VN")}</div>` : ""}`
            : o.status === "rejected"
              ? `<span class="status-badge" style="background:#fee2e2;color:#991b1b;">Từ chối</span>`
              : `<span class="status-badge pending">Chờ nhận tiền</span>`;

        const actionHtml =
          o.status === "pending"
            ? `<div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:center;">
                <button type="button" class="btn btn-primary js-approve-order" data-id="${o.id}" data-code="${esc(o.transfer_content)}" style="background:#059669;padding:6px 11px;font-size:12px;">
                  <i class="fa-solid fa-check"></i> Xác nhận đã nhận tiền
                </button>
                <button type="button" class="btn btn-outline js-reject-order" data-id="${o.id}" style="color:#dc2626;border-color:#fca5a5;padding:6px 10px;font-size:12px;">
                  Từ chối
                </button>
              </div>`
            : `<span style="color:#94a3b8;font-size:12px;">Đã xử lý</span>`;

        tr.innerHTML = `
          <td><strong>#${o.id}</strong><div style="font-size:11px;color:#64748b;">${new Date(o.created_at).toLocaleString("vi-VN")}</div></td>
          <td>
            <code style="background:#fffbeb;border:1px solid #fcd34d;color:#92400e;padding:3px 7px;border-radius:6px;font-weight:800;font-size:13px;">
              ${esc(o.transfer_content)}
            </code>
          </td>
          <td>
            <strong>${esc(o.target_name)}</strong>
            <div style="font-size:11.5px;color:#64748b;">${o.target_type === "specialty" ? "🎁 Đặc sản" : "📍 Địa điểm"}</div>
          </td>
          <td><strong>+${o.package_days} ngày</strong><div style="color:#059669;font-weight:700;">${fmtMoney(o.amount)}</div></td>
          <td>${statusHtml}</td>
          <td style="text-align:center;">${actionHtml}</td>
        `;
        tbody.appendChild(tr);
      });

      tbody.querySelectorAll(".js-approve-order").forEach((btn) => {
        btn.addEventListener("click", async (e) => {
          const el = e.currentTarget;
          const id = Number(el.dataset.id);
          const code = el.dataset.code || "";
          const ok = window.ConfirmModal
            ? await window.ConfirmModal.show(
                `Xác nhận đã nhận chuyển khoản cho mã "${code}"?\nHệ thống sẽ tự động bật Ghim nổi bật và cộng dồn ngày sử dụng.`,
                "Xác nhận nhận tiền",
                "Hủy",
                "info",
              )
            : confirm(`Xác nhận đã nhận tiền đơn ${code}?`);
          if (!ok) return;
          await this._handleOrderAction(id, "approved", el);
        });
      });

      tbody.querySelectorAll(".js-reject-order").forEach((btn) => {
        btn.addEventListener("click", async (e) => {
          const el = e.currentTarget;
          const id = Number(el.dataset.id);
          const ok = window.ConfirmModal
            ? await window.ConfirmModal.show(
                `Từ chối đơn thanh toán #${id}?`,
                "Từ chối",
                "Hủy",
                "danger",
              )
            : confirm(`Từ chối đơn #${id}?`);
          if (!ok) return;
          await this._handleOrderAction(id, "rejected", el);
        });
      });
    },

    async _handleOrderAction(orderId, action, btnEl) {
      const supabase = window.DashboardApp?.supabase || window.supabaseClient;
      if (!supabase) return;
      const oldHtml = btnEl.innerHTML;
      btnEl.disabled = true;
      btnEl.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>';

      try {
        const { error } = await supabase.rpc("review_sponsorship_order", {
          p_order_id: orderId,
          p_action: action,
        });
        if (error) throw error;

        window.Toast?.show(
          action === "approved"
            ? "Đã xác nhận thanh toán & cộng dồn thời hạn Ghim nổi bật!"
            : "Đã từ chối đơn thanh toán.",
          "success",
        );
        await this.loadAll();
        window.DashboardLocations?.loadLocationsFromDB?.();
        window.AdminSpecialties?.loadList?.();
      } catch (err) {
        window.Toast?.show(err.message || "Lỗi xử lý đơn hàng.", "error");
        btnEl.disabled = false;
        btnEl.innerHTML = oldHtml;
      }
    },

    _renderApplications(apps, error) {
      const tbody = document.getElementById("b2b-apps-tbody");
      if (!tbody) return;

      if (error) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:#dc2626;padding:20px;">Chưa có bảng merchant_applications (vui lòng chạy SQL Migration 07).</td></tr>`;
        return;
      }

      if (apps.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:#64748b;padding:20px;">Chưa có hồ sơ đăng ký cơ sở mới nào.</td></tr>`;
        return;
      }

      tbody.innerHTML = "";
      apps.forEach((a) => {
        const tr = document.createElement("tr");
        const statusHtml =
          a.status === "approved"
            ? `<span class="status-badge active">Đã duyệt</span>`
            : a.status === "rejected"
              ? `<span class="status-badge" style="background:#fee2e2;color:#991b1b;">Từ chối</span>`
              : `<span class="status-badge pending">Chờ duyệt</span>`;

        const actionHtml =
          a.status === "pending"
            ? `<div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:center;">
                <button type="button" class="btn btn-primary js-approve-app" data-id="${a.id}" data-name="${esc(a.business_name)}" style="padding:6px 11px;font-size:12px;">
                  <i class="fa-solid fa-check"></i> Duyệt & Tạo cơ sở
                </button>
                <button type="button" class="btn btn-outline js-reject-app" data-id="${a.id}" style="color:#dc2626;border-color:#fca5a5;padding:6px 10px;font-size:12px;">
                  Từ chối
                </button>
              </div>`
            : `<span style="color:#94a3b8;font-size:12px;">Đã xử lý</span>`;

        tr.innerHTML = `
          <td><strong>#${a.id}</strong><div style="font-size:11px;color:#64748b;">${new Date(a.created_at).toLocaleDateString("vi-VN")}</div></td>
          <td>
            <strong>${esc(a.business_name)}</strong>
            ${a.business_name_en ? `<div style="font-size:11px;color:#0284c7;">EN: ${esc(a.business_name_en)}</div>` : ""}
          </td>
          <td>${a.target_type === "specialty" ? "🎁 Đặc sản" : "📍 Địa điểm"} • ${esc(a.category_label)}</td>
          <td>${esc(ZONE_LABELS[a.zone] || a.zone)}<div style="font-size:11.5px;color:#64748b;">${esc(a.address)}</div></td>
          <td>${esc(a.phone)}${a.price_hint ? `<div style="font-size:11.5px;color:#059669;">${esc(a.price_hint)}</div>` : ""}</td>
          <td style="text-align:center;">${statusHtml}<div style="margin-top:6px;">${actionHtml}</div></td>
        `;
        tbody.appendChild(tr);
      });

      tbody.querySelectorAll(".js-approve-app").forEach((btn) => {
        btn.addEventListener("click", async (e) => {
          const el = e.currentTarget;
          const id = Number(el.dataset.id);
          const name = el.dataset.name || "";
          const ok = window.ConfirmModal
            ? await window.ConfirmModal.show(
                `Duyệt hồ sơ "${name}"?\nHệ thống sẽ tự tạo bản ghi công khai và gắn quyền quản lý cho tiểu thương.`,
                "Duyệt ngay",
                "Hủy",
                "info",
              )
            : confirm(`Duyệt hồ sơ ${name}?`);
          if (!ok) return;
          await this._handleAppAction(id, "approved", el);
        });
      });

      tbody.querySelectorAll(".js-reject-app").forEach((btn) => {
        btn.addEventListener("click", async (e) => {
          const el = e.currentTarget;
          const id = Number(el.dataset.id);
          const ok = window.ConfirmModal
            ? await window.ConfirmModal.show(
                `Từ chối hồ sơ #${id}?`,
                "Từ chối",
                "Hủy",
                "danger",
              )
            : confirm(`Từ chối hồ sơ #${id}?`);
          if (!ok) return;
          await this._handleAppAction(id, "rejected", el);
        });
      });
    },

    async _handleAppAction(appId, action, btnEl) {
      const supabase = window.DashboardApp?.supabase || window.supabaseClient;
      if (!supabase) return;
      const oldHtml = btnEl.innerHTML;
      btnEl.disabled = true;
      btnEl.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>';

      try {
        const { error } = await supabase.rpc("review_merchant_application", {
          p_app_id: appId,
          p_action: action,
        });
        if (error) throw error;

        window.Toast?.show(
          action === "approved"
            ? "Đã duyệt hồ sơ & khởi tạo cơ sở cho tiểu thương!"
            : "Đã từ chối hồ sơ.",
          "success",
        );
        await this.loadAll();
        window.DashboardLocations?.loadLocationsFromDB?.();
        window.AdminSpecialties?.loadList?.();
      } catch (err) {
        window.Toast?.show(err.message || "Lỗi xét duyệt hồ sơ.", "error");
        btnEl.disabled = false;
        btnEl.innerHTML = oldHtml;
      }
    },
  };
})();
