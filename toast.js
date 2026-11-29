/* ============================================================
   NUISAP MAP – TOAST NOTIFICATION SYSTEM v2
   Vanilla JS – Không dùng thư viện ngoài
   Expose: window.Toast.show(message, type, duration)
           window.ConfirmModal.show(message, confirmText, cancelText, type)
           window.PromptModal.show(message, defaultValue, placeholder)
           window.AlertModal.show(title, message, type)
   ============================================================ */

(function (global) {
  "use strict";

  // ---- Cấu hình mặc định ----
  var DEFAULTS = {
    duration: 3500,   // ms tự đóng
    maxStack: 5,      // số toast tối đa hiển thị cùng lúc
  };

  var ICONS = {
    success: '<i class="fa-solid fa-circle-check"></i>',
    error:   '<i class="fa-solid fa-triangle-exclamation"></i>',
    warning: '<i class="fa-solid fa-circle-exclamation"></i>',
    info:    '<i class="fa-solid fa-circle-info"></i>',
  };

  var LABELS = {
    success: "Thành công",
    error:   "Lỗi",
    warning: "Cảnh báo",
    info:    "Thông tin",
  };

  // ---- Khởi tạo container ----
  function getContainer() {
    var c = document.getElementById("toast-container");
    if (!c) {
      c = document.createElement("div");
      c.id = "toast-container";
      document.body.appendChild(c);
    }
    return c;
  }

  // ---- Xóa toast cũ nếu vượt giới hạn stack ----
  function pruneStack(container) {
    var items = container.querySelectorAll(".toast-item:not(.toast-leaving)");
    if (items.length >= DEFAULTS.maxStack) {
      dismissToast(items[items.length - 1]); // Xóa toast cũ nhất (trên cùng)
    }
  }

  // ---- Hiệu ứng đóng toast ----
  function dismissToast(el) {
    if (!el || el.classList.contains("toast-leaving")) return;
    el.classList.add("toast-leaving");
    // Dừng progress bar
    var bar = el.querySelector(".toast-progress");
    if (bar) {
      bar.style.transition = "none";
      bar.style.width = bar.offsetWidth + "px";
    }
    setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 300);
  }

  // ============================================================
  // window.Toast
  // ============================================================
  var Toast = {
    /**
     * Hiển thị toast thông báo
     * @param {string} message  - Nội dung thông báo
     * @param {string} type     - "success" | "error" | "warning" | "info"
     * @param {number} duration - ms tự đóng (0 = không tự đóng)
     */
    show: function (message, type, duration) {
      if (typeof message !== "string" || !message.trim()) return;
      type     = type     || "info";
      duration = typeof duration === "number" ? duration : DEFAULTS.duration;

      // Đảm bảo type hợp lệ
      if (!ICONS[type]) type = "info";

      var container = getContainer();
      pruneStack(container);

      // ---- Tạo phần tử toast ----
      var el = document.createElement("div");
      el.className = "toast-item " + type;
      el.setAttribute("role", "alert");
      el.setAttribute("aria-live", "polite");

      var showProgress = duration > 0;

      el.innerHTML =
        '<span class="toast-icon">' + ICONS[type] + "</span>" +
        '<div class="toast-body">' +
          '<span class="toast-title">' + LABELS[type] + "</span>" +
          '<span class="toast-message">' + _escapeHtml(message) + "</span>" +
        "</div>" +
        '<button class="toast-close" aria-label="Đóng thông báo">' +
          '<i class="fa-solid fa-xmark"></i>' +
        "</button>" +
        (showProgress ? '<div class="toast-progress"></div>' : "");

      container.appendChild(el);

      // ---- Nút đóng ----
      var closeBtn = el.querySelector(".toast-close");
      closeBtn.addEventListener("click", function () {
        dismissToast(el);
      });

      // ---- Thanh tiến trình đếm ngược ----
      if (showProgress) {
        var bar = el.querySelector(".toast-progress");
        // Trigger reflow để animation bắt đầu từ 100%
        bar.getBoundingClientRect();
        bar.style.transition = "width " + duration + "ms linear";
        bar.style.width = "0%";
      }

      // ---- Tự đóng ----
      var timer = null;
      if (duration > 0) {
        timer = setTimeout(function () {
          dismissToast(el);
        }, duration);
      }

      // ---- Hover: tạm dừng đếm ngược ----
      // (Dùng CSS pause thay vì clearTimeout để progress bar mượt)
      el.addEventListener("mouseenter", function () {
        if (timer) clearTimeout(timer);
        var b = el.querySelector(".toast-progress");
        if (b) b.style.animationPlayState = "paused";
      });
      el.addEventListener("mouseleave", function () {
        // Lấy phần trăm còn lại từ width hiện tại
        var b = el.querySelector(".toast-progress");
        var remaining = 500; // Tối thiểu 500ms còn lại khi hover out
        if (b) {
          var pct = parseFloat(b.style.width || "100");
          remaining = Math.max(500, (pct / 100) * duration);
          b.style.transition = "width " + remaining + "ms linear";
          b.style.width = "0%";
        }
        timer = setTimeout(function () {
          dismissToast(el);
        }, remaining);
      });

      return el;
    },
  };

  // ============================================================
  // window.ConfirmModal – thay thế window.confirm()
  // ============================================================
  var ConfirmModal = {
    /**
     * @param {string} message      - Câu hỏi xác nhận
     * @param {string} confirmText  - Nút đồng ý (mặc định "Đồng ý")
     * @param {string} cancelText   - Nút hủy (mặc định "Hủy")
     * @param {string} type         - "danger" | "info"
     * @returns {Promise<boolean>}
     */
    show: function (message, confirmText, cancelText, type) {
      confirmText = confirmText || "Đồng ý";
      cancelText  = cancelText  || "Hủy";
      type        = type        || "danger";

      return new Promise(function (resolve) {
        var btnColor  = type === "danger" ? "#ef4444" : "#0052cc";
        var iconClass = type === "danger" ? "fa-circle-exclamation" : "fa-circle-question";

        var overlay = document.createElement("div");
        overlay.className = "custom-confirm-overlay";
        overlay.innerHTML =
          '<div class="custom-confirm-box">' +
            '<i class="fa-solid ' + iconClass + '" style="color:' + btnColor + ';font-size:48px;margin-bottom:16px;"></i>' +
            '<h3 style="margin:0 0 8px;color:#1e293b;font-size:18px;">Xác nhận</h3>' +
            '<p style="margin:0;color:#64748b;font-size:14px;line-height:1.6;">' + _escapeHtml(message) + "</p>" +
            '<div class="custom-confirm-actions">' +
              '<button class="btn-cancel">' + _escapeHtml(cancelText) + "</button>" +
              '<button class="btn-confirm" style="background-color:' + btnColor + '">' + _escapeHtml(confirmText) + "</button>" +
            "</div>" +
          "</div>";

        document.body.appendChild(overlay);
        // Focus nút hủy cho accessibility
        setTimeout(function () {
          var cancelBtn = overlay.querySelector(".btn-cancel");
          if (cancelBtn) cancelBtn.focus();
        }, 50);

        function close(result) {
          overlay.style.opacity = "0";
          setTimeout(function () {
            if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
            resolve(result);
          }, 200);
        }

        overlay.querySelector(".btn-cancel").addEventListener("click",  function () { close(false); });
        overlay.querySelector(".btn-confirm").addEventListener("click", function () { close(true);  });

        // Bấm ESC để hủy
        function onKey(e) {
          if (e.key === "Escape") { close(false); document.removeEventListener("keydown", onKey); }
          if (e.key === "Enter")  { close(true);  document.removeEventListener("keydown", onKey); }
        }
        document.addEventListener("keydown", onKey);
      });
    },
  };

  // ============================================================
  // window.PromptModal – thay thế window.prompt()
  // ============================================================
  var PromptModal = {
    /**
     * @param {string} message       - Nhãn/câu hỏi
     * @param {string} defaultValue  - Giá trị điền sẵn
     * @param {string} placeholder   - Placeholder của textarea
     * @returns {Promise<string|null>} – null nếu hủy, string nếu xác nhận
     */
    show: function (message, defaultValue, placeholder) {
      defaultValue = defaultValue || "";
      placeholder  = placeholder  || "";

      return new Promise(function (resolve) {
        var overlay = document.createElement("div");
        overlay.className = "custom-confirm-overlay";
        overlay.innerHTML =
          '<div class="custom-confirm-box">' +
            '<i class="fa-solid fa-pen-to-square" style="color:#0052cc;font-size:40px;margin-bottom:12px;"></i>' +
            '<h3 style="margin:0 0 4px;color:#1e293b;font-size:17px;">Nhập nội dung</h3>' +
            '<p style="margin:0;color:#64748b;font-size:13px;line-height:1.5;">' + _escapeHtml(message) + "</p>" +
            '<textarea class="custom-prompt-textarea" placeholder="' + _escapeHtml(placeholder) + '">' +
              _escapeHtml(defaultValue) +
            "</textarea>" +
            '<div class="custom-confirm-actions">' +
              '<button class="btn-cancel">Hủy</button>' +
              '<button class="btn-confirm" style="background-color:#0052cc">Xác nhận</button>' +
            "</div>" +
          "</div>";

        document.body.appendChild(overlay);

        var textarea = overlay.querySelector(".custom-prompt-textarea");
        // Đặt cursor cuối text
        setTimeout(function () {
          textarea.focus();
          textarea.setSelectionRange(textarea.value.length, textarea.value.length);
        }, 50);

        function close(result) {
          overlay.style.opacity = "0";
          setTimeout(function () {
            if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
            resolve(result);
          }, 200);
        }

        overlay.querySelector(".btn-cancel").addEventListener("click",  function () { close(null); });
        overlay.querySelector(".btn-confirm").addEventListener("click", function () {
          var val = textarea.value.trim();
          close(val === "" ? null : val);
        });

        // Ctrl+Enter để xác nhận, ESC để hủy
        textarea.addEventListener("keydown", function (e) {
          if (e.key === "Escape") { close(null); }
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            var val = textarea.value.trim();
            close(val === "" ? null : val);
          }
        });
      });
    },
  };

  // ============================================================
  // window.AlertModal – thay thế window.alert()
  // ============================================================
  var AlertModal = {
    /**
     * @param {string} title   - Tiêu đề
     * @param {string} message - Nội dung chi tiết
     * @param {string} type    - "success" | "error" | "warning" | "info"
     * @returns {Promise<void>}
     */
    show: function (title, message, type) {
      type = type || "success";

      var colorMap = { success: "#10b981", error: "#ef4444", warning: "#f59e0b", info: "#0052cc" };
      var iconMap  = { success: "fa-trophy", error: "fa-location-crosshairs", warning: "fa-bell", info: "fa-circle-info" };
      var btnMap   = { success: "Tuyệt vời!", error: "Đã hiểu", warning: "Đã hiểu", info: "OK" };

      var color   = colorMap[type] || colorMap.info;
      var icon    = iconMap[type]  || iconMap.info;
      var btnText = btnMap[type]   || "OK";

      return new Promise(function (resolve) {
        var overlay = document.createElement("div");
        overlay.className = "custom-confirm-overlay";
        overlay.innerHTML =
          '<div class="custom-confirm-box">' +
            '<i class="fa-solid ' + icon + '" style="color:' + color + ';font-size:52px;margin-bottom:16px;"></i>' +
            '<h3 style="margin:0 0 8px;color:#1e293b;font-size:20px;">' + _escapeHtml(title) + "</h3>" +
            '<p style="margin:0 0 24px;color:#64748b;font-size:15px;line-height:1.5;">' + _escapeHtml(message) + "</p>" +
            '<button class="btn-confirm" style="' +
              'background-color:' + color + ';width:100%;padding:13px;border-radius:12px;' +
              'border:none;color:white;font-weight:600;font-size:15px;cursor:pointer;' +
              'font-family:inherit;transition:filter 0.2s;' +
            '">' + _escapeHtml(btnText) + "</button>" +
          "</div>";

        document.body.appendChild(overlay);
        setTimeout(function () {
          var btn = overlay.querySelector(".btn-confirm");
          if (btn) btn.focus();
        }, 50);

        function close() {
          overlay.style.opacity = "0";
          setTimeout(function () {
            if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
            resolve();
          }, 200);
        }

        overlay.querySelector(".btn-confirm").addEventListener("click", close);
        document.addEventListener("keydown", function onKey(e) {
          if (e.key === "Escape" || e.key === "Enter") {
            document.removeEventListener("keydown", onKey);
            close();
          }
        });
      });
    },
  };

  // ============================================================
  // Helper: escape HTML để tránh XSS
  // ============================================================
  function _escapeHtml(str) {
    if (window.Phase2Engine && window.Phase2Engine.escapeHTML) {
      return window.Phase2Engine.escapeHTML(str);
    }
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // ============================================================
  // Expose ra global
  // ============================================================
  global.Toast       = Toast;
  global.ConfirmModal = ConfirmModal;
  global.PromptModal  = PromptModal;
  global.AlertModal   = AlertModal;

  // Alias ngắn gọn để dùng trong auth.html và các file cũ
  // window.showToast(message, type, duration) – tương thích ngược
  global.showToast = function (message, type, duration) {
    Toast.show(message, type, duration);
  };

})(window);
