# 💬 Trợ lý Thoại Sơn – Bong bóng chat

Trợ lý chat nổi ở góc phải bản đồ, trả lời các câu hỏi về **tỉnh An Giang** và đặc biệt là **Thoại Sơn** (Núi Sập, Hồ Ông Thoại, Óc Eo – Ba Thê, Thoại Ngọc Hầu). Câu trả lời được viết **ngắn gọn, dễ hiểu**, như một hướng dẫn viên nói chuyện với khách du lịch.

> Module này thay thế cửa sổ "Trợ lý Tra cứu" (popup giữa màn hình) trước đây. Nút **Trợ lý Tra cứu** trên thanh trên cùng vẫn dùng được và sẽ mở bong bóng chat.

---

## ✨ Tính năng

| Tính năng | Mô tả |
| --- | --- |
| **Bong bóng chat nổi** | Nút tròn ở góc phải, có lời chào nhỏ lần đầu vào trang. Bấm để mở khung chat, bấm ✕ hoặc phím `Esc` để thu nhỏ. |
| **Gợi ý mẫu** | Lúc mở chat có 6 thẻ câu hỏi mẫu (Đi chơi ở đâu, Óc Eo – Ba Thê, Ăn gì ngon, Có 200k thì sao, Đi lúc nào đẹp, Đường đi). Bấm là hỏi luôn. |
| **Gợi ý theo ngữ cảnh** | Sau mỗi câu trả lời, hàng chip phía trên ô nhập tự đổi thành 3 câu hỏi tiếp theo phù hợp. |
| **Thẻ địa điểm** | Khi nhắc tới một nơi trên bản đồ, hiện thẻ có khoảng cách, đánh giá, giá niêm yết và nút **Xem bản đồ** / **Chỉ đường**. |
| **Trả lời dễ hiểu** | Câu ngắn, từ đơn giản, tối đa vài gạch đầu dòng. AI được yêu cầu không bịa giá, giờ mở cửa, số điện thoại. |
| **Luôn trả lời được** | Nếu AI lỗi/quá tải/không có khóa, trợ lý chuyển sang **chế độ ngoại tuyến**: dùng kho kiến thức có sẵn + dữ liệu địa điểm/giá của bản đồ. |
| **Tự đổi model** | Khi một model Gemma/Gemini quá tải (429/503), tự thử model kế tiếp. Mỗi lần gọi có giới hạn 20 giây. |
| **Thân thiện với mọi thiết bị** | Máy tính: khung 392 px ở góc phải. Điện thoại: toàn màn hình, né thanh điều hướng dưới và nút zoom bản đồ. Hỗ trợ bàn phím, trình đọc màn hình, và `prefers-reduced-motion`. |
| **An toàn** | Mọi nội dung (người dùng, AI) đều được escape HTML trước khi hiển thị, chống chèn mã độc (XSS). |

Chủ đề trợ lý trả lời được: tổng quan An Giang (kể cả việc nhập với Kiên Giang năm 2025), Thoại Sơn ở đâu, Núi Sập & Hồ Ông Thoại, Thoại Ngọc Hầu, kênh Thoại Hà & Vĩnh Tế, di tích Óc Eo – Ba Thê, lễ hội, đặc sản, đường đi, thời điểm đẹp, Châu Đốc – Bà Chúa Xứ, Bảy Núi (Thất Sơn), Phú Quốc – Hà Tiên, mẹo du lịch & giá cả, cùng tra cứu địa điểm/giá trên bản đồ (hỏi theo túi tiền như "Có 200k ăn gì?", "Bún sả giá bao nhiêu?", "Quán nào gần tôi?").

---

## 📁 Cấu trúc

```
chatbot/
├── chatbot.js             # Giao diện + logic (gọi AI, chế độ ngoại tuyến, thẻ địa điểm)
├── chatbot.css            # Giao diện bong bóng & khung chat (mọi class bắt đầu bằng "ts-")
├── chatbot-knowledge.js   # Kho kiến thức An Giang – Thoại Sơn (dễ sửa, dễ thêm)
└── README.md              # Tài liệu này
```

`chatbot.js` **tự tạo toàn bộ HTML** (nút nổi + khung chat) nên không cần thêm thẻ nào vào `index.html`.

---

## 🔌 Cài đặt vào trang

Trong `index.html` (đã được thêm sẵn):

```html
<!-- trong <head>, sau style.css -->
<link rel="stylesheet" href="chatbot/chatbot.css" />

<!-- cuối <body>, SAU script.js -->
<script src="chatbot/chatbot-knowledge.js" defer></script>
<script src="chatbot/chatbot.js" defer></script>
```

Yêu cầu: trang đã nạp **Font Awesome 6** (icon) — `index.html` đã có sẵn.

