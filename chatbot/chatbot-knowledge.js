// ==========================================================
// KHO KIẾN THỨC: AN GIANG – THOẠI SƠN
// ----------------------------------------------------------
// - Dùng cho chế độ ngoại tuyến (khi không gọi được AI).
// - Cũng được đưa vào "bộ nhớ" của AI để AI trả lời đúng hơn.
//
// Cách thêm kiến thức mới: copy 1 khối { ... } bên dưới rồi sửa.
//   id        : tên gọi nội bộ, không trùng nhau
//   title     : tiêu đề ngắn (dùng cho AI)
//   keywords  : từ khóa VIẾT KHÔNG DẤU, chữ thường
//   answer    : câu trả lời (HTML đơn giản: <strong>, <br/>, •)
//   more      : 2–3 câu hỏi gợi ý tiếp theo
//   locHints  : (tuỳ chọn) từ khóa không dấu để tìm địa điểm liên quan
//               trên bản đồ, vd. ["nui sap", "ho ong thoai"]
//
// Viết ngắn, dễ hiểu, như đang nói chuyện với khách du lịch.
// ==========================================================
window.TS_KB = [
  {
    id: "an-giang",
    title: "Tỉnh An Giang",
    keywords: [
      "tinh an giang",
      "an giang la",
      "an giang o dau",
      "gioi thieu an giang",
      "ve an giang",
      "tong quan an giang",
      "tinh nao",
      "sap nhap",
      "kien giang",
      "rach gia",
      "tinh ly",
    ],
    answer:
      "<strong>An Giang</strong> là tỉnh ở miền Tây Nam Bộ, nổi tiếng với núi Thất Sơn, miếu Bà Chúa Xứ, mùa nước nổi và lúa gạo.<br/>" +
      "📌 Từ năm 2025, An Giang nhập với <strong>Kiên Giang</strong> thành một tỉnh mới, lấy tên là <strong>An Giang</strong>, trung tâm hành chính đặt ở <strong>Rạch Giá</strong>.<br/>" +
      "Tỉnh mới rộng khoảng <strong>9.900 km²</strong>, có cả đảo <strong>Phú Quốc</strong>.",
    more: [
      "Thoại Sơn nằm ở đâu?",
      "An Giang có đặc sản gì?",
      "An Giang có lễ hội nào nổi tiếng?",
    ],
  },
  {
    id: "thoai-son",
    title: "Thoại Sơn là đâu",
    keywords: [
      "thoai son o dau",
      "thoai son la gi",
      "thoai son nam o dau",
      "gioi thieu thoai son",
      "ve thoai son",
      "xa thoai son",
      "tong quan thoai son",
      "thoai son co gi",
      "thoai son la dau",
      "khu vuc thoai son",
    ],
    answer:
      "<strong>Thoại Sơn</strong> là vùng đất phía Tây tỉnh An Giang, cách <strong>Long Xuyên khoảng 26 km</strong>.<br/>" +
      "Nơi đây nổi tiếng vì:<br/>" +
      "• <strong>Núi Sập</strong> và Hồ Ông Thoại (cảnh đẹp)<br/>" +
      "• <strong>Óc Eo – Ba Thê</strong> (di tích cổ hơn 1.500 năm)<br/>" +
      "• Đền thờ <strong>Thoại Ngọc Hầu</strong> và kênh Thoại Hà<br/>" +
      "Sau khi sắp xếp lại xã năm 2025, khu Núi Sập nay thuộc <strong>xã Thoại Sơn</strong>.",
    more: [
      "Núi Sập có gì chơi?",
      "Óc Eo – Ba Thê là gì?",
      "Từ Long Xuyên đi Thoại Sơn thế nào?",
    ],
    locHints: ["nui sap", "ho ong thoai"],
  },
  {
    id: "nui-sap",
    title: "Núi Sập và Hồ Ông Thoại",
    keywords: [
      "nui sap",
      "ho ong thoai",
      "ho thoai son",
      "khu du lich nui sap",
      "cau vong",
      "khai thac da",
      "da xanh",
    ],
    answer:
      "<strong>Núi Sập</strong> là ngọn núi nhỏ giữa đồng bằng. Ngày xưa người ta khai thác đá ở đây. Các hố đá sau đó đọng nước, tạo thành <strong>Hồ Ông Thoại</strong> xanh biếc như bây giờ.<br/>" +
      "Bạn có thể:<br/>" +
      "• Ngắm cảnh, chụp ảnh ở hồ và cầu vồng<br/>" +
      "• Đạp vịt, đi xuồng trên hồ<br/>" +
      "• Thăm đền thờ Thoại Ngọc Hầu dưới chân núi",
    more: [
      "Thoại Ngọc Hầu là ai?",
      "Đi Núi Sập vào lúc nào đẹp?",
      "Quán ăn gần Núi Sập",
    ],
    locHints: ["nui sap", "ho ong thoai", "cau vong"],
  },
  {
    id: "thoai-ngoc-hau",
    title: "Thoại Ngọc Hầu",
    keywords: [
      "thoai ngoc hau",
      "nguyen van thoai",
      "danh than",
      "den tho thoai",
      "lang thoai ngoc hau",
      "bia thoai son",
      "ong thoai",
    ],
    answer:
      "<strong>Thoại Ngọc Hầu</strong> (tên thật <strong>Nguyễn Văn Thoại</strong>, 1761–1829) là vị quan nhà Nguyễn có công lớn trong việc <strong>khai hoang miền Tây</strong>.<br/>" +
      "Ông chỉ huy đào <strong>kênh Thoại Hà</strong> (1818) và <strong>kênh Vĩnh Tế</strong>.<br/>" +
      "Dưới chân Núi Sập có <strong>đền thờ ông</strong> và tấm <strong>Bia Thoại Sơn</strong> (dựng năm 1822) – một bia đá cổ quý của Nam Bộ.",
    more: [
      "Kênh Thoại Hà là gì?",
      "Lễ hội Kỳ Yên diễn ra khi nào?",
      "Núi Sập có gì chơi?",
    ],
    locHints: ["den tho", "thoai ngoc hau", "bia"],
  },
  {
    id: "kenh",
    title: "Kênh Thoại Hà và Vĩnh Tế",
    keywords: [
      "kenh thoai ha",
      "thoai ha",
      "kenh vinh te",
      "vinh te",
      "dao kenh",
      "lich su thoai son",
      "lich su",
      "nguon goc",
    ],
    answer:
      "<strong>Kênh Thoại Hà</strong> được đào năm <strong>1818</strong>, nối vùng Rạch Giá với khu Núi Sập – Óc Eo. Kênh giúp <strong>đi lại bằng thuyền</strong>, đưa nước và mở thêm đất canh tác.<br/>" +
      "Sau đó là <strong>kênh Vĩnh Tế</strong> (Châu Đốc – Hà Tiên) dài hơn 90 km, vừa giúp giao thông vừa giữ biên giới.<br/>" +
      "Nhờ những con kênh này, miền Tây có thêm nhiều làng mạc và ruộng lúa.",
    more: [
      "Thoại Ngọc Hầu là ai?",
      "Óc Eo – Ba Thê là gì?",
      "Núi Sập có gì chơi?",
    ],
  },
  {
    id: "oc-eo",
    title: "Di tích Óc Eo – Ba Thê",
    keywords: [
      "oc eo",
      "ba the",
      "nui ba the",
      "phu nam",
      "van hoa oc eo",
      "di tich oc eo",
      "khao co",
      "cang thi co",
    ],
    answer:
      "<strong>Óc Eo – Ba Thê</strong> là khu di tích <strong>quốc gia đặc biệt</strong> ở Thoại Sơn. Đây là dấu tích của <strong>Vương quốc Phù Nam</strong>, tồn tại từ khoảng thế kỷ 1 đến thế kỷ 7.<br/>" +
      "Người xưa ở đây từng buôn bán với Ấn Độ, Trung Quốc và cả La Mã.<br/>" +
      "Bạn có thể:<br/>" +
      "• Xem các hố khai quật ở cánh đồng Óc Eo<br/>" +
      "• Leo <strong>núi Ba Thê</strong> (cao khoảng 221 m) ngắm đồng ruộng<br/>" +
      "Khu di tích đang được chuẩn bị hồ sơ đề nghị UNESCO ghi danh.",
    more: [
      "Núi Sập có gì chơi?",
      "Khi nào đi Thoại Sơn đẹp nhất?",
      "Từ Long Xuyên đi Thoại Sơn thế nào?",
    ],
    locHints: ["oc eo", "ba the"],
  },
  {
    id: "le-hoi",
    title: "Lễ hội",
    keywords: [
      "le hoi",
      "ky yen",
      "thang ba am",
      "am lich",
      "via ba",
      "dua bo",
      "su kien",
      "van hoa",
    ],
    answer:
      "Các lễ hội nổi bật:<br/>" +
      "• <strong>Lễ Kỳ Yên Thoại Ngọc Hầu</strong> (Núi Sập): ngày <strong>10–12 tháng 3 âm lịch</strong>, dâng hương nhớ ơn vị danh thần.<br/>" +
      "• <strong>Vía Bà Chúa Xứ</strong> (Núi Sam, Châu Đốc): khoảng <strong>23–27 tháng 4 âm lịch</strong>, rất đông khách.<br/>" +
      "• <strong>Hội đua bò Bảy Núi</strong> (Tri Tôn, Tịnh Biên): thường vào <strong>cuối tháng 8 âm lịch</strong>.<br/>" +
      "Ngày lễ rất đông, bạn nên đặt phòng sớm.",
    more: [
      "Lễ hội Kỳ Yên có gì?",
      "Tìm khách sạn lưu trú",
      "Khi nào đi Thoại Sơn đẹp nhất?",
    ],
    locHints: ["den tho", "thoai ngoc hau"],
  },
  {
    id: "dac-san",
    title: "Đặc sản và món ăn",
    keywords: [
      "dac san",
      "mon ngon",
      "an gi",
      "mon an",
      "bun sa",
      "banh canh tep",
      "kho ca loc",
      "mam chau doc",
      "bun ca",
      "bun mam",
      "thot not",
      "com dep",
      "dac san an giang",
    ],
    answer:
      "<strong>Thoại Sơn</strong> có các món đáng thử:<br/>" +
      "• <strong>Bún sả Óc Eo</strong><br/>" +
      "• <strong>Bánh canh tép</strong><br/>" +
      "• <strong>Khô cá lóc</strong> (mua về làm quà)<br/>" +
      "Nếu đi xa hơn trong <strong>An Giang</strong>: bún cá, bún mắm, <strong>mắm Châu Đốc</strong>, và đồ ngọt từ <strong>thốt nốt</strong> (vùng Bảy Núi).<br/>" +
      "Muốn biết quán và giá cụ thể, hãy hỏi mình “Quán ăn ngon và bảng giá”.",
    more: [
      "Quán ăn ngon và bảng giá",
      "Có 100k ăn gì?",
      "Lễ hội Kỳ Yên diễn ra khi nào?",
    ],
  },
  {
    id: "di-chuyen",
    title: "Đường đi đến Thoại Sơn",
    keywords: [
      "di chuyen",
      "duong di",
      "di tu",
      "di nhu the nao",
      "bao xa",
      "cach long xuyen",
      "xe bus",
      "xe khach",
      "tu long xuyen",
      "tu can tho",
      "tu sai gon",
      "tu tphcm",
      "tu ho chi minh",
      "bao lau",
    ],
    answer:
      "Cách đi tham khảo:<br/>" +
      "• Từ <strong>Long Xuyên</strong>: khoảng <strong>26 km</strong>, đi xe máy hoặc ô tô chừng <strong>40–50 phút</strong>.<br/>" +
      "• Từ <strong>TP.HCM</strong> hoặc <strong>Cần Thơ</strong>: nên đi tới Long Xuyên trước (xe khách có nhiều chuyến), rồi đi tiếp bằng xe máy/taxi/xe công nghệ.<br/>" +
      "• Trong khu Thoại Sơn: đi xe máy là tiện nhất.<br/>" +
      "Mẹo: dùng nút <strong>Chỉ đường</strong> trên bản đồ để dẫn đường từ vị trí của bạn. Thời gian thực tế còn tùy giờ và đường.",
    more: [
      "Địa điểm nào gần tôi nhất?",
      "Khi nào đi Thoại Sơn đẹp nhất?",
      "Tìm khách sạn lưu trú",
    ],
  },
  {
    id: "thoi-diem",
    title: "Thời điểm đi đẹp",
    keywords: [
      "khi nao di",
      "thoi diem",
      "mua nao",
      "thang may",
      "thoi tiet",
      "mua nuoc noi",
      "mua lua chin",
      "nen di luc nao",
      "gio dep",
      "mua mua",
      "mua kho",
      "luc nao dep",
      "khi nao dep",
      "thang nao dep",
    ],
    answer:
      "Gợi ý chọn thời điểm:<br/>" +
      "• <strong>Mùa nước nổi</strong> (khoảng tháng <strong>9–11</strong>): đồng ruộng ngập nước, phong cảnh rất miền Tây.<br/>" +
      "• <strong>Mùa lúa chín</strong> (khoảng tháng <strong>3–4</strong>): cánh đồng vàng, đẹp để chụp ảnh.<br/>" +
      "• <strong>Mùa khô</strong> (khoảng tháng <strong>12–4</strong>): ít mưa, dễ đi lại.<br/>" +
      "Trong ngày, nên đi <strong>sáng sớm hoặc chiều mát</strong> cho đỡ nắng. Nhớ mang nón và nước uống.",
    more: [
      "Lễ hội Kỳ Yên diễn ra khi nào?",
      "Điểm tham quan nổi bật",
      "Từ Long Xuyên đi Thoại Sơn thế nào?",
    ],
  },
  {
    id: "chau-doc",
    title: "Châu Đốc và Bà Chúa Xứ",
    keywords: [
      "chau doc",
      "ba chua xu",
      "nui sam",
      "mieu ba",
      "lang noi",
      "lang cham",
      "cu lao gieng",
    ],
    answer:
      "<strong>Châu Đốc</strong> là điểm du lịch tâm linh nổi tiếng của An Giang.<br/>" +
      "• <strong>Miếu Bà Chúa Xứ Núi Sam</strong>: nơi người dân khắp nơi đến cầu bình an.<br/>" +
      "• <strong>Lăng Thoại Ngọc Hầu</strong> cũng nằm dưới chân Núi Sam.<br/>" +
      "• <strong>Làng nổi, làng Chăm</strong> bên sông Hậu: xem nhà bè, nuôi cá và nghề dệt thổ cẩm.<br/>" +
      "Châu Đốc cách Thoại Sơn khá xa, bạn nên dành thêm nửa ngày để đi.",
    more: [
      "Lễ hội Kỳ Yên diễn ra khi nào?",
      "An Giang có đặc sản gì?",
      "Thất Sơn có gì đẹp?",
    ],
  },
  {
    id: "bay-nui",
    title: "Bảy Núi (Thất Sơn)",
    keywords: [
      "bay nui",
      "that son",
      "nui cam",
      "tri ton",
      "tinh bien",
      "tra su",
      "rung tram",
      "doi tuc dup",
      "ho thuy lieu",
      "ho ta pa",
    ],
    answer:
      "<strong>Bảy Núi (Thất Sơn)</strong> ở vùng Tri Tôn – Tịnh Biên có nhiều cảnh đẹp:<br/>" +
      "• <strong>Núi Cấm</strong>: núi cao nhất vùng, có chùa và tượng Phật, mát mẻ.<br/>" +
      "• <strong>Rừng tràm Trà Sư</strong>: đi xuồng giữa rừng xanh, đẹp nhất vào mùa nước nổi.<br/>" +
      "• <strong>Đồi Tức Dụp, hồ Ta Pạ</strong>: cảnh đẹp và nhiều nét văn hóa Khmer.<br/>" +
      "Khu này nằm xa Thoại Sơn, hợp cho chuyến đi 2 ngày trở lên.",
    more: [
      "An Giang có đặc sản gì?",
      "Khi nào đi Thoại Sơn đẹp nhất?",
      "Lễ hội Kỳ Yên diễn ra khi nào?",
    ],
  },
  {
    id: "phu-quoc",
    title: "Phú Quốc, Hà Tiên, Rạch Giá",
    keywords: [
      "phu quoc",
      "ha tien",
      "dao ngoc",
      "bien an giang",
      "du lich bien",
      "dao",
    ],
    answer:
      "Từ khi nhập tỉnh, An Giang có thêm vùng <strong>biển – đảo</strong> của Kiên Giang cũ:<br/>" +
      "• <strong>Phú Quốc</strong>: đảo ngọc nổi tiếng, nay là một đặc khu của tỉnh An Giang.<br/>" +
      "• <strong>Hà Tiên</strong>: biển, núi và hang động đẹp.<br/>" +
      "• <strong>Rạch Giá</strong>: trung tâm hành chính của tỉnh mới.<br/>" +
      "Trợ lý này tập trung nhất vào <strong>Thoại Sơn</strong>, nên các nơi xa mình chỉ giới thiệu sơ lược.",
    more: [
      "An Giang là tỉnh nào sau sáp nhập?",
      "Thoại Sơn nằm ở đâu?",
      "Điểm tham quan nổi bật",
    ],
  },
  {
    id: "meo",
    title: "Mẹo du lịch và giá cả",
    keywords: [
      "meo",
      "kinh nghiem",
      "luu y",
      "chat chem",
      "bi chat",
      "gia cao",
      "bao cao",
      "minh bach",
      "mang theo",
      "chuan bi",
      "an toan",
    ],
    answer:
      "Vài mẹo nhỏ khi đi Thoại Sơn:<br/>" +
      "• Xem <strong>giá niêm yết</strong> trên bản đồ trước khi chọn quán.<br/>" +
      "• Hỏi giá trước khi ăn, đi xuồng hoặc đạp vịt.<br/>" +
      "• Mang <strong>nón, kem chống nắng, nước uống</strong> và ít tiền mặt.<br/>" +
      "• Ăn mặc lịch sự khi vào đền, chùa.<br/>" +
      "• Thấy giá cao bất thường, bạn có thể <strong>gửi báo cáo giá</strong> trong trang địa điểm để giúp mọi người.",
    more: [
      "Quán ăn ngon và bảng giá",
      "Tìm khách sạn lưu trú",
      "Điểm tham quan nổi bật",
    ],
  },
];

// Chuyển kho kiến thức thành văn bản thuần để đưa cho AI.
window.TS_KB_TEXT = function () {
  const strip = (html) =>
    String(html)
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/<[^>]+>/g, "")
      .replace(/\s+/g, " ")
      .trim();
  return (window.TS_KB || [])
    .map((k) => `- ${k.title}: ${strip(k.answer)}`)
    .join("\n");
};
