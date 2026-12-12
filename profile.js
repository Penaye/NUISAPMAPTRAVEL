document.addEventListener("DOMContentLoaded", async () => {
  const supabase = window.supabaseClient;

  const escHtml = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  // Nút "Thoát" ở góc trên: trở lại trang trước đó (hoặc về Bản đồ nếu mở trực tiếp)
  document.getElementById("btn-back-profile")?.addEventListener("click", () => {
    try {
      if (document.referrer) {
        const refUrl = new URL(document.referrer);
        const isSameOrigin = refUrl.origin === window.location.origin;
        const isAuthOrSelf = /(^|\/)(auth|profile)(\.html)?$/i.test(refUrl.pathname);
        if (isSameOrigin && !isAuthOrSelf && window.history.length > 1) {
          window.history.back();
          return;
        }
      }
    } catch (_) {}
    window.location.href = "index.html";
  });

  // 1. Kiểm tra đăng nhập, chưa đăng nhập thì đuổi ra trang auth
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) {
    Toast.show("Vui lòng đăng nhập để xem trang cá nhân!");
    const returnTo = encodeURIComponent(
      window.location.pathname + window.location.search + window.location.hash,
    );
    window.location.href = `auth.html?redirect=${returnTo}`;
    return;
  }

  const user = session.user;
  window.AuthService?.initGlobalAuthListener();
  const emailDisplayEl = document.getElementById("security-user-email");
  if (emailDisplayEl) {
    emailDisplayEl.textContent = user.email || "Tài khoản hiện tại";
  }
  const headerEmailEl = document.getElementById("profile-header-email");
  if (headerEmailEl) {
    headerEmailEl.textContent = user.email || "Tài khoản đã xác thực";
  }

  // 2. TẢI THÔNG TIN PROFILE HIỆN TẠI
  const { data: profile } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .single();

  if (profile) {
    document.getElementById("profile-name").value = profile.full_name || "";
    if (profile.avatar_url) {
      document.getElementById("profile-avatar-preview").src =
        profile.avatar_url;
    }
    const roleBadgeEl = document.getElementById("profile-role-badge");
    if (roleBadgeEl) {
      const roleLabels = {
        admin: "Quản trị viên",
        manager: "Tiểu thương / Chủ quản",
        user: "Thành viên",
      };
      roleBadgeEl.textContent = roleLabels[profile.role] || "Thành viên";
    }
  }

  // 3. XỬ LÝ PREVIEW KHI CHỌN ẢNH AVATAR
  const avatarInput = document.getElementById("profile-avatar-file");
  const avatarPreview = document.getElementById("profile-avatar-preview");
  avatarInput.addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (e) => (avatarPreview.src = e.target.result);
      reader.readAsDataURL(file);
    }
  });

  // 4. LƯU PROFILE (UPLOAD ẢNH LÊN STORAGE + UPDATE DATABASE)
  document
    .getElementById("btn-save-profile")
    .addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      const newName = document.getElementById("profile-name").value.trim();
      const file = avatarInput.files[0];

      if (!newName) return Toast.show("Vui lòng nhập tên hiển thị!", "warning");

      btn.disabled = true;
      btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Đang lưu...';

      let updatedAvatarUrl = profile?.avatar_url || null;

      // Nếu có chọn file mới thì upload vào bucket 'avatars'
      if (file) {
        const fileExt = file.name.split(".").pop();
        const fileName = `${user.id}_${Date.now()}.${fileExt}`;

        const { error: uploadError } = await supabase.storage
          .from("avatars")
          .upload(fileName, file, { upsert: true });

        if (uploadError) {
          Toast.show("Lỗi tải ảnh đại diện: " + uploadError.message, "error");
          btn.disabled = false;
          btn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Lưu Thay Đổi';
          return;
        }

        const { data: publicUrlData } = supabase.storage
          .from("avatars")
          .getPublicUrl(fileName);

        updatedAvatarUrl = publicUrlData.publicUrl;
      }

      // Update thông tin vào bảng profiles
      const { error } = await supabase
        .from("profiles")
        .update({ full_name: newName, avatar_url: updatedAvatarUrl })
        .eq("id", user.id);

      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Lưu Thay Đổi';

      if (error) Toast.show("Lỗi khi cập nhật thông tin: " + error.message, "error");
      else {
        Toast.show("Cập nhật hồ sơ thành công!", "success");
        avatarInput.value = ""; // Xóa input file sau khi up thành công
      }
    });

  // 4B. XÁC MINH LẠI DANH TÍNH BẰNG MÃ OTP & ĐỔI MẬT KHẨU (Reauthentication)
  const btnSendOtp = document.getElementById("btn-send-reauth-otp");
  const btnAlreadyHaveOtp = document.getElementById("btn-already-have-otp");
  const step2Box = document.getElementById("reauth-step2-box");
  const otpInput = document.getElementById("reauth-otp-input");
  const newPasswordInput = document.getElementById("reauth-new-password");
  const confirmPasswordInput = document.getElementById("reauth-confirm-password");
  const btnConfirmPw = document.getElementById("btn-confirm-password-change");
  let otpCooldownTimer = null;

  function startOtpCooldown(seconds = 60) {
    if (!btnSendOtp) return;
    let remaining = seconds;
    btnSendOtp.disabled = true;
    if (otpCooldownTimer) clearInterval(otpCooldownTimer);
    btnSendOtp.innerHTML = `<i class="fa-solid fa-clock"></i> Gửi lại mã sau (${remaining}s)`;
    otpCooldownTimer = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        clearInterval(otpCooldownTimer);
        otpCooldownTimer = null;
        btnSendOtp.disabled = false;
        btnSendOtp.innerHTML =
          '<i class="fa-solid fa-rotate-right"></i> Gửi lại mã OTP qua Email';
      } else {
        btnSendOtp.innerHTML = `<i class="fa-solid fa-clock"></i> Gửi lại mã sau (${remaining}s)`;
      }
    }, 1000);
  }

  // Chỉ cho phép nhập chữ số vào ô OTP 6 số
  otpInput?.addEventListener("input", () => {
    otpInput.value = otpInput.value.replace(/\D/g, "").slice(0, 6);
  });

  btnAlreadyHaveOtp?.addEventListener("click", () => {
    step2Box?.classList.add("active");
    otpInput?.focus();
  });

  // Bước 1: Gọi supabase.auth.reauthenticate() gửi OTP 6 số về email
  btnSendOtp?.addEventListener("click", async () => {
    if (!window.AuthService) {
      Toast.show("Không tải được module xác thực (auth.js).", "error");
      return;
    }
    btnSendOtp.disabled = true;
    btnSendOtp.innerHTML =
      '<i class="fa-solid fa-spinner fa-spin"></i> Đang gửi mã OTP...';

    try {
      await window.AuthService.reauthenticate();
      Toast.show(
        "Đã gửi mã OTP 6 chữ số đến email của bạn! Vui lòng kiểm tra hộp thư.",
        "success",
        6000,
      );
      step2Box?.classList.add("active");
      otpInput?.focus();
      startOtpCooldown(60);
    } catch (err) {
      btnSendOtp.disabled = false;
      btnSendOtp.innerHTML =
        '<i class="fa-solid fa-paper-plane"></i> Gửi mã OTP 6 số qua Email';
      Toast.show(window.AuthService.translateError(err), "error", 5000);
    }
  });

  // Bước 2: Gọi supabase.auth.updateUser({ password: newPassword, nonce: otpCode })
  btnConfirmPw?.addEventListener("click", async () => {
    if (!window.AuthService) {
      Toast.show("Không tải được module xác thực (auth.js).", "error");
      return;
    }
    const otpCode = (otpInput?.value || "").trim();
    const newPassword = newPasswordInput?.value || "";
    const confirmPassword = confirmPasswordInput?.value || "";

    if (!/^\d{6}$/.test(otpCode)) {
      Toast.show("Vui lòng nhập đúng mã OTP gồm 6 chữ số từ email!", "warning");
      otpInput?.focus();
      return;
    }
    if (newPassword.length < 6) {
      Toast.show("Mật khẩu mới phải có ít nhất 6 ký tự!", "warning");
      newPasswordInput?.focus();
      return;
    }
    if (newPassword !== confirmPassword) {
      Toast.show("Mật khẩu xác nhận không khớp!", "warning");
      confirmPasswordInput?.focus();
      return;
    }

    const originalHtml = btnConfirmPw.innerHTML;
    btnConfirmPw.disabled = true;
    btnConfirmPw.innerHTML =
      '<i class="fa-solid fa-spinner fa-spin"></i> Đang xác minh & cập nhật...';

    try {
      await window.AuthService.updatePasswordWithOtp(newPassword, otpCode);
      Toast.show("Đổi mật khẩu mới thành công!", "success", 5000);
      if (otpInput) otpInput.value = "";
      if (newPasswordInput) newPasswordInput.value = "";
      if (confirmPasswordInput) confirmPasswordInput.value = "";
      step2Box?.classList.remove("active");
    } catch (err) {
      Toast.show(window.AuthService.translateError(err), "error", 5500);
    } finally {
      btnConfirmPw.disabled = false;
      btnConfirmPw.innerHTML = originalHtml;
    }
  });

  // 5. LẤY & HIỂN THỊ DANH SÁCH REVIEW CỦA CHÍNH MÌNH ĐÃ VIẾT
  async function loadMyReviews() {
    const listEl = document.getElementById("my-reviews-list");

    // Nối với bảng locations để lấy tên địa điểm
    const { data: reviews, error } = await supabase
      .from("reviews")
      .select("*, locations(name)")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });

    if (error) {
      listEl.innerHTML = '<p style="color:red;">Lỗi tải dữ liệu.</p>';
      return;
    }

    if (!reviews || reviews.length === 0) {
      listEl.innerHTML =
        '<p style="color: var(--text-sub); padding: 20px 0; text-align: center;">Bạn chưa có bài đánh giá nào.</p>';
      return;
    }

    // Lấy chức vụ của user hiện tại (đã được fetch ở đầu file profile.js)
    const userRole = profile?.role || "user";

    listEl.innerHTML = reviews
      .map((r) => {
        // ẨN NÚT XÓA NẾU CHỈ LÀ USER BÌNH THƯỜNG
        let deleteBtnHtml = "";
        if (userRole === "admin" || userRole === "manager") {
          deleteBtnHtml = `
            <div>
              <button class="btn-delete btn-del-review" data-id="${r.id}">
                <i class="fa-solid fa-trash"></i> Xóa đánh giá
              </button>
            </div>
          `;
        }

        const safeImgUrl =
          r.image_url && /^https?:\/\//i.test(String(r.image_url).trim())
            ? escHtml(String(r.image_url).trim())
            : "";

        return `
          <div class="review-item">
            <div class="review-header">
              <div>
                <div class="loc-name">
                  <i class="fa-solid fa-location-dot"></i>
                  ${escHtml(r.locations?.name || "Địa điểm không xác định")}
                </div>
                <span class="loc-date">${new Date(r.created_at).toLocaleDateString("vi-VN")}</span>
              </div>
              <div class="review-stars">★ ${Number(r.rating) || 5}/5</div>
            </div>
            <p class="review-text">${escHtml(r.comment || "")}</p>
            ${safeImgUrl ? `<img src="${safeImgUrl}" class="review-img" alt="Ảnh đánh giá" />` : ""}
            
            ${deleteBtnHtml}
          </div>
        `;
      })
      .join("");

    // Gắn sự kiện Xóa đánh giá (Sử dụng ConfirmModal)
    document.querySelectorAll(".btn-del-review").forEach((btn) => {
      btn.addEventListener("click", async (e) => {
        // 1. LƯU LẠI NÚT VÀO BIẾN TRƯỚC KHI AWAIT
        const currentBtn = e.currentTarget;
        const id = currentBtn.getAttribute("data-id");

        const isConfirmed = await window.ConfirmModal.show(
          "Bạn có chắc muốn xóa đánh giá này không?",
          "Xóa",
          "Hủy",
          "danger",
        );

        if (isConfirmed) {
          // 2. DÙNG BIẾN ĐÃ LƯU ĐỂ THAY ĐỔI GIAO DIỆN
          currentBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>';
          currentBtn.disabled = true;

          await supabase.from("reviews").delete().eq("id", id);
          loadMyReviews(); // Tải lại danh sách ngay lập tức
        }
      });
    });
  }

  // Gọi hàm load dữ liệu đánh giá
  loadMyReviews();

  // ===============================================
  // 6. XỬ LÝ ĐĂNG XUẤT (Sử dụng ConfirmModal)
  // ===============================================
  const btnLogout = document.getElementById("btn-logout-profile");
  if (btnLogout) {
    btnLogout.addEventListener("click", async () => {
      const isConfirmed = await window.ConfirmModal.show(
        "Bạn có chắc chắn muốn đăng xuất khỏi tài khoản?",
        "Đăng xuất",
        "Hủy",
        "danger",
      );

      if (isConfirmed) {
        btnLogout.disabled = true;
        btnLogout.innerHTML =
          '<i class="fa-solid fa-spinner fa-spin"></i> <span>Đang đăng xuất...</span>';
        try {
          localStorage.removeItem("nuisap_auth_return_url");
        } catch (_) {}
        await supabase.auth.signOut();
        window.location.replace("auth.html");
      }
    });
  }
});
