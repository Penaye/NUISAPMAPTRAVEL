window.DashboardLocations = {
  currentPage: 1,
  itemsPerPage: 10,
  totalPages: 1,

  init: function () {
    this.setupPaginationEvents();
    this.loadLocationsFromDB();
    this.setupModalEvents();
  },

  setupPaginationEvents: function () {
    const self = this;
    const paginationContainer = document.getElementById("loc-pagination");
    const prevBtn = paginationContainer.querySelector(".btn-prev");
    const nextBtn = paginationContainer.querySelector(".btn-next");

    prevBtn.addEventListener("click", () => {
      if (self.currentPage > 1) {
        self.currentPage--;
        self.loadLocationsFromDB();
      }
    });

    nextBtn.addEventListener("click", () => {
      if (self.currentPage < self.totalPages) {
        self.currentPage++;
        self.loadLocationsFromDB();
      }
    });
  },

  loadLocationsFromDB: async function () {
    const supabase = window.DashboardApp.supabase;
    const tableBody = document.querySelector("#location-table tbody");
    const paginationContainer = document.getElementById("loc-pagination");
    const prevBtn = paginationContainer.querySelector(".btn-prev");
    const nextBtn = paginationContainer.querySelector(".btn-next");
    const pageInfo = paginationContainer.querySelector(".page-info");

    const from = (this.currentPage - 1) * this.itemsPerPage;
    const to = from + this.itemsPerPage - 1;

    // UI: Hiển thị Loading Spinner trong Table
    tableBody.innerHTML = `<tr><td colspan="10" style="text-align:center; padding:40px;"><i class="fa-solid fa-spinner fa-spin" style="font-size:24px; color:#0052cc; margin-bottom:10px;"></i><br><span style="color:#666; font-size:14px;">Đang tải dữ liệu...</span></td></tr>`;

    const { data, error, count } = await supabase
      .from("locations")
      .select("*, categories(name)", { count: "exact" })
      .order("id", { ascending: false })
      .range(from, to);

    if (error) return console.error("Lỗi tải địa điểm:", error);

    this.totalPages = Math.ceil(count / this.itemsPerPage) || 1;
    document.getElementById("stat-location-count").textContent = count;
    pageInfo.textContent = `Trang ${this.currentPage} / ${this.totalPages}`;
    prevBtn.disabled = this.currentPage === 1;
    nextBtn.disabled = this.currentPage === this.totalPages;

    tableBody.innerHTML = "";
    if (data.length === 0) {
      tableBody.innerHTML =
        "<tr><td colspan='5' style='text-align:center;'>Không có dữ liệu.</td></tr>";
      return;
    }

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

    this.bindActionButtons();
  },

  bindActionButtons: function () {
    const self = this;
    const supabase = window.DashboardApp.supabase;

    document.querySelectorAll(".delete").forEach((btn) =>
      btn.addEventListener("click", async (e) => {
        const id = e.currentTarget.getAttribute("data-id");
        if (confirm("Bạn có chắc chắn muốn xóa địa điểm này?")) {
          // Khóa nút và xoay
          const currentHtml = e.currentTarget.innerHTML;
          e.currentTarget.innerHTML =
            '<i class="fa-solid fa-spinner fa-spin"></i>';
          e.currentTarget.disabled = true;

          await supabase.from("locations").delete().eq("id", id);
          self.loadLocationsFromDB();
        }
      }),
    );

    document.querySelectorAll(".edit").forEach((btn) =>
      btn.addEventListener("click", (e) => {
        const rawData = e.currentTarget.getAttribute("data-item");
        const item = JSON.parse(decodeURIComponent(rawData));

        document.getElementById("loc-id").value = item.id;
        document.getElementById("loc-name").value = item.name;
        document.getElementById("loc-category").value = item.category_id;
        document.getElementById("loc-lat").value = item.lat;
        document.getElementById("loc-lng").value = item.lng;
        document.getElementById("loc-desc").value = item.description || "";

        document.getElementById("loc-current-image").value =
          item.image_url || "";
        document.getElementById("loc-image-file").value = "";
        const previewContainer = document.getElementById(
          "image-preview-container",
        );
        const previewImg = document.getElementById("loc-image-preview");

        if (item.image_url) {
          previewImg.src = item.image_url;
          previewContainer.style.display = "block";
        } else {
          previewContainer.style.display = "none";
        }

        document.getElementById("modal-title").textContent = "Sửa Địa Điểm";
        document.getElementById("location-modal").classList.add("active");

        setTimeout(() => {
          window.DashboardMap.init();
          if (window.DashboardMap.miniMap) {
            window.DashboardMap.miniMap.resize();
            window.DashboardMap.miniMap.flyTo({
              center: [item.lng, item.lat],
              zoom: 15,
            });
          }
          window.DashboardMap.setMarker(item.lng, item.lat);
        }, 300);
      }),
    );
  },

  setupModalEvents: function () {
    const modal = document.getElementById("location-modal");
    const self = this;

    document
      .getElementById("loc-image-file")
      .addEventListener("change", function (e) {
        const file = e.target.files[0];
        if (file) {
          const reader = new FileReader();
          reader.onload = function (e) {
            document.getElementById("loc-image-preview").src = e.target.result;
            document.getElementById("image-preview-container").style.display =
              "block";
          };
          reader.readAsDataURL(file);
        }
      });

    function resetAndCloseModal() {
      document.getElementById("loc-id").value = "";
      document.getElementById("loc-name").value = "";
      document.getElementById("loc-lat").value = "";
      document.getElementById("loc-lng").value = "";
      document.getElementById("loc-desc").value = "";
      document.getElementById("loc-category").value = "1";
      document.getElementById("loc-current-image").value = "";
      document.getElementById("loc-image-file").value = "";
      document.getElementById("image-preview-container").style.display = "none";
      document.getElementById("upload-status").style.display = "none";

      const saveBtn = document.getElementById("save-location-btn");
      saveBtn.disabled = false;
      saveBtn.innerHTML = "Lưu Địa Điểm";

      document.getElementById("modal-title").textContent = "Thêm Địa Điểm Mới";
      window.DashboardMap.resetMap();
      modal.classList.remove("active");
    }

    document
      .getElementById("add-location-btn")
      .addEventListener("click", () => {
        resetAndCloseModal();
        modal.classList.add("active");
        setTimeout(() => window.DashboardMap.init(), 300);
      });

    document
      .getElementById("close-modal-btn")
      .addEventListener("click", resetAndCloseModal);
    document
      .getElementById("cancel-modal-btn")
      .addEventListener("click", resetAndCloseModal);

    document
      .getElementById("save-location-btn")
      .addEventListener("click", async (e) => {
        const btn = e.target;
        const supabase = window.DashboardApp.supabase;
        const currentUser = window.DashboardApp.currentUser;
        const currentProfile = window.DashboardApp.currentProfile;

        const locId = document.getElementById("loc-id").value;
        const name = document.getElementById("loc-name").value.trim();
        const category_id = parseInt(
          document.getElementById("loc-category").value,
        );
        const lat = parseFloat(document.getElementById("loc-lat").value);
        const lng = parseFloat(document.getElementById("loc-lng").value);
        const description = document.getElementById("loc-desc").value.trim();
        let image_url = document.getElementById("loc-current-image").value;

        if (!name || isNaN(lat) || isNaN(lng)) {
          return alert(
            "Bạn chưa Click chọn tọa độ trên Bản đồ mini hoặc thiếu Tên!",
          );
        }

        // UI: Loading Status trên nút Lưu
        btn.disabled = true;
        btn.innerHTML =
          '<i class="fa-solid fa-spinner fa-spin"></i> Đang xử lý...';

        const fileInput = document.getElementById("loc-image-file");
        const file = fileInput.files[0];

        if (file) {
          document.getElementById("upload-status").style.display = "block";
          const fileExt = file.name.split(".").pop();
          const fileName = `${Date.now()}_${Math.random().toString(36).substring(7)}.${fileExt}`;

          const { data: uploadData, error: uploadError } =
            await supabase.storage
              .from("location-images")
              .upload(fileName, file);

          if (uploadError) {
            alert("Lỗi tải ảnh: " + uploadError.message);
            btn.disabled = false;
            btn.innerHTML = "Lưu Địa Điểm";
            document.getElementById("upload-status").style.display = "none";
            return;
          }

          const { data: publicUrlData } = supabase.storage
            .from("location-images")
            .getPublicUrl(fileName);

          image_url = publicUrlData.publicUrl;
          document.getElementById("upload-status").style.display = "none";
        }

        const finalStatus =
          currentProfile?.role === "admin" ? "active" : "pending";
        const payload = { category_id, name, description, lat, lng, image_url };

        if (locId) {
          if (currentProfile?.role === "manager") payload.status = "pending";
          const { error } = await supabase
            .from("locations")
            .update(payload)
            .eq("id", locId);
          if (error) alert("Lỗi khi lưu sửa đổi: " + error.message);
        } else {
          payload.owner_id = currentUser.id;
          payload.status = finalStatus;
          const { error } = await supabase.from("locations").insert([payload]);
          if (error) alert("Lỗi khi thêm mới: " + error.message);
        }

        resetAndCloseModal();
        self.currentPage = 1;
        self.loadLocationsFromDB();
        if (currentProfile?.role === "admin" && window.DashboardUsers) {
          window.DashboardUsers.loadPendingLocations();
        }
      });
  },
};
