# NUISAP MAP - PROJECT CONTEXT

## 1. Kiến trúc hệ thống (Architecture)

- **Kiểu ứng dụng:** Client-Side Rendering (CSR) + Backend-as-a-Service (Supabase).
- **Mô hình xác thực:** JWT Token do Supabase Auth quản lý, lưu trữ tại Local Storage. Trạng thái Auth được kiểm tra ở cấp độ Global (`checkGlobalAuth`).
- **Mô hình Dữ liệu Bản đồ:** Dữ liệu tải từ bảng `locations`, chuyển đổi thành `GeoJSON FeatureCollection` để feed vào Mapbox Source. Tính năng Cluster hiện đang tắt để hỗ trợ custom icon và hover effect.
- **Offline Strategy:** Service Worker (`sw.js`) cache toàn bộ HTML/CSS/JS/Icons. Data API (Supabase) được cache thủ công bằng `localStorage` tại file `script.js`.

## 2. Cấu trúc Database (Supabase PostgreSQL)

### Bảng `profiles` (Mở rộng từ auth.users)

- `id` (UUID - PK)
- `full_name` (Text)
- `avatar_url` (Text)
- `role` (Text): `admin` (Toàn quyền), `manager` (Chủ quản), `user` (Khách).

### Bảng `categories`

- `id` (Int - PK): 1 (Du lịch), 2 (Quán ăn), 3 (Khách sạn).
- `name` (Text).

### Bảng `locations`

- `id` (Int - PK)
- `owner_id` (UUID - FK -> profiles)
- `category_id` (Int - FK -> categories)
- `name`, `description`, `image_url` (Text)
- `image_urls` (Text[]) – mảng URL ảnh
- `lat`, `lng` (Float)
- `status` (Text): `active` (Đã duyệt), `pending` (Chờ duyệt).
- `phone`, `website` (Text, nullable) – thông tin liên hệ *(thêm migration 02)*
- `is_sponsored` (Boolean, default false) – trạng thái tài trợ *(thêm migration 02)*
- `sponsored_until` (Timestamptz, nullable) – ngày hết hạn tài trợ *(thêm migration 02)*
- `sponsored_priority` (Int, default 0) – mức ưu tiên hiển thị (0–100) *(thêm migration 02)*

### Bảng `reviews`

- `id` (Int - PK)
- `location_id` (Int - FK -> locations)
- `user_id` (UUID - FK -> profiles)
- `guest_name`, `comment`, `image_url` (Text)
- `rating` (Int)

### Bảng `user_bookmarks`

- `id` (Int - PK)
- `user_id` (UUID - FK -> profiles)
- `location_id` (Int - FK -> locations)

## 3. Storage Buckets

- `location-images` (Public): Chứa ảnh địa điểm.
- `review-images` (Public): Chứa ảnh do khách upload khi review.
- `avatars` (Public): Chứa ảnh đại diện của user.

## 4. Tình trạng hiện tại (Current Status)

- [x] Bản đồ tương tác, định vị, chỉ đường, đổi style vệ tinh.
- [x] Lọc, tìm kiếm, lưu bookmark, đánh giá kèm hình ảnh.
- [x] Đăng ký / Đăng nhập, Trang cá nhân.
- [x] Dashboard quản trị (Thống kê Chart.js, Duyệt điểm, Phân quyền).
- [x] PWA (Cài đặt app, Offline Mode).
- [x] **RLS đã thiết kế** – Migration SQL tại `supabase/migrations/01_enable_strict_rls.sql` (cần chạy trên Supabase SQL Editor).
- [x] **Hệ thống Toast UI v2** – `toast.js` + `toast.css` đã nâng cấp toàn diện (stacking, progress bar, warning type, nút đóng, ESC/Enter, `PromptModal` thay `window.prompt()`). `auth.html` đã loại bỏ CDN ngoài, dùng local toast. `sw.js` cập nhật cache v4.
- [x] **Chatbot v2.0** – `chatbot/chatbot.js` + `chatbot/chatbot.css` nâng cấp:
  - **Tương tác bản đồ 2 chiều**: tên địa điểm trong câu trả lời AI được render thành `.ts-loc-link` (nút inline); bấm → `close()` chat → `flyTo()` → `openLocationSidebar()`.
  - **Phân loại lỗi API**: `ERR_QUOTA` (429), `ERR_SERVER` (5xx), `ERR_TIMEOUT` (>20s), `ERR_OFFLINE` (navigator.onLine=false) – hiển thị banner `.ts-err-notice` thân thiện thay vì treo giao diện.
  - **UX**: Nút xóa lịch sử (Clear 🗑️) trong header; `clearHistory()` xóa history/memory và toast xác nhận; `updateStatus()` hiển thị icon + text theo từng loại lỗi.
  - **Offline fallback**: Phát hiện offline ngay từ `callAI()`, ném exception có `kind=ERR_OFFLINE`; `ask()` bắt lỗi, dùng `answerLocally()` và gắn banner thông báo.
  - **Service Worker**: Bump lên `nuisap-map-v5`. CSS/JS chatbot đã có trong cache list.
