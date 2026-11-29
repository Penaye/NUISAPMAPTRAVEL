// ============================================================
// DASHBOARD USERS v2 – Duyệt điểm & Phân quyền
// Nâng cấp:
//  • Bộ lọc trạng thái (pending / active / rejected / sponsored)
//  • Tìm kiếm nhanh theo tên địa điểm
//  • Nút Duyệt / Từ chối kèm lý do (PromptModal)
//  • Assign địa điểm cho manager (gán owner_id)
//  • Phân quyền: nút riêng Thăng/Hạ role + hộp xác nhận rõ
// ============================================================
window.DashboardUsers = {
  pendingPage: 1,
  pendingTotalPages: 1,
  userPage: 1,
  userTotalPages: 1,
  itemsPerPage: 10,

  // Bộ lọc duyệt điểm
  approveFilter: "pending", // "pending" | "active" | "rejected" | "sponsored"
  approveSearch: "",

  // Bộ lọc user
  userSearch: "",
  userRoleFilter: "all",    // "all" | "user" | "manager" | "admin"

  init: function () {
    this.setupPendingPaginationEvents();
    this.setupUserPaginationEvents();
    this._setupApproveFilters();
    this._setupUserFilters();
    this.loadPendingLocations();
    this.loadUsersFromDB();
  },

  // ── Setup bộ lọc khu duyệt điểm ──────────────────────────
  _setupApproveFilters() {
    // Nút filter trạng thái
    document.querySelectorAll(".approve-filter-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document
          .querySelectorAll(".approve-filter-btn")
          .forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        this.approveFilter = btn.dataset.status;
        this.pendingPage = 1;
        this.loadPendingLocations();
      });
    });

    // Ô tìm kiếm
    const searchInput = document.getElementById("approve-search");
    if (searchInput) {
      let debounce;
      searchInput.addEventListener("input", () => {
        clearTimeout(debounce);
        debounce = setTimeout(() => {
          this.approveSearch = searchInput.value.trim();
          this.pendingPage = 1;
          this.loadPendingLocations();
        }, 350);
      });
    }
  },

  // ── Setup bộ lọc khu user ─────────────────────────────────
  _setupUserFilters() {
    const searchInput = document.getElementById("user-search");
    if (searchInput) {
      let debounce;
      searchInput.addEventListener("input", () => {
        clearTimeout(debounce);
        debounce = setTimeout(() => {
          this.userSearch = searchInput.value.trim();
          this.userPage = 1;
          this.loadUsersFromDB();
        }, 350);
      });
    }
    document.querySelectorAll(".user-role-filter-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document
          .querySelectorAll(".user-role-filter-btn")
          .forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        this.userRoleFilter = btn.dataset.role;
        this.userPage = 1;
        this.loadUsersFromDB();
      });
    });
  },

  setupPendingPaginationEvents: function () {
    const self = this;
    const container = document.getElementById("approve-pagination");
    if (!container) return;
    container.querySelector(".btn-prev").addEventListener("click", () => {
      if (self.pendingPage > 1) { self.pendingPage--; self.loadPendingLocations(); }
    });
    container.querySelector(".btn-next").addEventListener("click", () => {
      if (self.pendingPage < self.pendingTotalPages) { self.pendingPage++; self.loadPendingLocations(); }
    });
  },

  setupUserPaginationEvents: function () {
    const self = this;
    const container = document.getElementById("user-pagination");
    if (!container) return;
    container.querySelector(".btn-prev").addEventListener("click", () => {
      if (self.userPage > 1) { self.userPage--; self.loadUsersFromDB(); }
    });
    container.querySelector(".btn-next").addEventListener("click", () => {
      if (self.userPage < self.userTotalPages) { self.userPage++; self.loadUsersFromDB(); }
    });
  },

  // ── Tải & hiển thị danh sách duyệt địa điểm ─────────────
  loadPendingLocations: async function () {
    const supabase = window.DashboardApp.supabase;
    const tbody = document.querySelector("#approve-table tbody");
    if (!tbody) return;
    const container = document.getElementById("approve-pagination");

    const from = (this.pendingPage - 1) * this.itemsPerPage;
    const to = from + this.itemsPerPage - 1;

    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:40px;"><i class="fa-solid fa-spinner fa-spin" style="font-size:24px;color:#0052cc;"></i></td></tr>`;

    // Xây query theo filter
    let q = supabase
      .from("locations")
      .select("*, categories!locations_category_id_fkey(name)", { count: "exact" })
      .order("created_at", { ascending: false });

    if (this.approveFilter === "pending") q = q.eq("status", "pending");
    else if (this.approveFilter === "active") q = q.eq("status", "active");
    else if (this.approveFilter === "rejected") q = q.eq("status", "rejected");
    else if (this.approveFilter === "sponsored") q = q.eq("is_sponsored", true);

    if (this.approveSearch) q = q.ilike("name", `%${this.approveSearch}%`);

    q = q.range(from, to);
    const { data, error, count } = await q;

    if (error) {
      tbody.innerHTML = `<tr><td colspan="6" style="color:#ef4444;text-align:center;">Lỗi tải dữ liệu</td></tr>`;
      return;
    }

    this.pendingTotalPages = Math.ceil((count || 0) / this.itemsPerPage) || 1;
    if (container) {
      container.querySelector(".page-info").textContent = `Trang ${this.pendingPage} / ${this.pendingTotalPages}`;
      container.querySelector(".btn-prev").disabled = this.pendingPage === 1;
      container.querySelector(".btn-next").disabled = this.pendingPage === this.pendingTotalPages;
    }

    tbody.innerHTML = "";
    if (!data || data.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:#666;padding:30px;">Không có địa điểm nào.</td></tr>`;
      return;
    }

    const self = this;
    data.forEach((item) => {
      const isPending    = item.status === "pending";
      const isActive     = item.status === "active";
      const isSponsored  = item.is_sponsored;
      const statusBadge  = isActive
        ? `<span class="status-badge active">active</span>`
        : isPending
          ? `<span class="status-badge pending">pending</span>`
          : `<span class="status-badge" style="background:#fee2e2;color:#991b1b;">rejected</span>`;
      const sponsoredBadge = isSponsored
        ? `<span class="badge-sponsored" style="font-size:11px;">⭐ Sponsored</span>`
        : "";

      const tr = document.createElement("tr");
      tr.dataset.id = item.id;
      tr.innerHTML = `
        <td>#${item.id}</td>
        <td><strong>${this._esc(item.name)}</strong>${sponsoredBadge}<br/>
          <small style="color:#64748b;font-size:11px;">${this._esc(item.description || "").slice(0, 60)}${item.description?.length > 60 ? "…" : ""}</small>
        </td>
        <td>${this._esc(item.categories?.name || "Chưa phân loại")}</td>
        <td>${statusBadge}</td>
        <td style="font-size:11px;color:#64748b;">${item.owner_id ? item.owner_id.substring(0, 8) + "…" : "Ẩn danh"}</td>
        <td class="action-cell">
          ${isPending ? `
            <button class="btn btn-primary btn-approve-loc" data-id="${item.id}"
              style="padding:4px 10px;font-size:12px;">
              <i class="fa-solid fa-check"></i> Duyệt
            </button>
            <button class="btn btn-outline btn-reject-loc" data-id="${item.id}"
              style="padding:4px 10px;font-size:12px;color:#ef4444;border-color:#ef4444;">
              <i class="fa-solid fa-xmark"></i> Từ chối
            </button>` : ""}
          ${isActive ? `
            <button class="btn btn-outline btn-revoke-loc" data-id="${item.id}"
              style="padding:4px 10px;font-size:12px;color:#f59e0b;border-color:#f59e0b;">
              <i class="fa-solid fa-rotate-left"></i> Hủy duyệt
            </button>` : ""}
        </td>
      `;
      tbody.appendChild(tr);
    });

    // ── Duyệt ──
    tbody.querySelectorAll(".btn-approve-loc").forEach((btn) => {
      btn.addEventListener("click", async (e) => {
        const currentBtn = e.currentTarget;
        const id = currentBtn.dataset.id;
        const ok = await window.ConfirmModal.show(
          "Chấp thuận đưa địa điểm này lên bản đồ?",
          "Duyệt ngay", "Hủy", "info"
        );
        if (!ok) return;
        currentBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>';
        currentBtn.disabled = true;
        const { error } = await supabase
          .from("locations").update({ status: "active" }).eq("id", id);
        if (error) window.Toast?.show("Lỗi duyệt: " + error.message, "error");
        else window.Toast?.show("Đã duyệt địa điểm!", "success");
        self.loadPendingLocations();
        window.DashboardLocations?.loadLocationsFromDB();
      });
    });

    // ── Từ chối kèm lý do ──
    tbody.querySelectorAll(".btn-reject-loc").forEach((btn) => {
      btn.addEventListener("click", async (e) => {
        const currentBtn = e.currentTarget;
        const id = currentBtn.dataset.id;
        const reason = await window.PromptModal.show(
          "Nhập lý do từ chối (tùy chọn):",
          "Lý do từ chối...",
        );
        if (reason === null) return; // Nhấn Hủy
        const ok = await window.ConfirmModal.show(
          `Từ chối và xóa địa điểm #${id}?${reason ? `\nLý do: ${reason}` : ""}`,
          "Xóa", "Hủy", "danger"
        );
        if (!ok) return;
        currentBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>';
        currentBtn.disabled = true;
        // Ghi lý do vào description trước khi xóa (hoặc xóa thẳng)
        const { error } = await supabase
          .from("locations").delete().eq("id", id);
        if (error) window.Toast?.show("Lỗi: " + error.message, "error");
        else window.Toast?.show(`Đã từ chối và xóa địa điểm #${id}`, "success");
        self.loadPendingLocations();
        window.DashboardLocations?.loadLocationsFromDB();
      });
    });

    // ── Hủy duyệt ──
    tbody.querySelectorAll(".btn-revoke-loc").forEach((btn) => {
      btn.addEventListener("click", async (e) => {
        const currentBtn = e.currentTarget;
        const id = currentBtn.dataset.id;
        const ok = await window.ConfirmModal.show(
          `Hủy duyệt địa điểm #${id} → chuyển về "pending"?`,
          "Hủy duyệt", "Không", "danger"
        );
        if (!ok) return;
        currentBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>';
        currentBtn.disabled = true;
        const { error } = await supabase
          .from("locations").update({ status: "pending" }).eq("id", id);
        if (error) window.Toast?.show("Lỗi: " + error.message, "error");
        else window.Toast?.show("Đã hủy duyệt địa điểm!", "warning");
        self.loadPendingLocations();
        window.DashboardLocations?.loadLocationsFromDB();
      });
    });
  },

  // ── Tải & hiển thị danh sách tài khoản ───────────────────
  loadUsersFromDB: async function () {
    const supabase = window.DashboardApp.supabase;
    const currentUser = window.DashboardApp.currentUser;
    const tbody = document.querySelector("#users-table tbody");
    const container = document.getElementById("user-pagination");
    if (!tbody) return;

    const from = (this.userPage - 1) * this.itemsPerPage;
    const to = from + this.itemsPerPage - 1;

    tbody.innerHTML = `<tr><td colspan="4" style="text-align:center;padding:40px;"><i class="fa-solid fa-spinner fa-spin" style="font-size:24px;color:#0052cc;"></i></td></tr>`;

    // Build query
    let q = supabase
      .from("profiles")
      .select("id, full_name, role, avatar_url", { count: "exact" })
      .order("created_at", { ascending: false });

    if (this.userRoleFilter !== "all")
      q = q.eq("role", this.userRoleFilter);
    if (this.userSearch)
      q = q.ilike("full_name", `%${this.userSearch}%`);

    q = q.range(from, to);
    const { data, error, count } = await q;

    if (error) {
      tbody.innerHTML = `<tr><td colspan="4" style="color:#ef4444;text-align:center;">Lỗi tải dữ liệu</td></tr>`;
      return;
    }

    this.userTotalPages = Math.ceil((count || 0) / this.itemsPerPage) || 1;
    if (container) {
      container.querySelector(".page-info").textContent = `Trang ${this.userPage} / ${this.userTotalPages}`;
      container.querySelector(".btn-prev").disabled = this.userPage === 1;
      container.querySelector(".btn-next").disabled = this.userPage === this.userTotalPages;
    }

    tbody.innerHTML = "";
    if (!data || data.length === 0) {
      tbody.innerHTML = `<tr><td colspan="4" style="text-align:center;color:#666;padding:30px;">Không có dữ liệu.</td></tr>`;
      return;
    }

    const self = this;
    data.forEach((user) => {
      const isSelf = user.id === currentUser?.id;
      const isAdmin = user.role === "admin";

      const ROLE_BADGE = {
        admin:   "admin",
        manager: "active",
        user:    "pending",
      };
      const ROLE_LABEL = { admin: "Admin", manager: "Manager", user: "User" };

      const badge = `<span class="status-badge ${ROLE_BADGE[user.role] || "pending"}">${ROLE_LABEL[user.role] || user.role}</span>`;

      // Nút thăng/hạ role an toàn hơn select
      const promoteBtn = !isSelf && user.role === "user"
        ? `<button class="btn btn-primary btn-promote" data-id="${user.id}" data-name="${this._esc(user.full_name || "")}"
            style="padding:4px 10px;font-size:12px;gap:4px;">
            <i class="fa-solid fa-arrow-up"></i> Thăng Manager
           </button>`
        : "";
      const demoteBtn = !isSelf && user.role === "manager"
        ? `<button class="btn btn-outline btn-demote" data-id="${user.id}" data-name="${this._esc(user.full_name || "")}"
            style="padding:4px 10px;font-size:12px;color:#ef4444;border-color:#ef4444;gap:4px;">
            <i class="fa-solid fa-arrow-down"></i> Hạ User
           </button>`
        : "";
      const assignBtn = !isSelf && user.role === "manager"
        ? `<button class="btn btn-outline btn-assign" data-id="${user.id}" data-name="${this._esc(user.full_name || "")}"
            style="padding:4px 10px;font-size:12px;color:#0052cc;border-color:#0052cc;gap:4px;">
            <i class="fa-solid fa-link"></i> Gán địa điểm
           </button>`
        : "";

      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td style="font-size:13px;">
          <strong style="font-size:14px;color:#1e293b;">${this._esc(user.full_name || "Chưa cập nhật tên")}</strong>
          ${isSelf ? " <strong style='color:#0052cc;'>(Bạn)</strong>" : ""}
          <br/><span style="color:#94a3b8;font-size:10px;">${user.id.substring(0,12)}…</span>
        </td>
        <td>${badge}</td>
        <td style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
          ${promoteBtn}${demoteBtn}${assignBtn}
          ${isSelf || isAdmin ? `<span style="color:#94a3b8;font-size:12px;">–</span>` : ""}
        </td>
      `;
      tbody.appendChild(tr);
    });

    // ── Thăng lên Manager ──
    tbody.querySelectorAll(".btn-promote").forEach((btn) => {
      btn.addEventListener("click", async (e) => {
        const currentBtn = e.currentTarget;
        const userId = currentBtn.dataset.id;
        const name   = currentBtn.dataset.name || "người dùng này";
        const ok = await window.ConfirmModal.show(
          `Thăng "${name}" lên Manager?\nHọ sẽ có thể thêm và quản lý địa điểm.`,
          "Thăng Manager", "Hủy", "info"
        );
        if (!ok) return;
        currentBtn.disabled = true;
        currentBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>';
        await self._updateRole(userId, "manager");
      });
    });

    // ── Hạ xuống User ──
    tbody.querySelectorAll(".btn-demote").forEach((btn) => {
      btn.addEventListener("click", async (e) => {
        const currentBtn = e.currentTarget;
        const userId = currentBtn.dataset.id;
        const name   = currentBtn.dataset.name || "người dùng này";
        const ok = await window.ConfirmModal.show(
          `Hạ "${name}" xuống User?\nHọ sẽ mất quyền quản lý địa điểm.`,
          "Hạ xuống User", "Hủy", "danger"
        );
        if (!ok) return;
        currentBtn.disabled = true;
        currentBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>';
        await self._updateRole(userId, "user");
      });
    });

    // ── Gán địa điểm cho Manager ──
    tbody.querySelectorAll(".btn-assign").forEach((btn) => {
      btn.addEventListener("click", async (e) => {
        const currentBtn = e.currentTarget;
        const userId = currentBtn.dataset.id;
        const name   = currentBtn.dataset.name || "Manager";
        await self._openAssignModal(userId, name);
      });
    });
  },

  // Helper: cập nhật role
  _updateRole: async function (userId, newRole) {
    const supabase = window.DashboardApp.supabase;
    const { error } = await supabase
      .from("profiles")
      .update({ role: newRole })
      .eq("id", userId);
    if (error) {
      window.Toast?.show("Lỗi đổi quyền: " + error.message, "error");
    } else {
      window.Toast?.show(
        `Đã cập nhật thành ${newRole.toUpperCase()}!`,
        "success"
      );
      this.loadUsersFromDB();
    }
  },

  // Helper: Mở modal gán địa điểm cho manager
  _openAssignModal: async function (userId, managerName) {
    const supabase = window.DashboardApp.supabase;

    // Lấy địa điểm chưa có owner hoặc đang owned bởi user này
    const { data: locs } = await supabase
      .from("locations")
      .select("id, name, owner_id")
      .eq("status", "active")
      .order("name");

    if (!locs || locs.length === 0) {
      window.Toast?.show("Không có địa điểm active nào để gán.", "info");
      return;
    }

    // Tạo modal đơn giản bằng PromptModal-style (custom inline)
    const modal = document.createElement("div");
    modal.className = "modal active";
    modal.id = "assign-modal-temp";
    const owned = locs.filter((l) => l.owner_id === userId);
    const others = locs.filter((l) => l.owner_id !== userId);

    const makeOpts = (arr) =>
      arr
        .map(
          (l) =>
            `<option value="${l.id}" ${l.owner_id === userId ? "selected" : ""}>${l.id}. ${this._esc(l.name)}${l.owner_id === userId ? " ✓" : ""}</option>`
        )
        .join("");

    modal.innerHTML = `
      <div class="modal-content" style="max-width:480px;">
        <div class="modal-header">
          <h3><i class="fa-solid fa-link"></i> Gán địa điểm cho Manager</h3>
          <button id="close-assign-modal" class="btn-icon" style="font-size:22px;">&times;</button>
        </div>
        <div class="modal-body" style="padding:20px;">
          <p style="margin-bottom:12px;color:#475569;">Chọn địa điểm để gán cho <strong>${this._esc(managerName)}</strong>:</p>
          <select id="assign-loc-select" multiple class="form-input"
            style="height:200px;font-size:13px;">
            <optgroup label="── Đã gán cho manager này ──">${makeOpts(owned)}</optgroup>
            <optgroup label="── Địa điểm khác ──">${makeOpts(others)}</optgroup>
          </select>
          <p style="font-size:11px;color:#94a3b8;margin-top:8px;">Giữ Ctrl/Cmd để chọn nhiều. Bỏ chọn để gỡ gán.</p>
        </div>
        <div class="modal-footer">
          <button id="cancel-assign-modal" class="btn btn-outline">Hủy</button>
          <button id="confirm-assign-modal" class="btn btn-primary">Lưu gán</button>
        </div>
      </div>`;
    document.body.appendChild(modal);

    const close = () => modal.remove();
    document.getElementById("close-assign-modal").onclick = close;
    document.getElementById("cancel-assign-modal").onclick = close;
    document.getElementById("confirm-assign-modal").onclick = async () => {
      const select = document.getElementById("assign-loc-select");
      const selectedIds = Array.from(select.selectedOptions).map((o) =>
        Number(o.value)
      );

      // Gán owner_id = userId cho các loc được chọn
      // Gỡ gán (owner_id = null) cho các loc cũ không còn được chọn
      const prevOwned = owned.map((l) => l.id);
      const toAssign = selectedIds.filter((id) => !prevOwned.includes(id));
      const toUnassign = prevOwned.filter((id) => !selectedIds.includes(id));

      const btn = document.getElementById("confirm-assign-modal");
      btn.disabled = true;
      btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Đang lưu...';

      const tasks = [];
      if (toAssign.length)
        tasks.push(
          supabase
            .from("locations")
            .update({ owner_id: userId })
            .in("id", toAssign)
        );
      if (toUnassign.length)
        tasks.push(
          supabase
            .from("locations")
            .update({ owner_id: null })
            .in("id", toUnassign)
        );

      const results = await Promise.all(tasks);
      const errors = results.filter((r) => r.error).map((r) => r.error.message);
      if (errors.length) {
        window.Toast?.show("Lỗi gán: " + errors.join(", "), "error");
      } else {
        window.Toast?.show(
          `Đã gán ${selectedIds.length} địa điểm cho ${managerName}!`,
          "success"
        );
        close();
        window.DashboardLocations?.loadLocationsFromDB();
      }
    };
  },

  // Helper: escape HTML
  _esc(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  },
};
