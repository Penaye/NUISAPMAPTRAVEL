document.addEventListener("DOMContentLoaded", async () => {
  const supabaseUrl = "https://whlwyxmergmnnapblurd.supabase.co";
  // LƯU Ý QUAN TRỌNG: DÁN KEY eyJ CỦA BẠN VÀO ĐÂY
  const supabaseKey =
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndobHd5eG1lcmdtbm5hcGJsdXJkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTA4MzUwOTYsImV4cCI6MjEwNjQxMTA5Nn0.NZj5Kvh7vLXJr3G9ofc-3O5G9NDUE88hIzacWZQ8sVA";
  const supabase = window.supabase.createClient(supabaseUrl, supabaseKey);

  const logoutBtn = document.getElementById("logout-btn");
  const currentRoleBadge = document.getElementById("current-role-badge");
  const userEmailSpan = document.getElementById("user-email");
  const tableBody = document.querySelector("#location-table tbody");
  const usersTableBody = document.querySelector("#users-table tbody");

  let currentUser = null;
  let currentProfile = null;

  // ==========================================
  // ROUTE GUARD - BẢO VỆ TRANG
  // ==========================================
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) {
    // Nếu rình mở link dashboard mà chưa đăng nhập -> Văng về auth
    window.location.href = "auth.html";
    return;
  }

  // Tiến hành khởi tạo nếu đã login
  await initDashboard(session.user);

  logoutBtn.addEventListener("click", async () => {
    await supabase.auth.signOut();
    window.location.href = "auth.html"; // Thoát xong về lại trang Đăng nhập
  });

  // ==========================================
  // KHỞI TẠO DASHBOARD
  // ==========================================
  async function initDashboard(user) {
    currentUser = user;
    userEmailSpan.textContent = user.email;

    const { data: profile } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .single();
    currentProfile = profile;
    applyRolePermissions(profile?.role || "manager");

    loadLocationsFromDB();
    if (profile?.role === "admin") loadUsersFromDB();
  }

  function applyRolePermissions(role) {
    currentRoleBadge.textContent = role === "admin" ? "Admin" : "Chủ quản";
    currentRoleBadge.style.backgroundColor =
      role === "admin" ? "#fee2e2" : "#e0e7ff";
    currentRoleBadge.style.color = role === "admin" ? "#991b1b" : "#4338ca";

    document
      .querySelectorAll(".role-admin-only")
      .forEach(
        (el) =>
          (el.style.display =
            role === "admin"
              ? el.tagName === "LI"
                ? "flex"
                : "block"
              : "none"),
      );
    document
      .querySelectorAll(".role-manager-only")
      .forEach(
        (el) =>
          (el.style.display =
            role !== "admin"
              ? el.tagName === "LI"
                ? "flex"
                : "block"
              : "none"),
      );
  }

  // ==========================================
  // QUẢN LÝ ĐỊA ĐIỂM
  // ==========================================
  async function loadLocationsFromDB() {
    const { data, error } = await supabase
      .from("locations")
      .select("*, categories(name)")
      .order("id", { ascending: false });
    if (error) return console.error("Lỗi:", error);

    document.getElementById("stat-location-count").textContent = data.length;
    tableBody.innerHTML = "";
    data.forEach((item) => {
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>#${item.id}</td><td><strong>${item.name}</strong></td>
        <td>${item.categories?.name || "Chưa phân loại"}</td>
        <td><span class="status-badge ${item.status === "active" ? "active" : "pending"}">${item.status}</span></td>
        <td><button class="btn-icon delete" data-id="${item.id}"><i class="fa-solid fa-trash"></i></button></td>
      `;
      tableBody.appendChild(tr);
    });

    document.querySelectorAll(".delete").forEach((btn) =>
      btn.addEventListener("click", async (e) => {
        const id = e.currentTarget.getAttribute("data-id");
        if (confirm("Xóa địa điểm này?")) {
          await supabase.from("locations").delete().eq("id", id);
          loadLocationsFromDB();
        }
      }),
    );
  }

  document
    .getElementById("add-test-btn")
    .addEventListener("click", async () => {
      const { error } = await supabase.from("locations").insert([
        {
          owner_id: currentUser.id,
          category_id: 1,
          name: `Điểm Test ${Math.floor(Math.random() * 1000)}`,
          description: "Thêm tự động.",
          lat: 10.264,
          lng: 105.267,
          status: "active",
        },
      ]);
      if (!error) loadLocationsFromDB();
    });

  // ==========================================
  // QUẢN LÝ TÀI KHOẢN (ADMIN)
  // ==========================================
  async function loadUsersFromDB() {
    if (currentProfile?.role !== "admin") return;
    const { data, error } = await supabase
      .from("profiles")
      .select("id, role")
      .order("created_at", { ascending: false });
    if (error) return;

    usersTableBody.innerHTML = "";
    data.forEach((user) => {
      const isSelf = user.id === currentUser.id;
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td style="font-size: 13px;">${user.id} ${isSelf ? "<strong>(Bạn)</strong>" : ""}</td>
        <td><span class="status-badge ${user.role === "admin" ? "active" : "pending"}">${user.role === "admin" ? "Admin" : "Manager"}</span></td>
        <td>
          <select class="form-input role-select" data-id="${user.id}" style="width: auto; padding: 6px; margin-bottom: 0;" ${isSelf ? "disabled" : ""}>
            <option value="manager" ${user.role === "manager" ? "selected" : ""}>Manager</option>
            <option value="admin" ${user.role === "admin" ? "selected" : ""}>Admin</option>
          </select>
        </td>
      `;
      usersTableBody.appendChild(tr);
    });

    document.querySelectorAll(".role-select").forEach((select) =>
      select.addEventListener("change", async (e) => {
        const userId = e.target.getAttribute("data-id");
        const newRole = e.target.value;
        if (confirm(`Đổi quyền thành ${newRole}?`)) {
          await supabase
            .from("profiles")
            .update({ role: newRole })
            .eq("id", userId);
          loadUsersFromDB();
        } else {
          e.target.value = newRole === "admin" ? "manager" : "admin";
        }
      }),
    );
  }

  // LOGIC ĐIỀU HƯỚNG TABS
  document.querySelectorAll(".nav-item").forEach((item) => {
    item.addEventListener("click", () => {
      document
        .querySelectorAll(".nav-item")
        .forEach((nav) => nav.classList.remove("active"));
      item.classList.add("active");
      document.getElementById("page-title").textContent =
        item.textContent.trim();
      const targetId = item.getAttribute("data-target");
      document.querySelectorAll(".view-section").forEach((section) => {
        section.classList.remove("active");
        if (section.id === `view-${targetId}`) section.classList.add("active");
      });
    });
  });
});
