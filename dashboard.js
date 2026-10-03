// Khởi tạo Namespace chứa State chung
window.DashboardApp = {
  supabase: window.supabaseClient,
  currentUser: null,
  currentProfile: null,
};

document.addEventListener("DOMContentLoaded", async () => {
  const supabase = window.DashboardApp.supabase;
  const logoutBtn = document.getElementById("logout-btn");
  const currentRoleBadge = document.getElementById("current-role-badge");
  const userEmailSpan = document.getElementById("user-email");

  // 1. KIỂM TRA ĐĂNG NHẬP
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) {
    window.location.href = "auth.html";
    return;
  }

  // 2. KHỞI TẠO DASHBOARD & LẤY THÔNG TIN USER
  window.DashboardApp.currentUser = session.user;
  userEmailSpan.textContent = session.user.email;

  const { data: profile, error } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", session.user.id)
    .single();

  if (error) console.error("Lỗi truy vấn Profile:", error);

  window.DashboardApp.currentProfile = profile;
  const userRole = profile?.role || "manager";
  applyRolePermissions(userRole);

  // 3. GỌI KHỞI CHẠY CÁC MODULE CON
  if (window.DashboardLocations) window.DashboardLocations.init();
  if (
    window.DashboardReviews &&
    (userRole === "admin" || userRole === "manager")
  ) {
    window.DashboardReviews.init();
  }
  if (window.DashboardUsers && userRole === "admin") {
    window.DashboardUsers.init();
  }

  // 4. XỬ LÝ LOGOUT
  logoutBtn.addEventListener("click", async () => {
    await supabase.auth.signOut();
    window.location.href = "auth.html";
  });

  // 5. ĐIỀU HƯỚNG TABS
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

    const mobileMenuBtn = document.getElementById("mobile-menu-btn");
    const sidebar = document.getElementById("sidebar");
    const sidebarOverlay = document.getElementById("sidebar-overlay");

    // Mở menu
    mobileMenuBtn.addEventListener("click", () => {
      sidebar.classList.add("open");
      // Thêm class active trước, sau đó dùng setTimeout để CSS animation (opacity) chạy mượt
      sidebarOverlay.style.display = "block";
      setTimeout(() => {
        sidebarOverlay.classList.add("active");
      }, 10);
    });

    // Đóng menu khi bấm ra ngoài lớp phủ
    sidebarOverlay.addEventListener("click", closeSidebarMobile);

    function closeSidebarMobile() {
      sidebar.classList.remove("open");
      sidebarOverlay.classList.remove("active");
      setTimeout(() => {
        sidebarOverlay.style.display = "none";
      }, 300); // Chờ animation kết thúc
    }

    // Cập nhật lại phần ĐIỀU HƯỚNG TABS cũ để tự động đóng menu khi bấm tab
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
          if (section.id === `view-${targetId}`)
            section.classList.add("active");
        });

        // Tự động đóng menu trên mobile
        if (window.innerWidth <= 768) {
          closeSidebarMobile();
        }
      });
    });
  });

  // HÀM: Phân quyền giao diện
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
            role === "admin" || role === "manager"
              ? el.tagName === "LI"
                ? "flex"
                : "block"
              : "none"),
      );
  }
});