Các thứ trợ lý dùng từ `script.js` (đều có kiểm tra, thiếu cũng không gây lỗi):
`map`, `userLocation`, `window.allLocations`, `window.allPriceItemsCache`, `openLocationSidebar()`, `drawRoute()`, `window.supabaseClient`.

Dữ liệu trợ lý đọc thêm từ Supabase: bảng `price_items` (nếu cache chưa có) và `reviews` (để hiện ⭐ trung bình).

Service Worker (`sw.js`) đã được thêm 3 file của module vào danh sách cache và đổi phiên bản cache sang `nuisap-map-v2`. Mỗi lần sửa file, hãy tăng số `?v=` trong `index.html` (và `CACHE_NAME` trong `sw.js`) để người dùng nhận bản mới.

---

## ⚙️ Cấu hình AI

Trợ lý thử lần lượt theo thứ tự:

1. **Supabase Edge Function `gemini-chat`** — khi `window.USE_SUPABASE_EDGE_GEMINI = true` (trong `config.js`). **Cách này nên dùng khi đưa lên mạng**, vì khóa Gemini nằm ở máy chủ, không lộ ra trình duyệt.
2. **Khóa Gemini của người dùng** — bấm biểu tượng ⚙ ở chân khung chat để dán khóa (lưu trong `localStorage` của trình duyệt đó). Phù hợp để thử nghiệm nhanh.
3. **Chế độ ngoại tuyến** — không cần mạng/khóa, dùng `chatbot-knowledge.js` + dữ liệu bản đồ.

Danh sách model thử khi gọi trực tiếp nằm ở `config.js`:

```js
window.GEMINI_FALLBACK_MODELS = ["gemma-3-27b-it", "gemma-3-12b-it", /* ... */];
```

> Tên model sai/không còn tồn tại sẽ bị bỏ qua và trợ lý tự thử model kế tiếp, nhưng nên kiểm tra tên trong Google AI Studio để khỏi tốn thời gian chờ.

### Hợp đồng của Edge Function `gemini-chat`

Trợ lý gửi:

```json
{
  "systemInstruction": "…hướng dẫn + kiến thức + danh sách địa điểm…",
  "contents": [
    { "role": "user",  "parts": [{ "text": "…" }] },
    { "role": "model", "parts": [{ "text": "…" }] },
    { "role": "user",  "parts": [{ "text": "câu hỏi mới nhất" }] }
  ]
}
```

và mong nhận lại `{ "replyText": "…", "model": "gemma-3-27b-it" }` (`model` là tùy chọn, dùng để hiện "Trả lời bởi …" ở chân khung).

Ví dụ tham khảo (Deno / Supabase Edge Function — bạn cần chỉnh theo dự án):

```ts
// supabase/functions/gemini-chat/index.ts
const MODELS = ["gemma-3-27b-it", "gemma-3-12b-it", "gemini-2.5-flash"];
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const { systemInstruction, contents } = await req.json();
  const key = Deno.env.get("GEMINI_API_KEY");

  for (const model of MODELS) {
    const isGemma = model.startsWith("gemma"); // Gemma không nhận system_instruction
    const last = contents[contents.length - 1].parts[0].text;
    const body = isGemma
      ? { contents: [...contents.slice(0, -1),
          { role: "user", parts: [{ text: `${systemInstruction}\n\n[CÂU HỎI CỦA KHÁCH]: ${last}` }] }] }
      : { system_instruction: { parts: [{ text: systemInstruction }] }, contents };

    const r = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
    );
    if (!r.ok) continue; // quá tải -> thử model kế tiếp
    const data = await r.json();
    const replyText = (data.candidates?.[0]?.content?.parts ?? [])
      .filter((p: any) => !p.thought && p.text).map((p: any) => p.text).join("");
    if (replyText) return new Response(JSON.stringify({ replyText, model }),
      { headers: { ...CORS, "Content-Type": "application/json" } });
  }
  return new Response(JSON.stringify({ error: "all models failed" }),
    { status: 502, headers: { ...CORS, "Content-Type": "application/json" } });
});
```

Triển khai: `supabase secrets set GEMINI_API_KEY=...` rồi `supabase functions deploy gemini-chat`.

---

## 🛠️ Tùy chỉnh

### Thêm / sửa kiến thức (không cần biết lập trình nhiều)

Mở `chatbot-knowledge.js`, copy một khối `{ ... }` và sửa:

```js
{
  id: "ten-moi",                              // không trùng nhau
  title: "Tiêu đề ngắn",                      // AI dùng để hiểu chủ đề
  keywords: ["tu khoa khong dau", "cum tu"],  // VIẾT KHÔNG DẤU, chữ thường
  answer: "<strong>Nội dung</strong> ngắn gọn…<br/>• Ý 1<br/>• Ý 2",
  more: ["Câu hỏi gợi ý 1", "Câu hỏi gợi ý 2"],
  locHints: ["nui sap"],                      // (tuỳ chọn) kèm thẻ địa điểm có tên chứa từ này
}
```

