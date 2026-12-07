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

  // 0. GẮN NGAY ĐIỀU HƯỚNG SIDEBAR MOBILE & CHUYỂN TAB (KHÔNG CHỜ MẠNG / MODULE PHỤ)
  const mobileMenuBtn = document.getElementById("mobile-menu-btn");
  const sidebar = document.getElementById("sidebar");
  const sidebarOverlay = document.getElementById("sidebar-overlay");

  function closeSidebarMobile() {
    if (!sidebar || !sidebarOverlay) return;
    sidebar.classList.remove("open");
    sidebarOverlay.classList.remove("active");
    setTimeout(() => {
      sidebarOverlay.style.display = "none";
    }, 300);
  }

  if (mobileMenuBtn && sidebar && sidebarOverlay) {
    mobileMenuBtn.addEventListener("click", () => {
      sidebar.classList.add("open");
      sidebarOverlay.style.display = "block";
      setTimeout(() => {
        sidebarOverlay.classList.add("active");
      }, 10);
    });
    sidebarOverlay.addEventListener("click", closeSidebarMobile);
  }

  document.querySelectorAll(".nav-item").forEach((item) => {
    item.addEventListener("click", () => {
      document
        .querySelectorAll(".nav-item")
        .forEach((nav) => nav.classList.remove("active"));
      item.classList.add("active");

      const cleanTitle =
        item.getAttribute("data-title") ||
        item.querySelector("span")?.textContent.trim() ||
        item.textContent.trim();
      const titleEl = document.getElementById("page-title");
      if (titleEl) titleEl.textContent = cleanTitle;

      const targetId = item.getAttribute("data-target");
      document.querySelectorAll(".view-section").forEach((section) => {
        section.classList.remove("active");
        if (section.id === `view-${targetId}`) {
          section.classList.add("active");
          try {
            if (targetId === "overview" && window.DashboardAnalytics) {
              window.DashboardAnalytics.init();
            }
            if (targetId === "manage-specialties" && window.AdminSpecialties) {
              window.AdminSpecialties.loadList();
            }
            if (targetId === "b2b-orders" && window.AdminB2B) {
              window.AdminB2B.loadAll();
            }
          } catch (tabErr) {
            console.error("[Dashboard] Lỗi tải dữ liệu tab:", tabErr);
          }
        }
      });

      if (window.innerWidth <= 1024) {
        closeSidebarMobile();
      }
    });
  });

  // 1. KIỂM TRA ĐĂNG NHẬP CHUNG
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) {
    const returnTo = encodeURIComponent(
      window.location.pathname + window.location.search + window.location.hash,
    );
    window.location.href = `auth.html?redirect=${returnTo}`;
    return;
  }

  // 2. KHỞI TẠO DASHBOARD & LẤY THÔNG TIN USER
  window.AuthService?.initGlobalAuthListener();
  window.DashboardApp.currentUser = session.user;
  userEmailSpan.textContent = session.user.email;

  const { data: profile, error } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", session.user.id)
    .single();

  if (error) console.error("Lỗi truy vấn Profile:", error);

  const userRole = profile?.role || "user";

  if (userRole === "user") {
    Toast.show(
      "Bạn là User bình thường, không có quyền truy cập trang Quản trị! Vui lòng liên hệ Admin để được cấp quyền.",
    );
    window.location.href = "index.html";
    return;
  }

  window.DashboardApp.currentProfile = profile;
  applyRolePermissions(userRole);

  // 3. GỌI KHỞI CHẠY CÁC MODULE CON (bọc try/catch từng module để không làm kẹt các phần khác)
  const safeInit = (name, fn) => {
    try {
      fn();
    } catch (err) {
      console.error(`[Dashboard] Lỗi khởi tạo ${name}:`, err);
    }
  };

  if (window.DashboardAnalytics) {
    safeInit("DashboardAnalytics", () => window.DashboardAnalytics.init());
  }
  if (window.DashboardLocations) {
    safeInit("DashboardLocations", () => window.DashboardLocations.init());
  }
  if (
    window.DashboardReviews &&
    (userRole === "admin" || userRole === "manager")
  ) {
    safeInit("DashboardReviews", () => window.DashboardReviews.init());
  }
  if (window.DashboardUsers && userRole === "admin") {
    safeInit("DashboardUsers", () => window.DashboardUsers.init());
  }
  if (window.AdminSpecialties && userRole === "admin") {
    safeInit("AdminSpecialties", () => window.AdminSpecialties.init());
  }
  if (window.AdminB2B && userRole === "admin") {
    safeInit("AdminB2B", () => window.AdminB2B.init());
  }

  // 4. XỬ LÝ LOGOUT CÓ MODAL XÁC NHẬN
  logoutBtn?.addEventListener("click", async () => {
    const isConfirmed = await window.ConfirmModal.show(
      "Bạn có chắc chắn muốn thoát phiên quản trị?",
      "Thoát ngay",
      "Hủy",
      "danger",
    );

    if (isConfirmed) {
      await supabase.auth.signOut();
      window.location.href = "auth.html";
    }
  });

  // 7. PHÂN QUYỀN GIAO DIỆN
  function applyRolePermissions(role) {
    currentRoleBadge.textContent = role === "admin" ? "Admin" : "Chủ quản";
    currentRoleBadge.style.backgroundColor =
      role === "admin" ? "#fee2e2" : "#e0e7ff";
    currentRoleBadge.style.color = role === "admin" ? "#991b1b" : "#4338ca";

    document
      .querySelectorAll("li.role-admin-only")
      .forEach((el) => (el.style.display = role === "admin" ? "flex" : "none"));
    document
      .querySelectorAll("li.role-manager-only")
      .forEach(
        (el) =>
          (el.style.display =
            role === "admin" || role === "manager" ? "flex" : "none"),
      );
  }
});
