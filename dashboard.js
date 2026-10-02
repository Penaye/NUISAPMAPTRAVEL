document.addEventListener("DOMContentLoaded", async () => {
  const supabaseUrl = "https://whlwyxmergmnnapblurd.supabase.co";
  const supabaseKey =
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndobHd5eG1lcmdtbm5hcGJsdXJkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTA4MzUwOTYsImV4cCI6MjEwNjQxMTA5Nn0.NZj5Kvh7vLXJr3G9ofc-3O5G9NDUE88hIzacWZQ8sVA";
  const supabase = window.supabase.createClient(supabaseUrl, supabaseKey);

  const logoutBtn = document.getElementById("logout-btn");
  const currentRoleBadge = document.getElementById("current-role-badge");
  const userEmailSpan = document.getElementById("user-email");

  const tableBody = document.querySelector("#location-table tbody");
  const approveTableBody = document.querySelector("#approve-table tbody");
  const reviewsTableBody = document.querySelector("#reviews-table tbody");
  const usersTableBody = document.querySelector("#users-table tbody");

  let currentUser = null;
  let currentProfile = null;

  // ==========================================
  // 1. KHỞI TẠO MAPBOX CHO MINI-MAP
  // ==========================================
  mapboxgl.accessToken =
    "pk.eyJ1IjoidGFuZGF0MjAwOSIsImEiOiJjbXVtYWF1NGowMGNmMnlvbW9ndjJzNGkwIn0.wNCub38RhKYzfaod_-21VA";
  let miniMap = null;
  let miniMarker = null;

  function initMiniMap() {
    if (miniMap) return; // Chỉ khởi tạo 1 lần

    miniMap = new mapboxgl.Map({
      container: "mini-map",
      style: "mapbox://styles/mapbox/streets-v12",
      center: [105.267768, 10.262644], // Tọa độ trung tâm Núi Sập
      zoom: 13,
    });

    miniMap.addControl(new mapboxgl.NavigationControl(), "top-right");

    // Sự kiện click để thả ghim và lấy tọa độ
    miniMap.on("click", (e) => {
      const lng = e.lngLat.lng;
      const lat = e.lngLat.lat;

      document.getElementById("loc-lng").value = lng;
      document.getElementById("loc-lat").value = lat;

      // Xóa ghim cũ và đặt ghim mới
      if (miniMarker) miniMarker.remove();
      miniMarker = new mapboxgl.Marker({ color: "#ef4444" })
        .setLngLat([lng, lat])
        .addTo(miniMap);
    });
  }

  // ==========================================
  // 2. ROUTE GUARD & KHỞI TẠO DASHBOARD
  // ==========================================
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) {
    window.location.href = "auth.html";
    return;
  }

  await initDashboard(session.user);

  logoutBtn.addEventListener("click", async () => {
    await supabase.auth.signOut();
    window.location.href = "auth.html";
  });

  async function initDashboard(user) {
    currentUser = user;
    userEmailSpan.textContent = user.email;

    const { data: profile, error } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .single();

    if (error) console.error("Lỗi truy vấn Profile:", error);

    currentProfile = profile;
    const userRole = profile?.role || "manager";
    applyRolePermissions(userRole);

    loadLocationsFromDB();

    if (userRole === "admin" || userRole === "manager") {
      loadReviewsFromDB();
    }

    if (userRole === "admin") {
      loadPendingLocations();
      loadUsersFromDB();
    }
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
            role === "admin" || role === "manager"
              ? el.tagName === "LI"
                ? "flex"
                : "block"
              : "none"),
      );
  }

  // ==========================================
  // 3. QUẢN LÝ ĐỊA ĐIỂM (CRUD)
  // ==========================================
  async function loadLocationsFromDB() {
    const { data, error } = await supabase
      .from("locations")
      .select("*, categories(name)")
      .order("id", { ascending: false });

    if (error) return console.error("Lỗi tải địa điểm:", error);

    document.getElementById("stat-location-count").textContent = data.length;
    tableBody.innerHTML = "";

    data.forEach((item) => {
      const itemData = encodeURIComponent(JSON.stringify(item));
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>#${item.id}</td><td><strong>${item.name}</strong></td>
        <td>${item.categories?.name || "Chưa phân loại"}</td>
        <td><span class="status-badge ${item.status === "active" ? "active" : "pending"}">${item.status}</span></td>
        <td>
          <button class="btn-icon edit" data-item="${itemData}" style="color: #f59e0b;"><i class="fa-solid fa-pen"></i></button>
          <button class="btn-icon delete" data-id="${item.id}" style="color: #ef4444;"><i class="fa-solid fa-trash"></i></button>
        </td>
      `;
      tableBody.appendChild(tr);
    });

    // EVENT XÓA
    document.querySelectorAll(".delete").forEach((btn) =>
      btn.addEventListener("click", async (e) => {
        const id = e.currentTarget.getAttribute("data-id");
        if (confirm("Bạn có chắc chắn muốn xóa địa điểm này?")) {
          await supabase.from("locations").delete().eq("id", id);
          loadLocationsFromDB();
        }
      }),
    );

    // EVENT SỬA - TÍCH HỢP MINI MAP
    document.querySelectorAll(".edit").forEach((btn) =>
      btn.addEventListener("click", (e) => {
        const rawData = e.currentTarget.getAttribute("data-item");
        const item = JSON.parse(decodeURIComponent(rawData));

        document.getElementById("loc-id").value = item.id;
        document.getElementById("loc-name").value = item.name;
        document.getElementById("loc-category").value = item.category_id;
        document.getElementById("loc-lat").value = item.lat;
        document.getElementById("loc-lng").value = item.lng;
        document.getElementById("loc-image").value = item.image_url || "";
        document.getElementById("loc-desc").value = item.description || "";

        document.getElementById("modal-title").textContent = "Sửa Địa Điểm";
        modal.classList.add("active");

        // Gọi Map sau một khoảng trễ ngắn để CSS transition hoàn tất
        setTimeout(() => {
          initMiniMap();
          if (miniMap) {
            miniMap.resize(); // Quan trọng: Tránh lỗi map bị méo khi mở modal
            miniMap.flyTo({ center: [item.lng, item.lat], zoom: 15 });
          }
          if (miniMarker) miniMarker.remove();
          miniMarker = new mapboxgl.Marker({ color: "#ef4444" })
            .setLngLat([item.lng, item.lat])
            .addTo(miniMap);
        }, 300);
      }),
    );
  }

  // ==========================================
  // 4. LOGIC LƯU ĐỊA ĐIỂM TỪ MODAL
  // ==========================================
  const modal = document.getElementById("location-modal");

  function resetAndCloseModal() {
    document.getElementById("loc-id").value = "";
    document.getElementById("loc-name").value = "";
    document.getElementById("loc-lat").value = "";
    document.getElementById("loc-lng").value = "";
    document.getElementById("loc-image").value = "";
    document.getElementById("loc-desc").value = "";
    document.getElementById("loc-category").value = "1";
    document.getElementById("modal-title").textContent = "Thêm Địa Điểm Mới";
    if (miniMarker) miniMarker.remove();
    modal.classList.remove("active");
  }

  // EVENT THÊM MỚI - TÍCH HỢP MINI MAP
  document.getElementById("add-location-btn").addEventListener("click", () => {
    resetAndCloseModal();
    modal.classList.add("active");

    // Gọi và resize map khi mở form Thêm mới
    setTimeout(() => {
      initMiniMap();
      if (miniMap) {
        miniMap.resize();
        miniMap.flyTo({ center: [105.267768, 10.262644], zoom: 13 });
      }
    }, 300);
  });

  document
    .getElementById("close-modal-btn")
    .addEventListener("click", resetAndCloseModal);
  document
    .getElementById("cancel-modal-btn")
    .addEventListener("click", resetAndCloseModal);

  document
    .getElementById("save-location-btn")
    .addEventListener("click", async () => {
      const locId = document.getElementById("loc-id").value;
      const name = document.getElementById("loc-name").value.trim();
      const category_id = parseInt(
        document.getElementById("loc-category").value,
      );
      const lat = parseFloat(document.getElementById("loc-lat").value);
      const lng = parseFloat(document.getElementById("loc-lng").value);
      const image_url = document.getElementById("loc-image").value.trim();
      const description = document.getElementById("loc-desc").value.trim();

      if (!name || isNaN(lat) || isNaN(lng))
        return alert(
          "Bạn chưa Click chọn tọa độ trên Bản đồ mini hoặc thiếu Tên!",
        );

      const finalStatus =
        currentProfile?.role === "admin" ? "active" : "pending";

      const payload = {
        category_id: category_id,
        name: name,
        description: description,
        lat: lat,
        lng: lng,
        image_url: image_url,
      };

      if (locId) {
        if (currentProfile?.role === "manager") payload.status = "pending";
        const { error } = await supabase
          .from("locations")
          .update(payload)
          .eq("id", locId);
        if (error) return alert("Lỗi khi lưu sửa đổi: " + error.message);
      } else {
        payload.owner_id = currentUser.id;
        payload.status = finalStatus;
        const { error } = await supabase.from("locations").insert([payload]);
        if (error) return alert("Lỗi khi thêm mới: " + error.message);
      }

      resetAndCloseModal();
      loadLocationsFromDB();
      if (currentProfile?.role === "admin") loadPendingLocations();
    });

  // ==========================================
  // CÁC HÀM CÒN LẠI GIỮ NGUYÊN (DUYỆT, REVIEWS, USERS, TABS)
  // ==========================================

  async function loadPendingLocations() {
    if (currentProfile?.role !== "admin") return;
    const { data, error } = await supabase
      .from("locations")
      .select("*, categories(name)")
      .eq("status", "pending")
      .order("created_at", { ascending: false });
    if (error) return;

    approveTableBody.innerHTML = "";
    if (data.length === 0) {
      approveTableBody.innerHTML =
        "<tr><td colspan='5' style='text-align:center; color: #666;'>Không có địa điểm nào đang chờ duyệt.</td></tr>";
      return;
    }

    data.forEach((item) => {
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>#${item.id}</td>
        <td><strong>${item.name}</strong></td>
        <td>${item.categories?.name || "Chưa phân loại"}</td>
        <td style="font-size: 12px; color: #666;">${item.owner_id.substring(0, 8)}...</td>
        <td>
          <button class="btn btn-primary btn-approve" data-id="${item.id}" style="padding: 4px 10px; font-size: 13px;">Duyệt</button>
          <button class="btn btn-outline btn-reject" data-id="${item.id}" style="padding: 4px 10px; font-size: 13px; color: #ef4444; border-color: #ef4444;">Từ chối</button>
        </td>
      `;
      approveTableBody.appendChild(tr);
    });

    document.querySelectorAll(".btn-approve").forEach((btn) =>
      btn.addEventListener("click", async (e) => {
        const id = e.currentTarget.getAttribute("data-id");
        if (confirm("Chấp thuận đưa địa điểm này lên bản đồ?")) {
          await supabase
            .from("locations")
            .update({ status: "active" })
            .eq("id", id);
          loadPendingLocations();
          loadLocationsFromDB();
        }
      }),
    );

    document.querySelectorAll(".btn-reject").forEach((btn) =>
      btn.addEventListener("click", async (e) => {
        const id = e.currentTarget.getAttribute("data-id");
        if (confirm("Từ chối và xóa địa điểm này?")) {
          await supabase.from("locations").delete().eq("id", id);
          loadPendingLocations();
          loadLocationsFromDB();
        }
      }),
    );
  }

  async function loadReviewsFromDB() {
    const { data, error } = await supabase
      .from("reviews")
      .select("*, locations(name)")
      .order("created_at", { ascending: false });
    if (error) return;

    reviewsTableBody.innerHTML = "";
    data.forEach((item) => {
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td style="font-size: 13px; color: #666;">#${item.id}</td>
        <td><strong>${item.locations?.name || "Đã bị xóa"}</strong></td>
        <td>${item.guest_name}</td>
        <td style="color: #f59e0b; font-size: 12px;">${"⭐".repeat(item.rating)}</td>
        <td style="max-width: 250px; overflow: hidden; text-overflow: ellipsis;">${item.comment}</td>
        <td>
          <button class="btn-icon delete-review" data-id="${item.id}" style="color: #ef4444;"><i class="fa-solid fa-trash"></i></button>
        </td>
      `;
      reviewsTableBody.appendChild(tr);
    });

    document.querySelectorAll(".delete-review").forEach((btn) =>
      btn.addEventListener("click", async (e) => {
        const id = e.currentTarget.getAttribute("data-id");
        if (confirm("Bạn có chắc chắn muốn xóa đánh giá này không?")) {
          await supabase.from("reviews").delete().eq("id", id);
          loadReviewsFromDB();
        }
      }),
    );
  }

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
          const { error } = await supabase
            .from("profiles")
            .update({ role: newRole })
            .eq("id", userId);
          if (error) {
            alert("Lỗi khi đổi quyền: " + error.message);
            e.target.value = newRole === "admin" ? "manager" : "admin";
          } else {
            alert("Cập nhật quyền thành công!");
            loadUsersFromDB();
          }
        } else {
          e.target.value = newRole === "admin" ? "manager" : "admin";
        }
      }),
    );
  }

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