Nội dung này **dùng cho cả hai chế độ**: ngoại tuyến (trả lời trực tiếp) và AI (đưa vào "bộ nhớ" để AI trả lời đúng hơn).

Mẹo viết: câu ngắn, từ đơn giản, mỗi mục dưới ~80 từ, ghi rõ con số/ngày tháng nếu chắc chắn, và chỉ ghi điều bạn đã kiểm chứng.

### Đổi gợi ý

Đầu `chatbot.js`:
- `TEMPLATES` — 6 thẻ mẫu hiện lúc chào (emoji, tiêu đề, mô tả, câu hỏi).
- `DEFAULT_CHIPS` — hàng chip mặc định phía trên ô nhập.

### Đổi vị trí & màu

Đầu `chatbot.css`:

```css
#ts-chat-root {
  --ts-right: 16px;     /* cách mép phải */
  --ts-bottom: 112px;   /* cách mép dưới (desktop) */
  --ts-grad: linear-gradient(135deg, #0891b2, #2563eb); /* màu chủ đạo */
}
```

Trên điện thoại, `--ts-bottom` được nâng lên để né thanh điều hướng dưới và nút zoom bản đồ.

### Điều khiển bằng code

```js
ThoaiSonChatbot.open();                 // mở khung chat
ThoaiSonChatbot.close();                // thu nhỏ
ThoaiSonChatbot.ask("Núi Sập có gì chơi?"); // mở và hỏi luôn
ThoaiSonChatbot.reset();                // cuộc trò chuyện mới
```

---

## 🧠 Cách trợ lý "nghĩ"

```
Người dùng gõ / bấm gợi ý
        │
        ▼
 AI có sẵn sàng? ──không──┐
        │có               │
        ▼                 ▼
 Gửi: hướng dẫn trả lời   Chế độ ngoại tuyến:
 + chatbot-knowledge.js    chào hỏi → hỏi tiếp ("ở đó") → "chỗ khác"
 + 60 địa điểm gần nhất    → túi tiền → gần tôi → hỏi giá món
 + bảng giá                → kho kiến thức → tên địa điểm → nhóm
        │                          │
        ▼                          ▼
 AI trả lời kèm [LOC_ID]    Câu trả lời + thẻ địa điểm + gợi ý
 và [GOI_Y] → vẽ thẻ + chip
```

Quy tắc AI được yêu cầu tuân theo nằm trong hàm `buildSystemPrompt()` (`chatbot.js`): tiếng Việt đơn giản, 2–5 câu, không bịa giá/giờ/số điện thoại, nói "mình chưa chắc" khi không biết, từ chối lịch sự câu hỏi ngoài chủ đề.

---

## ⚠️ Lưu ý

- **Độ chính xác:** Kho kiến thức được soạn từ nguồn công khai và đối chiếu lần cuối vào **10/2026** (ví dụ: An Giang nhập với Kiên Giang từ 2025, trung tâm hành chính ở Rạch Giá; Óc Eo – Ba Thê là di tích quốc gia đặc biệt). Đường đi, giờ, mùa vụ chỉ mang tính tham khảo. Hãy rà soát lại trước khi dùng chính thức (ví dụ khi nộp thi).
- **Giá cả** chỉ lấy từ bảng `price_items` do dự án quản lý; trợ lý không tự đoán giá.
- **Bảo mật:** Đừng đặt `GEMINI_API_KEY` thật vào `config.js` của trang công khai — hãy dùng Edge Function. Khóa `anon` của Supabase là công khai theo thiết kế, nhưng cần bật **Row Level Security** (đang ghi chú là việc tồn đọng trong `PROJECT_CONTEXT.md`).
- Câu trả lời của AI có thể sai; chân khung luôn ghi "Thông tin mang tính tham khảo".

---

## ✅ Kiểm tra nhanh sau khi triển khai

1. Mở trang → sau ~4 giây thấy lời chào cạnh bong bóng; bấm bong bóng mở khung chat.
2. Bấm thẻ "Óc Eo – Ba Thê" → nhận câu trả lời ngắn + 3 gợi ý tiếp theo.
3. Hỏi "Có 200k ăn gì?" → liệt kê món/dịch vụ theo bảng giá bản đồ.
4. Bấm **Xem bản đồ** trên một thẻ → khung chat thu lại, bản đồ bay tới địa điểm và mở thông tin.
5. Tắt mạng/xóa khóa AI → vẫn trả lời được (thanh trạng thái hiện "Đang trả lời bằng dữ liệu có sẵn").
6. Thử trên điện thoại: khung chat full màn hình, bong bóng không đè nút zoom/thanh dưới.
