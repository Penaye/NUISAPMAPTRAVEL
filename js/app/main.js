// ============================================================
// NUISAP MAP – ES MODULE ENTRY POINT (js/app/main.js)
// Khởi tạo toàn bộ module giao diện và bản đồ theo kiến trúc tách lớp
// ============================================================
import { removeLoadingScreen } from "./utils.js";
import { initMap, initBrandReset } from "./map-core.js";
import { initSearchAndFilter } from "./search-filter.js";
import { initLocationSidebar } from "./location-sidebar.js";
import { initReviewsUI } from "./reviews-ui.js";
import { initPriceReportUI } from "./price-report-ui.js";
import { initAuthBookmarksUI } from "./auth-bookmarks-ui.js";

function bootstrapMapApp() {
  // 1. Gắn sự kiện giao diện người dùng (DOM đã sẵn sàng vì ES Module tự động defer)
  initLocationSidebar();
  initReviewsUI();
  initPriceReportUI();
  initAuthBookmarksUI();
  initSearchAndFilter();
  initBrandReset();

  // 2. Fallback an toàn ẩn màn hình chờ sau 3.5 giây nếu mạng chậm
  setTimeout(() => removeLoadingScreen(), 3500);

  // 3. Khởi chạy MapLibre (đảm bảo chạy ổn định cả khi sự kiện load đã hoặc chưa bắn)
  if (document.readyState === "complete") {
    initMap();
  } else {
    window.addEventListener("load", initMap, { once: true });
  }
}

bootstrapMapApp();
