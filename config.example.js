// ==========================================
// MẪU CẤU HÌNH HỆ THỐNG (KHÔNG CHỨA KEY THẬT)
// Sao chép thành config.js khi chạy local (file config.js đã nằm trong .gitignore).
// Khi deploy, GitHub Actions tự tạo config.js từ Repository Secrets.
// ==========================================

window.SUPABASE_URL = window.SUPABASE_URL || "YOUR_SUPABASE_URL";
window.SUPABASE_ANON_KEY = window.SUPABASE_ANON_KEY || "YOUR_SUPABASE_ANON_KEY";

window.__INITIAL_AUTH_HASH__ = window.location.hash || "";
window.__INITIAL_AUTH_SEARCH__ = window.location.search || "";

if (!window.supabaseClient && window.supabase) {
  window.supabaseClient = window.supabase.createClient(
    window.SUPABASE_URL,
    window.SUPABASE_ANON_KEY,
  );
}

// Khóa API Gemini & thông tin ngân hàng VietQR được lưu trên Supabase Secrets (Backend)
window.USE_SUPABASE_EDGE_GEMINI = true;

// Danh sách gói hiển thị ở Cổng Tiểu thương (thông tin STK ngân hàng lấy từ Backend api-proxy)
window.VIETQR_CONFIG = window.VIETQR_CONFIG || {
  packages: [
    {
      days: 7,
      amount: 50000,
      label_vi: "Gói Trải nghiệm 7 ngày",
      label_en: "7-Day Starter Boost",
      badge: "Dùng thử",
    },
    {
      days: 30,
      amount: 150000,
      label_vi: "Gói Tiêu chuẩn 30 ngày",
      label_en: "30-Day Standard Featured",
      badge: "Phổ biến nhất",
      popular: true,
    },
    {
      days: 90,
      amount: 390000,
      label_vi: "Gói Quý 90 ngày (Tiết kiệm 13%)",
      label_en: "90-Day Seasonal Featured (-13%)",
      badge: "Tiết kiệm",
    },
  ],
};