- **[!] Vấn đề tồn đọng (còn lại):**
  - RLS chưa được apply lên Supabase thật (cần chạy migration thủ công).
  - `dashboardAnalytics.js`: query `locations` và `reviews` không có filter → sau khi bật RLS chỉ trả về dữ liệu manager được phép thấy (cần dùng service-role hoặc Edge Function cho stats admin tổng quát).
  - [x] **QA Audit hoàn thành** – 2 Critical, 6 High đã fix. Xem chi tiết `qa_audit_report.md`.


## 4b. Ma trận phân quyền RLS (tóm tắt)

| Bảng / Bucket          | anon            | user (authenticated) | manager          | admin       |
|------------------------|-----------------|----------------------|------------------|-------------|
| `profiles` SELECT      | ❌              | Chỉ bản thân         | Tất cả           | Tất cả      |
| `profiles` UPDATE role | ❌              | ❌ (trigger chặn)    | ❌               | ✅          |
| `locations` SELECT     | Chỉ `active`   | active + pending mình | Tất cả           | Tất cả      |
| `locations` INSERT     | ❌              | pending, owner=self  | pending, owner=self | active/pending |
| `locations` UPDATE status→active | ❌ | ❌               | Chỉ của người khác | ✅        |
| `reviews` SELECT       | ✅              | ✅                   | ✅               | ✅          |
| `reviews` INSERT       | user_id=null   | user_id=self         | ✅               | ✅          |
| `reviews` DELETE       | ❌              | Chỉ của mình         | Tất cả           | Tất cả      |
| `user_bookmarks`       | ❌              | Chỉ của mình         | Chỉ của mình     | Tất cả      |
| `price_items`          | READ only       | READ only            | Địa điểm của mình | Tất cả    |
| `community_price_reports` | READ       | INSERT (user=self)   | READ+INSERT      | Tất cả      |
| Storage `location-images` | READ        | ❌                   | Upload+Delete mình | Tất cả   |
| Storage `review-images`   | READ        | Upload               | Upload           | Tất cả      |
| Storage `avatars`         | READ        | Upload/Delete mình   | Upload/Delete mình | Tất cả  |

## 5. Kế hoạch tiếp theo (Next Plans)

1. **Phase 0 (Perfect Foundation):**
   - [x] Thiết kế RLS – `supabase/migrations/01_enable_strict_rls.sql`
   - [x] **DONE**: Nâng cấp Toast UI v2 (`toast.js` + `toast.css`) – stacking, progress bar, 4 type, `PromptModal`.
   - [x] **DONE**: Thay `window.prompt()` trong `dashboardLocations.js` bằng `PromptModal`.
   - [x] **DONE**: Chuẩn hóa `auth.html` – xóa CDN ngoài, dùng local `toast.js`. Service Worker cập nhật v4.
   - [ ] **TODO**: Chạy migration RLS trên Supabase SQL Editor và kiểm tra với `02_rls_test_queries.sql`.
2. **Phase 0.5 (Frontend Fix sau RLS):**
   - [ ] `dashboardAnalytics.js`: `renderOverviewStats()` query `locations` count → admin thấy tất cả OK; nhưng nếu manager login thì count chỉ ra địa điểm của mình (hành vi đúng theo RLS). Nếu muốn admin thấy tổng thống kê toàn bộ, cần dùng Supabase Edge Function với service-role key.
   - [ ] `dashboardLocations.js`: Query upload ảnh lên `location-images` – manager đã được phép (OK).
   - [ ] `dashboardUsers.js`: Query `profiles.update({ role })` – **SẼ BỊ CHẶN với user thường** nhưng admin thì OK. Frontend hiện chỉ cho admin gọi (OK).
   - [ ] `script.js` review insert với `user_id: null` – Policy đã cho phép anon INSERT với user_id IS NULL (OK).

