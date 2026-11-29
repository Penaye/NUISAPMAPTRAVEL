// ============================================================
// NUISAP MAP – 3-TIER PRICE VERIFICATION & REPORTING UI
// File: js/app/price-report-ui.js
// ============================================================
import { AppState } from "./state.js";
import { escapeHTML } from "./utils.js";

export async function loadLocationPrices(locId) {
  const container = document.getElementById("sb-prices");
  if (!container) return;

  container.innerHTML =
    '<div style="text-align:center; padding: 10px;"><i class="fa-solid fa-spinner fa-spin"></i> Đang tải dữ liệu giá...</div>';

  try {
    let listedItems = [];
    let communityReports = [];
    let usedOfflineFallback = false;

    if (navigator.onLine === false || !AppState.supabase) {
      usedOfflineFallback = true;
      listedItems = (AppState.allPriceItemsCache || []).filter(
        (p) => String(p.location_id) === String(locId),
      );
    } else {
      try {
        const [listedRes, communityRes] = await Promise.all([
          AppState.supabase
            .from("price_items")
            .select("*")
            .eq("location_id", locId)
            .order("updated_at", { ascending: false }),
          AppState.supabase
            .from("community_price_reports")
            .select("*")
            .eq("location_id", locId)
            .eq("is_test_data", false),
        ]);
        if (listedRes.error) throw listedRes.error;
        listedItems = listedRes.data || [];
        communityReports = communityRes.data || [];
      } catch (netErr) {
        usedOfflineFallback = true;
        listedItems = (AppState.allPriceItemsCache || []).filter(
          (p) => String(p.location_id) === String(locId),
        );
      }
    }

    AppState.activeLocationPriceItems = listedItems;
    populatePriceDropdowns(listedItems);
    window.OfflineCache?.syncOnlineOnlyButtons?.(
      usedOfflineFallback || !navigator.onLine,
    );

    if (listedItems.length === 0) {
      container.innerHTML = `
        <div class="price-container">
          <div class="price-header"><i class="fa-solid fa-tag"></i> Bảng giá & Xác minh cộng đồng</div>
          <p style="font-size: 13px; color: #64748b; margin: 0;">
            Chưa có bảng giá niêm yết từ cơ sở. Bạn có thể đóng góp giá thực trả đầu tiên bên dưới!
          </p>
        </div>`;
      return;
    }

    const wrapper = document.createElement("div");
    wrapper.className = "price-container";
    wrapper.innerHTML = `
      <div class="price-header" style="justify-content: space-between;">
        <span><i class="fa-solid fa-tag" style="color:#0052cc;"></i> Giá niêm yết & Thực trả</span>
        <span style="font-size:11px; font-weight:normal; color:#64748b;">Mẫu 90 ngày gần nhất</span>
      </div>`;

    const fmt = (v) =>
      window.Phase2Engine
        ? window.Phase2Engine.formatCurrency(v)
        : new Intl.NumberFormat("vi-VN").format(v);
    const condMap = window.Phase2Engine?.CONFIG.CONDITION_LABELS || {};

    listedItems.forEach((item) => {
      const evalResult = window.Phase2Engine
        ? window.Phase2Engine.evaluatePriceItem(item, communityReports)
        : {
            verifiedCount: 0,
            unverifiedCount: 0,
            status: "no_data",
            statusMessage: "",
          };

      const isOld =
        Math.floor((new Date() - new Date(item.updated_at)) / 86400000) > 90;
      const priceText =
        Number(item.price_min) === Number(item.price_max)
          ? fmt(item.price_min)
          : `${fmt(item.price_min)} - ${fmt(item.price_max)}`;

      const condLabel =
        condMap[item.condition_type || "normal"] || "Ngày thường";

      let communityHtml = "";
      if (evalResult.verifiedCount > 0) {
        communityHtml = `
          <div class="price-stats-sub">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <span><strong>Trung vị thực trả (Đã xác minh):</strong></span>
              <span style="color:#059669; font-weight:700;">${fmt(evalResult.medianPrice)} ${escapeHTML(item.unit)}</span>
            </div>
            <div style="font-size:11px; color:#64748b; margin-top:3px;">
              Số mẫu hợp lệ: <strong>${evalResult.verifiedCount}</strong> (${escapeHTML(evalResult.dateRangeText)})
              ${evalResult.unverifiedCount > 0 ? ` • Chờ duyệt: ${evalResult.unverifiedCount}` : ""}
            </div>
            <div class="price-badge-status ${evalResult.status}">
              ${
                evalResult.status === "warning_high"
                  ? '<i class="fa-solid fa-triangle-exclamation"></i>'
                  : evalResult.status === "normal"
                    ? '<i class="fa-solid fa-circle-check"></i>'
                    : '<i class="fa-solid fa-circle-info"></i>'
              }
              ${escapeHTML(evalResult.statusMessage)}
            </div>
          </div>`;
      } else {
        communityHtml = `
          <div class="price-stats-sub" style="background:#f8fafc;">
            <span style="font-size:11px; color:#64748b;">
              <i class="fa-regular fa-clock"></i> Chưa có mẫu xác minh${
                evalResult.unverifiedCount > 0
                  ? ` (Có ${evalResult.unverifiedCount} phản hồi đang chờ duyệt)`
                  : ""
              }.
            </span>
          </div>`;
      }

      const itemBlock = document.createElement("div");
      itemBlock.className = "price-item-block";
      itemBlock.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:baseline;">
          <div>
            <span class="price-name" style="${isOld ? "text-decoration:line-through;color:#94a3b8;" : ""}">
              ${escapeHTML(item.item_name)}
            </span>
            <span style="font-size:11px; color:#64748b; background:#e2e8f0; padding:1px 6px; border-radius:10px; margin-left:4px;">
              ${escapeHTML(condLabel)}
            </span>
          </div>
          <span class="price-value">
            ${priceText} <span class="price-unit">${escapeHTML(item.unit)}</span>
          </span>
        </div>
        ${communityHtml}
      `;
      wrapper.appendChild(itemBlock);
    });

    container.innerHTML = "";
    container.appendChild(wrapper);
  } catch (err) {
    console.error("Lỗi tải bảng giá:", err);
    container.innerHTML = "";
  }
}

export function populatePriceDropdowns(listedItems) {
  const cpSelect = document.getElementById("cp-service-select");
  const drSelect = document.getElementById("dr-service-select");
  if (!cpSelect || !drSelect) return;

  cpSelect.innerHTML =
    '<option value="">-- Tự nhập tên dịch vụ khác --</option>';
  drSelect.innerHTML =
    '<option value="">-- Chọn dịch vụ hoặc nhập bên dưới --</option>';

  (listedItems || []).forEach((item) => {
    const opt1 = document.createElement("option");
    opt1.value = item.id;
    opt1.textContent = `${item.item_name} (${item.unit})`;
    opt1.dataset.name = item.item_name;
    opt1.dataset.unit = item.unit;
    opt1.dataset.max = item.price_max;
    cpSelect.appendChild(opt1);

    const opt2 = opt1.cloneNode(true);
    drSelect.appendChild(opt2);
  });
}

export function initPriceReportUI() {
  const todayStr = new Date().toISOString().split("T")[0];
  const cpDateEl = document.getElementById("cp-transaction-date");
  if (cpDateEl) {
    cpDateEl.value = todayStr;
    cpDateEl.max = todayStr;
  }
  const drDateEl = document.getElementById("dr-incident-date");
  if (drDateEl) {
    drDateEl.value = todayStr;
    drDateEl.max = todayStr;
  }

  document
    .getElementById("btn-open-actual-price")
    ?.addEventListener("click", () => {
      if (!AppState.currentAuthUser) {
        return window.Toast?.show(
          "Vui lòng đăng nhập tại mục Hồ sơ để gửi giá thực trả!",
          "info",
        );
      }
      document.getElementById("actual-price-modal")?.classList.add("active");
    });

  document
    .getElementById("close-actual-price-modal")
    ?.addEventListener("click", () => {
      document.getElementById("actual-price-modal")?.classList.remove("active");
    });

  document
    .getElementById("cp-service-select")
    ?.addEventListener("change", (e) => {
      const opt = e.target.selectedOptions[0];
      if (opt && opt.value) {
        document.getElementById("cp-service-name").value =
          opt.dataset.name || "";
        document.getElementById("cp-service-unit").value =
          opt.dataset.unit || "";
      }
    });

  document.getElementById("cp-receipt-file")?.addEventListener("change", (e) => {
    const file = e.target.files[0];
    const label = document.getElementById("cp-receipt-label");
    if (label) {
      label.textContent = file
        ? `Đã chọn: ${file.name}`
        : "Đính kèm ảnh hóa đơn / bảng giá (Tùy chọn)";
    }
  });

  document
    .getElementById("btn-submit-actual-price")
    ?.addEventListener("click", async () => {
      if (
        !AppState.currentAuthUser ||
        !AppState.activeLocationId ||
        !AppState.supabase
      ) {
        return;
      }
      const priceItemId =
        document.getElementById("cp-service-select").value || null;
      const serviceName = document
        .getElementById("cp-service-name")
        .value.trim();
      const unit = document.getElementById("cp-service-unit").value.trim();
      const actualPrice = parseFloat(
        document.getElementById("cp-actual-price").value,
      );
      const txDate =
        document.getElementById("cp-transaction-date").value || todayStr;
      const condType =
        document.getElementById("cp-condition-type").value || "normal";
      const receiptFile = document.getElementById("cp-receipt-file")?.files[0];

      if (!serviceName || !unit || isNaN(actualPrice) || actualPrice < 0) {
        return window.Toast?.show(
          "Vui lòng điền đầy đủ tên dịch vụ, đơn vị và số tiền hợp lệ!",
          "info",
        );
      }

      const btn = document.getElementById("btn-submit-actual-price");
      btn.disabled = true;
      btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Đang gửi...';

      try {
        let receiptUrl = null;
        if (receiptFile) {
          const ext = receiptFile.name.split(".").pop();
          const path = `receipts/${Date.now()}_${Math.random().toString(36).substring(7)}.${ext}`;
          const { error: upErr } = await AppState.supabase.storage
            .from("review-images")
            .upload(path, receiptFile);
          if (!upErr) {
            receiptUrl = AppState.supabase.storage
              .from("review-images")
              .getPublicUrl(path).data.publicUrl;
          }
        }

        const { error } = await AppState.supabase
          .from("community_price_reports")
          .insert([
            {
              location_id: AppState.activeLocationId,
              price_item_id: priceItemId ? parseInt(priceItemId) : null,
              service_name: serviceName,
              unit: unit,
              actual_price: actualPrice,
              transaction_date: txDate,
              condition_type: condType,
              user_id: AppState.currentAuthUser.id,
              receipt_url: receiptUrl,
            },
          ]);

        if (error) {
          if (error.code === "23505") {
            throw new Error(
              "Bạn đã gửi giá cho dịch vụ này trong ngày hôm nay rồi.",
            );
          }
          throw error;
        }

        window.Toast?.show(
          "Đã ghi nhận giá thực trả! Dữ liệu đang chờ kiểm duyệt.",
          "success",
        );
        document
          .getElementById("actual-price-modal")
          ?.classList.remove("active");
        document.getElementById("cp-actual-price").value = "";
        document.getElementById("cp-receipt-file").value = "";
        document.getElementById("cp-receipt-label").textContent =
          "Đính kèm ảnh hóa đơn / bảng giá (Tùy chọn)";
        loadLocationPrices(AppState.activeLocationId);
      } catch (err) {
        window.Toast?.show(err.message || "Lỗi khi gửi dữ liệu.", "error");
      } finally {
        btn.disabled = false;
        btn.innerHTML =
          '<i class="fa-solid fa-check-circle"></i> Gửi dữ liệu xác minh';
      }
    });

  // Báo cáo thu sai giá niêm yết
  document
    .getElementById("btn-open-discrepancy-report")
    ?.addEventListener("click", () => {
      if (!AppState.currentAuthUser) {
        return window.Toast?.show(
          "Vui lòng đăng nhập tại mục Hồ sơ để gửi báo cáo!",
          "info",
        );
      }
      document.getElementById("discrepancy-modal")?.classList.add("active");
    });

  document
    .getElementById("close-discrepancy-modal")
    ?.addEventListener("click", () => {
      document.getElementById("discrepancy-modal")?.classList.remove("active");
    });

  document
    .getElementById("dr-service-select")
    ?.addEventListener("change", (e) => {
      const opt = e.target.selectedOptions[0];
      if (opt && opt.value) {
        document.getElementById("dr-service-name").value =
          opt.dataset.name || "";
        document.getElementById("dr-listed-price").value =
          opt.dataset.max || "";
      }
    });

  document
    .getElementById("dr-evidence-files")
    ?.addEventListener("change", (e) => {
      const count = e.target.files.length;
      const label = document.getElementById("dr-evidence-label");
      if (label) {
        label.textContent =
          count > 0
            ? `Đã chọn ${count} ảnh bằng chứng`
            : "Đính kèm ảnh bằng chứng / hóa đơn (Tùy chọn)";
      }
    });

  document
    .getElementById("btn-submit-discrepancy")
    ?.addEventListener("click", async () => {
      if (
        !AppState.currentAuthUser ||
        !AppState.activeLocationId ||
        !AppState.supabase
      ) {
        return;
      }
      const priceItemId =
        document.getElementById("dr-service-select").value || null;
      const serviceName = document
        .getElementById("dr-service-name")
        .value.trim();
      const listedPriceRaw = document.getElementById("dr-listed-price").value;
      const chargedPrice = parseFloat(
        document.getElementById("dr-charged-price").value,
      );
      const incidentDate =
        document.getElementById("dr-incident-date").value || todayStr;
      const condType =
        document.getElementById("dr-condition-type").value || "normal";
      const desc = document.getElementById("dr-description").value.trim();
      const files = Array.from(
        document.getElementById("dr-evidence-files")?.files || [],
      );

      if (
        !serviceName ||
        isNaN(chargedPrice) ||
        chargedPrice < 0 ||
        desc.length < 10
      ) {
        return window.Toast?.show(
          "Vui lòng nhập tên dịch vụ, giá bị thu và mô tả tối thiểu 10 ký tự!",
          "info",
        );
      }

      const btn = document.getElementById("btn-submit-discrepancy");
      btn.disabled = true;
      btn.innerHTML =
        '<i class="fa-solid fa-spinner fa-spin"></i> Đang gửi báo cáo...';

      try {
        let evidenceUrls = [];
        if (files.length > 0) {
          const upPromises = files.map(async (file) => {
            const ext = file.name.split(".").pop();
            const path = `reports/${Date.now()}_${Math.random().toString(36).substring(7)}.${ext}`;
            const { error: upErr } = await AppState.supabase.storage
              .from("review-images")
              .upload(path, file);
            if (!upErr) {
              return AppState.supabase.storage
                .from("review-images")
                .getPublicUrl(path).data.publicUrl;
            }
            return null;
          });
          evidenceUrls = (await Promise.all(upPromises)).filter(
            (u) => u !== null,
          );
        }

        const { error } = await AppState.supabase
          .from("price_discrepancy_reports")
          .insert([
            {
              location_id: AppState.activeLocationId,
              price_item_id: priceItemId ? parseInt(priceItemId) : null,
              service_name: serviceName,
              listed_price:
                listedPriceRaw !== "" ? parseFloat(listedPriceRaw) : null,
              charged_price: chargedPrice,
              condition_type: condType,
              incident_date: incidentDate,
              description: desc,
              evidence_urls: evidenceUrls,
              reporter_id: AppState.currentAuthUser.id,
            },
          ]);

        if (error) throw error;

        window.Toast?.show(
          "Đã gửi báo cáo thành công! Ban quản trị sẽ xác minh.",
          "success",
        );
        document
          .getElementById("discrepancy-modal")
          ?.classList.remove("active");
        document.getElementById("dr-description").value = "";
        document.getElementById("dr-charged-price").value = "";
        document.getElementById("dr-evidence-files").value = "";
        document.getElementById("dr-evidence-label").textContent =
          "Đính kèm ảnh bằng chứng / hóa đơn (Tùy chọn)";
      } catch (err) {
        window.Toast?.show(err.message || "Lỗi khi gửi báo cáo.", "error");
      } finally {
        btn.disabled = false;
        btn.innerHTML =
          '<i class="fa-solid fa-paper-plane"></i> Gửi Báo Cáo Vi Phạm';
      }
    });
}
