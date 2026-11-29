// ============================================================
// NUISAP MAP – ADMIN QR CODE GENERATOR & COUNTER PNG EXPORT
// File: js/admin-qr.js
// Tạo mã QR Deep-link ngay trên trình duyệt (không cần backend)
// và kết xuất ảnh PNG Standee kèm tên Địa điểm / Đặc sản để in tại quầy.
// ============================================================
(function () {
  "use strict";
  if (window.AdminQRModal) return;

  function slugifyFileName(str) {
    return (
      String(str || "nuisap")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/đ/gi, "d")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 60) || "nuisap"
    );
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  // Tự động ngắt dòng văn bản tiếng Việt trên Canvas (tối đa maxLines dòng)
  function wrapCanvasText(ctx, text, maxWidth, maxLines) {
    const words = String(text || "").trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) return [""];

    const lines = [];
    let current = words[0];

    for (let i = 1; i < words.length; i++) {
      const candidate = current + " " + words[i];
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);

    if (lines.length > maxLines) {
      const truncated = lines.slice(0, maxLines);
      let last = truncated[maxLines - 1];
      while (last.length > 3 && ctx.measureText(last + "…").width > maxWidth) {
        last = last.slice(0, -1).trim();
      }
      truncated[maxLines - 1] = last + "…";
      return truncated;
    }
    return lines;
  }

  const AdminQRModal = {
    initialized: false,
    currentFileName: "QR_NuiSap.png",
    currentUrl: "",

    init() {
      if (this.initialized) return;
      const modal = document.getElementById("qr-generator-modal");
      if (!modal) return;
      this.initialized = true;

      document
        .getElementById("close-qr-modal")
        ?.addEventListener("click", () => this.close());

      modal.addEventListener("click", (e) => {
        if (e.target === modal) this.close();
      });

      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && modal.classList.contains("active")) {
          this.close();
        }
      });

      document
        .getElementById("btn-admin-qr-copy")
        ?.addEventListener("click", () => this._copyUrl());

      document
        .getElementById("btn-admin-qr-download")
        ?.addEventListener("click", () => this._downloadPng());
    },

    openForLocation(item) {
      if (!item || item.id === undefined || item.id === null) return;
      const deepLink = new URL(
        `index.html?loc=${encodeURIComponent(item.id)}`,
        window.location.href,
      ).href;

      this.open({
        type: "location",
        title: item.name || `Địa điểm #${item.id}`,
        subtitle: item.categories?.name
          ? `${item.categories.name} · Du lịch Núi Sập`
          : "Điểm đến Du lịch Núi Sập",
        badgeText: "BẢN ĐỒ SỐ DU LỊCH NÚI SẬP",
        ctaText: "Quét mã QR để xem giá niêm yết & chỉ đường",
        accentColor: "#0052cc",
        accentBg: "#eff6ff",
        url: deepLink,
        fileName: `QR_DiaDiem_${slugifyFileName(item.name)}.png`,
      });
    },

    openForSpecialty(item) {
      if (!item || !item.id) return;
      const deepLink = new URL(
        `specialties.html?spec=${encodeURIComponent(item.id)}`,
        window.location.href,
      ).href;

      this.open({
        type: "specialty",
        title: item.name || "Đặc sản Thoại Sơn",
        subtitle: item.seller_name
          ? `Cơ sở: ${item.seller_name}`
          : "Đặc sản Thoại Sơn, An Giang",
        badgeText: "ĐẶC SẢN THOẠI SƠN · AN GIANG",
        ctaText: "Quét mã QR để xem thông tin, giá & đặt mua",
        accentColor: "#d97706",
        accentBg: "#fffbeb",
        url: deepLink,
        fileName: `QR_DacSan_${slugifyFileName(item.name)}.png`,
      });
    },

    open(config) {
      this.init();
      const modal = document.getElementById("qr-generator-modal");
      const posterCanvas = document.getElementById("admin-qr-poster-canvas");
      const urlInput = document.getElementById("admin-qr-url-input");
      const modalTitle = document.getElementById("qr-modal-title");

      if (!modal || !posterCanvas) return;

      if (typeof window.QRCode !== "function") {
        window.Toast?.show(
          "Thư viện tạo mã QR chưa tải xong (vui lòng kiểm tra kết nối mạng).",
          "error",
        );
        return;
      }

      this.currentUrl = config.url;
      this.currentFileName = config.fileName || "QR_NuiSap.png";
      if (urlInput) urlInput.value = config.url;
      if (modalTitle) {
        modalTitle.textContent =
          config.type === "specialty"
            ? "Mã QR Đặc sản (In tại quầy)"
            : "Mã QR Địa điểm (In tại quầy)";
      }

      // 1. Sinh QR độ phân giải cao trong thẻ tạm ẩn
      const tempHolder = document.createElement("div");
      new window.QRCode(tempHolder, {
        text: config.url,
        width: 520,
        height: 520,
        colorDark: "#0f172a",
        colorLight: "#ffffff",
        correctLevel: window.QRCode.CorrectLevel.H,
      });

      const qrCanvas = tempHolder.querySelector("canvas");
      const qrImg = tempHolder.querySelector("img");

      if (qrCanvas) {
        this._renderPosterCanvas(posterCanvas, qrCanvas, config);
      } else if (qrImg) {
        if (qrImg.complete) {
          this._renderPosterCanvas(posterCanvas, qrImg, config);
        } else {
          qrImg.onload = () =>
            this._renderPosterCanvas(posterCanvas, qrImg, config);
        }
      }

      modal.classList.add("active");
    },

    _renderPosterCanvas(canvas, qrSource, config) {
      const W = 800;
      const H = 1040;
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext("2d");

      // Nền ngoài trắng sạch
      ctx.fillStyle = "#f8fafc";
      ctx.fillRect(0, 0, W, H);

      // Khung thẻ chính bo góc
      drawRoundedRect(ctx, 28, 28, W - 56, H - 56, 36);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#e2e8f0";
      ctx.stroke();

      // Thanh màu nhấn trên đỉnh thẻ
      ctx.save();
      drawRoundedRect(ctx, 28, 28, W - 56, H - 56, 36);
      ctx.clip();
      ctx.fillStyle = config.accentColor || "#0052cc";
      ctx.fillRect(28, 28, W - 56, 16);
      ctx.restore();

      // Huy hiệu tiêu đề phía trên
      ctx.font = "bold 21px 'Segoe UI', Arial, sans-serif";
      const badgeText = config.badgeText || "DU LỊCH NÚI SẬP";
      const badgePadX = 28;
      const badgeW = Math.min(W - 140, ctx.measureText(badgeText).width + badgePadX * 2);
      const badgeX = (W - badgeW) / 2;
      const badgeY = 76;

      drawRoundedRect(ctx, badgeX, badgeY, badgeW, 48, 24);
      ctx.fillStyle = config.accentBg || "#eff6ff";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = config.accentColor || "#0052cc";
      ctx.stroke();

      ctx.fillStyle = config.accentColor || "#0052cc";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(badgeText, W / 2, badgeY + 25);

      // Khung bao quanh mã QR
      const qrBoxSize = 564;
      const qrBoxX = (W - qrBoxSize) / 2;
      const qrBoxY = 154;
      drawRoundedRect(ctx, qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, 28);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = "#cbd5e1";
      ctx.stroke();

      // Vẽ mã QR sắc nét không làm mờ pixel
      const prevSmooth = ctx.imageSmoothingEnabled;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(qrSource, qrBoxX + 22, qrBoxY + 22, 520, 520);
      ctx.imageSmoothingEnabled = prevSmooth;

      // Tên Địa điểm / Đặc sản in đậm dưới mã QR (tự ngắt tối đa 2 dòng)
      ctx.fillStyle = "#0f172a";
      ctx.font = "bold 36px 'Segoe UI', Arial, sans-serif";
      const titleLines = wrapCanvasText(ctx, config.title, W - 130, 2);
      let cursorY = 774;
      titleLines.forEach((line) => {
        ctx.fillText(line, W / 2, cursorY);
        cursorY += 46;
      });

      // Phụ đề (Tên cơ sở bán hoặc Danh mục)
      if (config.subtitle) {
        ctx.fillStyle = "#475569";
        ctx.font = "600 24px 'Segoe UI', Arial, sans-serif";
        const subLines = wrapCanvasText(ctx, config.subtitle, W - 140, 1);
        ctx.fillText(subLines[0], W / 2, cursorY + 8);
        cursorY += 44;
      }

      // Đường kẻ mảnh phân cách & lời kêu gọi quét mã
      ctx.beginPath();
      ctx.moveTo(140, H - 108);
      ctx.lineTo(W - 140, H - 108);
      ctx.strokeStyle = "#e2e8f0";
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = config.accentColor || "#0052cc";
      ctx.font = "bold 21px 'Segoe UI', Arial, sans-serif";
      ctx.fillText(
        config.ctaText || "Quét mã QR bằng Camera hoặc Zalo",
        W / 2,
        H - 68,
      );
    },

    async _copyUrl() {
      if (!this.currentUrl) return;
      let ok = false;
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        try {
          await navigator.clipboard.writeText(this.currentUrl);
          ok = true;
        } catch (_) {}
      }
      if (!ok) {
        const input = document.getElementById("admin-qr-url-input");
        if (input) {
          input.select();
          try {
            ok = document.execCommand("copy");
          } catch (_) {}
        }
      }
      if (ok) {
        window.Toast?.show("Đã sao chép đường dẫn Deep-link!", "success");
      } else {
        window.Toast?.show("Không thể sao chép tự động.", "warning");
      }
    },

    _downloadPng() {
      const canvas = document.getElementById("admin-qr-poster-canvas");
      if (!canvas) return;
      try {
        const dataUrl = canvas.toDataURL("image/png");
        const link = document.createElement("a");
        link.href = dataUrl;
        link.download = this.currentFileName || "QR_NuiSap.png";
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        window.Toast?.show("Đã tải xuống ảnh PNG mã QR in tại quầy!", "success");
      } catch (err) {
        console.error("[AdminQRModal] Lỗi xuất PNG:", err);
        window.Toast?.show("Không thể xuất ảnh PNG trên trình duyệt này.", "error");
      }
    },

    close() {
      document.getElementById("qr-generator-modal")?.classList.remove("active");
    },
  };

  window.AdminQRModal = AdminQRModal;
})();