3. **Phase 1 (B2B Commercialization):**
   - [x] **DONE**: Thêm cột `is_sponsored`, `sponsored_until`, `sponsored_priority`, `phone`, `website` vào `locations` – migration `supabase/migrations/02_b2b_sponsored.sql`.
   - [x] **DONE**: Trigger `trg_prevent_sponsored_self_update` – manager không thể tự bật `is_sponsored` / `sponsored_until` / `sponsored_priority`.
   - [x] **DONE**: View `active_sponsored_locations` (GRANT SELECT cho anon + authenticated).
   - [x] **DONE**: MapLibre GL JS – Sponsored markers (amber glow layer, gold stroke, ⭐ badge, sort by `sponsored_priority`). Sidebar hiển thị badge "Địa điểm được tài trợ" + link phone/website.
   - [x] **DONE**: Search sort – sponsored ưu tiên đẩy lên đầu kết quả tìm kiếm.
   - [x] **DONE**: Admin Dashboard – Section "Cài đặt Tài trợ" trong modal (ẩn với manager, hiện với admin); Table row hiển thị badge ⭐ Sponsored.
   - [x] **DONE**: Contact fields (phone/website) trong form chỉnh sửa địa điểm (manager + admin).
   - [ ] **TODO**: Chạy migration `02_b2b_sponsored.sql` trên Supabase SQL Editor.

4. **Phase 2 (Chatbot v2.0):**
   - [x] **DONE**: Tương tác bản đồ 2 chiều – inline `.ts-loc-link` trong bubble AI.
   - [x] **DONE**: Phân loại lỗi API (quota/server/timeout/offline) + banner thông báo thân thiện.
   - [x] **DONE**: Nút Clear chat 🗑️ + `clearHistory()`.
   - [x] **DONE**: `updateStatus()` cập nhật theo từng loại lỗi.
   - [x] **DONE**: SW cache v5.

5. **Phase 3 (Admin Dashboard v2):**
   - [x] **DONE**: `dashboardAnalytics.js` – Bộ lọc thời gian (7 ngày / 30 ngày / Tất cả); 2 stat card mới (Chờ duyệt, Sponsored, Bookmark); Biểu đồ Top địa điểm (review + bookmark, horizontal bar); Biểu đồ Thường vs Sponsored (doughnut + %).
   - [x] **DONE**: `dashboardUsers.js` – Bộ lọc trạng thái địa điểm (pending/active/sponsored); Tìm kiếm theo tên (debounce 350ms); Nút "Từ chối kèm lý do" dùng `PromptModal`; Nút "Hủy duyệt" (active→pending); Nút "Thăng Manager / Hạ User" thay thế `<select>`; Modal gán địa điểm cho manager (multi-select, assign owner_id).
   - [x] **DONE**: `dashboard.html` – 6 stat cards (thêm Chờ duyệt, Sponsored, Bookmark); 4 canvas chart; Filter bar cho cả section Duyệt và section Tài khoản; Table Duyệt thêm cột Trạng thái + Description preview.
   - [x] **DONE**: `dashboard.css` – CSS cho `.range-btn`, `.approve-filter-btn`, `.user-role-filter-btn`, `.btn-promote/.btn-demote/.btn-assign`, `.action-cell`.

6. **Phase 4 (QA Audit & Security Hardening) – 2026-11-24:**
   - [x] **QA Audit Report** – Rà soát toàn diện 5 nhóm: Security, MapLibre/Performance, PWA/Offline, Logic/Edge Cases, UI/UX Mobile. Phát hiện 2 Critical, 6 High, 8 Medium, 5 Low.
   - [x] **C-1 FIX** – `dashboardUsers.js`: Escape `managerName` và `l.name` trong modal gán địa điểm bằng `this._esc()`. Root Cause: giá trị từ DB/attribute được inject thẳng vào innerHTML.
   - [x] **C-2 + H-4 FIX** – `script.js`: Thêm giới hạn `MAX_REVIEW_IMAGE_SIZE = 5MB` và `MAX_REVIEW_IMAGE_COUNT = 5` cho upload ảnh đánh giá; kiểm tra định dạng file (jpg/png/webp/gif); Toast thông báo khi có ảnh upload thất bại một phần.
   - [x] **C-2 FIX (dashboard)** – `dashboardLocations.js`: Thêm kiểm tra file size (max 8MB/file), kiểm tra extension hợp lệ trước khi upload ảnh địa điểm; Toast thông báo rõ ràng thay vì im lặng bỏ qua.
   - [x] **H-1 FIX** – `script.js`: `sanitizeUrl()` nay lọc `javascript:`, `data:`, `vbscript:` protocol để chặn href-based XSS. Root Cause: fallback chỉ dùng `String(url)` không validate protocol.
   - [x] **H-2 FIX** – `script.js`: `fetchAndRenderData()` lọc row có `lat`/`lng` là NaN hoặc không phải số trước khi tạo GeoJSON Feature. Root Cause: Supabase có thể trả null/empty string cho tọa độ.
   - [x] **H-3 FIX** – `sw.js`: Bump cache lên `nuisap-map-v6`; thêm 6 file JS dashboard (`dashboard.js`, `dashboardLocations.js`, `dashboardAnalytics.js`, `dashboardUsers.js`, `dashboardMap.js`, `dashboardReviews.js`) và `profile.js` vào `ASSETS_TO_CACHE`. Root Cause: Tất cả dashboard JS bị bỏ sót khỏi cache offline.
   - [x] **H-6 FIX** – `script.js`: `drawMultiStopRoute()` validate tọa độ input trước khi build OSRM URL; Toast cảnh báo khi tọa độ không hợp lệ. Root Cause: Tọa độ từ chatbot/AI có thể là undefined/null.
   - [x] **M-3 FIX** – `script.js`: Đổi `setTimeout(() => addMapLayers(), 800)` thành `map.once("styledata", () => addMapLayers())` cho cả 2 nút đổi style (street/satellite). Root Cause: Timeout cứng có thể sai trên mạng chậm.

7. **Phase 5 (Lộ trình & Chi phí nâng cấp) — 2026-11-25:**

   **Phạm vi:** Chỉ nâng cấp module Lộ trình — không thay đổi RLS, Admin Dashboard, Auth, Phase2Engine hay bất kỳ module khác.

   **Tính năng mới (window.ItineraryModule — `js/itinerary.js`):**
   - [x] **Group A — Vertical Timeline đồng bộ 2 chiều MapLibre:**
     - Render danh sách điểm dừng dạng Vertical Timeline với step number, slot label, category pill, cost range, ngày cập nhật giá
     - Hiển thị leg connector giữa 2 điểm (khoảng cách km + thời gian ước tính bằng Haversine; vận tốc 40km/h driving / 5km/h walking)
     - Bấm vào card → modal đóng → `map.flyTo()` → `openLocationSidebar()` mở sidebar
     - Nút **"Xem tuyến bản đồ"** (vẽ polyline qua các điểm đã tick, dọn layer/source cũ trước)
     - Nút **"Chỉ đường toàn tuyến"** → deeplink Google Maps `travelmode=driving&waypoints=`
   - [x] **Group B — Sticky Budget Bar:**
     - Bar cố định dưới cùng modal (sticky bottom) hiển thị: số điểm đang chọn, tổng chi phí khoảng giá, 3 tier buttons
     - Tier `budget` / `standard` (default) / `comfort` → nhân hệ số `0.75 / 1.0 / 1.4` lên min/max
     - Phân biệt per-person vs shared bằng heuristic regex trên field `unit` của `price_items`
     - Checkbox tick/bỏ tick trên từng card → tổng cập nhật tức thì, không reload
   - [x] **Group C — Lộ trình mẫu, Tùy biến, Tối ưu, PWA, Chia sẻ:**
     - 4 Template chips: ⚡ Tham quan nhanh / 🌤️ Nửa ngày / ☀️ Trọn vẹn 1 ngày / 👨‍👩‍👧 Gia đình cuối tuần → tự điền form + trigger tính
     - Nút **"Đổi điểm"** mỗi card → dropdown gọn liệt kê điểm cùng category gần nhất → hoán đổi, tính lại leg distance
     - Nút **"Tối ưu thứ tự"** → Nearest Neighbor (Haversine) sắp xếp lại thứ tự tránh đi vòng; Toast nếu < 2 điểm
     - Auto lưu draft vào `localStorage` mỗi khi render (`nuisap_itinerary_draft`, TTL 24h)
     - Restore draft / URL params khi mở modal (`?plan=IDs&people=N&tier=X`)
     - Nút **"Copy lịch trình"** → clipboard text format đẹp (giờ, tên, chi phí/người)
     - Nút **"Chia sẻ link"** → encode URL query + Toast
   - [x] **Group D — Public API & Chatbot Integration:**
     - `window.ItineraryModule.applyPlan({placeIds, people, tier})` → mở modal, điền form, tính ngay
     - `chatbot.js`: detect JSON block `{"itinerary":{placeIds:[...]}}` trong AI response → xóa JSON khỏi hiển thị → render nút **"Áp dụng vào Lộ trình (N điểm)"** dưới bubble
     - Click nút Apply → `this.close()` chatbot + `ItineraryModule.applyPlan()`

   **Files tạo mới:**
   - `js/itinerary.js` (~996 dòng) — `window.ItineraryModule` với init(), applyPlan(), computeAndRender(), _renderTimeline(), _renderBreakdownSummary(), _updateStickyBar(), _openSwapDropdown(), _swapLocation(), _drawRouteOnMap(), _openGoogleMapsDirections(), reoptimize(), _shareUrl(), _copyShareText(), _saveToLocalStorage(), _loadFromLocalStorage()
   - `css/itinerary.css` — styles cho Vertical Timeline, Leg Connector, Swap Dropdown, Sticky Bar, Template Chips, Action buttons, mobile overrides

   **Files sửa đổi:**
   - `index.html`: Thêm `<link css/itinerary.css>`, Template chip HTML, `#iti-timeline-container`, `#iti-sticky-bar` vào modal body; `<script js/itinerary.js defer>` sau chatbot.js
   - `script.js`: Expose `window.drawMultiStopRoute`, `window.getItineraryMarkers()`, `window.setItineraryMarkers()`, `window.addItineraryMarker()`, `window.clearItineraryMarkers()`; giữ nguyên `computeUnifiedPlanAndRender()` như fallback khi ItineraryModule không khởi tạo
   - `chatbot/chatbot.js`: `parseAI()` detect JSON block `itinerary`; `formatAI()` trả về `itineraryData`; `ask()` render nút Apply; event delegate `.ts-apply-plan-btn` trong msgs click handler
   - `chatbot/chatbot.css`: CSS `.ts-apply-plan-row`, `.ts-apply-plan-btn`
   - `sw.js`: Bump v6 → **v7**; thêm `/css/itinerary.css` và `/js/itinerary.js` vào `ASSETS_TO_CACHE`

   **Constraints đã tuân thủ:**
   - Vanilla JS/CSS thuần — không thêm thư viện mới
   - Vietnamese UI text
   - Chống XSS: mọi nội dung DB/URL params qua `esc()` hoặc `parseInt()`
   - Không xung đột swipe gesture MapLibre (không dùng touch listener trên map container)
   - Script loading order: itinerary.js load sau script.js và phase2_verifier.js

8. **Phase 6 (UI/UX & Mobile-First Usability Upgrade) — 2026-11-26:**
   - [x] `theme.css`: Chuẩn hóa Design System (CSS Variables cho bảng màu tương phản WCAG AA, spacing scale 4px grid, typography `clamp()`, thang `z-index` thống nhất `--z-map < --z-map-controls < --z-header < --z-sheet-drawer < --z-fab-chatbot < --z-modal < --z-toast`, responsive 3 breakpoints `1024px / 768px / 480px`, modal bottom-sheet trên mobile).
   - [x] `index.html` & `style.css`: Nạp `theme.css` + `motion.js`; nâng `#map` và `.sidebar` lên `100dvh` + `env(safe-area-inset-bottom)`; sửa triệt để lỗi cuộn ngang 380px trên desktop (`visibility: hidden` khi đóng sidebar); Bottom Sheet gọn gàng (`78dvh`, tỷ lệ ảnh `16:9`, drag-handle trên đỉnh); đồng bộ toàn bộ touch target `>= 44x44px`; tự động dịch cụm nút Zoom khi mở Sidebar trên desktop.
   - [x] `chatbot/chatbot.css`: Tối ưu vị trí FAB tránh đè cụm Zoom MapLibre trên mọi kích thước màn hình, tự dịch trái khi mở Sidebar trên desktop và tự ẩn khi mở Sheet/Modal trên mobile; khung chat mobile full-screen `100dvh`, nút header `44x44px`, chip gợi ý `scroll-snap-type: x proximity`.
   - [x] `toast.css`: Chuyển Toast mobile lên `top-center` (dưới navbar, tự nâng lên `top: 8px` khi có modal mở để không che nút đóng modal), chống tràn chiều ngang màn hình nhỏ.
   - [x] `dashboard.html` & `dashboard.css`: Off-canvas sidebar drawer + nút hamburger `44x44px` cho cả mobile & tablet (`<= 1024px`), KPI Cards CSS Grid tự thích ứng (`repeat(auto-fit, minmax(220px, 1fr))`), `min-width: 0` chống vỡ khung và hiệu ứng gợi ý cuộn ngang mượt cho `.table-container`.
   - [x] `auth.html`, `profile.html`, `about.html` & `css/itinerary.css`: Đồng bộ `.site-navbar`/header và nút quay lại `>= 44x44px`, form `:focus-visible` + validation trực quan, `font-size: 16px` chống auto-zoom trên iOS, tối ưu Sticky Budget Bar của Lộ trình.
   - [x] `sw.js`: Nâng cache version lên `nuisap-map-v8`.
