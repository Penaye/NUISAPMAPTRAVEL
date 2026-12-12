// ==========================================================
// TRỢ LÝ THOẠI SƠN – BONG BÓNG CHAT  v2.0
// ----------------------------------------------------------
// File này tự tạo giao diện (nút nổi + khung chat), không cần
// thêm HTML. Chỉ cần nạp: chatbot/chatbot.css, chatbot/chatbot-knowledge.js, chatbot/chatbot.js
//
// Cách trả lời:
//   1) Gọi AI qua Supabase Edge Function "gemini-chat".
//   2) Nếu Edge Function lỗi/ngoại tuyến -> trả lời bằng kho kiến
//      thức (chatbot-knowledge.js) và dữ liệu địa điểm/giá.
//
// v2.0 – Nâng cấp:
//   • Tương tác bản đồ 2 chiều: tên địa điểm trong câu trả lời AI
//     được biến thành link, bấm là flyTo + mở sidebar.
//   • UX: Quick-chips ngữ cảnh, nút Clear chat, typing indicator đẹp hơn.
//   • Resilience: phân biệt lỗi quota/timeout/offline, hiện thông báo
//     thân thiện thay vì treo giao diện; fallback offline cải tiến.
//   • Markdown: in đậm, danh sách, tiêu đề – an toàn XSS.
// ==========================================================
(function () {
  "use strict";
  if (window.ThoaiSonChatbot) return;

  const DEFAULT_CENTER = [105.267768, 10.262644]; // Núi Sập [kinh độ, vĩ độ]
  const MAX_INPUT = 300;
  const AI_TIMEOUT_MS = 18000;
  const ASK_COOLDOWN_MS = 1800;

  // ---------- Phân loại lỗi API ----------
  const ERR_QUOTA   = "quota";   // 429 – hết quota
  const ERR_SERVER  = "server";  // 500/503 – server lỗi
  const ERR_TIMEOUT = "timeout"; // request quá lâu
  const ERR_OFFLINE = "offline"; // mất mạng hoàn toàn

  const API_ERR_MSGS = {
    [ERR_QUOTA]:   "Trợ lý đang quá tải lượt hỏi, bạn thử lại sau ít phút nhé.",
    [ERR_SERVER]:  "Kết nối AI tạm gián đoạn. Mình trả lời trước bằng dữ liệu bản đồ có sẵn.",
    [ERR_TIMEOUT]: "Phản hồi AI hơi chậm, mình hiển thị dữ liệu nội bộ trước nhé.",
    [ERR_OFFLINE]: "Thiết bị đang ngoại tuyến. Mình trả lời từ dữ liệu đã lưu trên máy.",
  };

  // ---------- Gợi ý cố định ----------
  const TEMPLATES = [
    {
      icon: "fa-mountain-sun",
      title: "Đi chơi ở đâu?",
      hint: "Điểm tham quan nổi bật",
      q: "Thoại Sơn có địa điểm tham quan nào nổi bật?",
    },
    {
      icon: "fa-landmark",
      title: "Óc Eo – Ba Thê",
      hint: "Di tích hơn 1.500 năm",
      q: "Óc Eo – Ba Thê là gì?",
    },
    {
      icon: "fa-utensils",
      title: "Ăn gì ngon?",
      hint: "Đặc sản và món nên thử",
      q: "Thoại Sơn có đặc sản và món ăn gì?",
    },
    {
      icon: "fa-wallet",
      title: "Có 200k đi đâu?",
      hint: "Gợi ý theo túi tiền",
      q: "Có 200k thì ăn chơi gì ở Thoại Sơn?",
    },
    {
      icon: "fa-calendar-check",
      title: "Đi lúc nào đẹp?",
      hint: "Mùa, lễ hội, giờ đẹp",
      q: "Khi nào đi Thoại Sơn đẹp nhất?",
    },
    {
      icon: "fa-route",
      title: "Đường đi",
      hint: "Từ Long Xuyên đến Thoại Sơn",
      q: "Từ Long Xuyên đi Thoại Sơn thế nào?",
    },
  ];

  const DEFAULT_CHIPS = [
    {
      label: "Điểm tham quan",
      q: "Thoại Sơn có địa điểm tham quan nào nổi bật?",
    },
    { label: "Ăn uống & bảng giá", q: "Quán ăn ngon và bảng giá" },
    { label: "Khách sạn lưu trú", q: "Tìm khách sạn lưu trú" },
    { label: "Gần vị trí của tôi", q: "Địa điểm nào gần tôi nhất?" },
    { label: "Lịch sử Núi Sập", q: "Lịch sử Núi Sập và Thoại Ngọc Hầu" },
    { label: "Đặc sản làm quà", q: "Thoại Sơn có đặc sản và món ăn gì?" },
  ];

  // ---------- Hàm tiện ích ----------
  const esc = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  const noTone = (s) =>
    String(s || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/gi, "d")
      .toLowerCase()
      .trim();

  const norm = (s) =>
    noTone(s)
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();

  const hasPhrase = (q, kw) => ` ${q} `.includes(` ${kw} `);

  const money = (v) => {
    if (window.Phase2Engine?.formatCurrency)
      return window.Phase2Engine.formatCurrency(v);
    return Number(v).toLocaleString("vi-VN");
  };

  const km = (lat1, lon1, lat2, lon2) => {
    const R = 6371;
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(dLon / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  };

  const prettyModel = (n) => {
    n = String(n || "");
    if (n === "guardrail") return "Trợ lý Thoại Sơn";
    const m = n.match(/^gemma-(\d+)-(\d+)b/i);
    if (m) return `Gemma ${m[1]} ${m[2]}B`;
    if (/^gemini/i.test(n))
      return n
        .replace(/^gemini-?/i, "Gemini ")
        .replace(/flash-lite/i, "Flash-Lite")
        .replace(/-preview.*$/i, "")
        .replace(/-/g, " ")
        .replace(/\b[a-z]/g, (c) => c.toUpperCase())
        .trim();
    return n || "AI";
  };

  const G = {
    map() {
      try {
        return typeof map !== "undefined" ? map : null;
      } catch (e) {
        return null;
      }
    },
    user() {
      try {
        return typeof userLocation !== "undefined" ? userLocation : null;
      } catch (e) {
        return null;
      }
    },
    locs: () => window.allLocations || [],
    supa: () => window.supabaseClient || null,
  };

  // richText(raw, locMap?)
  // locMap: { normName -> loc } – nếu có, biến tên địa điểm thành link tương tác bản đồ
  function richText(raw, locMap) {
    const lines = esc(String(raw || "").replace(/\r/g, "")).split("\n");
    const inline = (s) => {
      // In đậm: **text**
      s = s.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
      // In nghiêng: *text*
      s = s.replace(/(^|[\s(])\*(?!\s)(.+?)\*(?=[\s).,!?:;]|$)/g, "$1<em>$2</em>");
      // Inline location links – thay tên địa điểm bằng nút tương tác
      if (locMap) {
        for (const [normName, loc] of Object.entries(locMap)) {
          // Tìm tên gốc trong <strong> tags và ngoài
          const rawName = esc(loc.properties.name);
          const pattern = new RegExp(
            `(<strong>)(${rawName})(</strong>)|\\b(${rawName})\\b`,
            "gi"
          );
          s = s.replace(pattern, (_, pre, inner, post, plain) => {
            const display = inner || plain;
            return `${pre || ""}<button type="button" class="ts-loc-link" data-loc-id="${loc.id}" title="Xem ${display} trên bản đồ">${display}<i class='fa-solid fa-map-pin' aria-hidden='true'></i></button>${post || ""}`;
          });
        }
      }
      return s;
    };
    let html = "";
    let para = [];
    let list = null;
    const flushP = () => {
      if (para.length) {
        html += "<p>" + para.map(inline).join("<br/>") + "</p>";
        para = [];
      }
    };
    const flushL = () => {
      if (list) {
        html +=
          `<${list.t}>` +
          list.items.map((i) => `<li>${inline(i)}</li>`).join("") +
          `</${list.t}>`;
        list = null;
      }
    };
    for (const ln of lines) {
      let t = ln.trim();
      if (!t) {
        flushP();
        flushL();
        continue;
      }
      let m;
      if (/^#{1,6}\s+/.test(t)) {
        flushL();
        para.push(
          "**" + t.replace(/^#{1,6}\s+/, "").replace(/\*\*/g, "") + "**",
        );
      } else if ((m = t.match(/^[-*•]\s+(.*)$/))) {
        flushP();
        if (!list || list.t !== "ul") {
          flushL();
          list = { t: "ul", items: [] };
        }
        list.items.push(m[1]);
      } else if ((m = t.match(/^\d+[.)]\s+(.*)$/))) {
        flushP();
        if (!list || list.t !== "ol") {
          flushL();
          list = { t: "ol", items: [] };
        }
        list.items.push(m[1]);
      } else {
        flushL();
        para.push(t);
      }
    }
    flushP();
    flushL();
    return html;
  }

  function parseAI(raw) {
    let text = String(raw || "");
    const ids = [];
    text = text.replace(/\[LOC_ID:\s*([\d,\s]+)\]/gi, (_, list) => {
      list.split(/[,\s]+/).forEach((x) => x && ids.push(Number(x)));
      return "";
    });
    let specIds = [];
    text = text.replace(/\[SPEC:\s*([^\]]*)\]/gi, (_, s) => {
      s.split(/[,\s]+/)
        .map((x) => x.trim())
        .filter((x) => x.length >= 6)
        .forEach((id) => specIds.push(id));
      return "";
    });
    let follow = [];
    text = text.replace(/\[GOI_Y:\s*([^\]]*)\]/gi, (_, s) => {
      follow = s
        .split("|")
        .map((x) => x.trim())
        .filter((x) => x.length > 2 && x.length <= 60)
        .slice(0, 3);
      return "";
    });
    text = text.replace(/\[(?:GOI_Y|LOC_ID|SPEC):[^\]]*$/i, "");

    // ── Detect Itinerary JSON block ──────────────────────────────
    // Nhận dạng code block JSON chứa {"itinerary": {placeIds:[...]}} từ AI
    let itineraryData = null;
    text = text.replace(
      /```(?:json)?\s*(\{[\s\S]*?"itinerary"[\s\S]*?\})\s*```/gi,
      (_, jsonStr) => {
        try {
          const parsed = JSON.parse(jsonStr);
          if (parsed.itinerary && Array.isArray(parsed.itinerary.placeIds)) {
            itineraryData = parsed.itinerary;
          }
        } catch (_e) {
          // JSON không hợp lệ — bỏ qua
        }
        return ""; // Xóa JSON block khỏi nội dung hiển thị
      }
    );

    return {
      text: text.trim(),
      ids: [...new Set(ids)].slice(0, 3),
      specIds: [...new Set(specIds)].slice(0, 3),
      follow,
      itineraryData,
    };
  }

  // ==========================================================
  // BỘ NÃO CHÍNH
  // ==========================================================
  const Bot = {
    isOpen: false,
    busy: false,
    welcomed: false,
    history: [],
    memory: { lastLocation: null, lastCategory: null, shown: [] },
    prices: [],
    ratings: {},
    specialties: [],
    sessionCache: new Map(),
    lastAskAt: 0,
    dataPromise: null,
    modelLabel: null,
    el: {},

    loadData() {
      if (this.dataPromise) return this.dataPromise;
      this.dataPromise = (async () => {
        // 1. Đọc dữ liệu sẵn có trong RAM & OfflineCache ngay lập tức (không chặn gọi AI)
        this.prices = window.allPriceItemsCache || [];
        if (window.OfflineCache?.get) {
          try {
            const cached = await window.OfflineCache.get("specialties_public");
            if (cached?.data && Array.isArray(cached.data) && cached.data.length) {
              this.specialties = cached.data;
            }
          } catch (_) {}
        }

        // 2. Các truy vấn mạng phụ trợ chạy hoàn toàn ở nền (không bắt người dùng chờ)
        const supa = G.supa();
        if (supa && navigator.onLine !== false) {
          supa
            .from("specialties")
            .select("id, name, category, price_range, description, seller_name, address, lat, lng, is_featured, featured_until, view_count")
            .eq("is_active", true)
            .order("is_featured", { ascending: false })
            .order("view_count", { ascending: false })
            .then(({ data }) => {
              if (Array.isArray(data) && data.length) {
                this.specialties = data;
                window.OfflineCache?.set?.("specialties_public", data).catch(() => {});
              }
            })
            .catch(() => {});

          if (!(window.allPriceItemsCache || []).length) {
            supa
              .from("price_items")
              .select("*")
              .then(({ data }) => {
                window.allPriceItemsCache = data || [];
                this.prices = window.allPriceItemsCache;
              })
              .catch(() => {});
          }

          supa
            .from("reviews")
            .select("location_id, rating")
            .then(({ data }) => {
              const acc = {};
              (data || []).forEach((r) => {
                if (!r.rating) return;
                const a = (acc[r.location_id] ||= { sum: 0, count: 0 });
                a.sum += Number(r.rating);
                a.count++;
              });
              Object.keys(acc).forEach((id) => {
                this.ratings[id] = {
                  avg: acc[id].sum / acc[id].count,
                  count: acc[id].count,
                };
              });
            })
            .catch(() => {});
        }
        this.updateStatus();
      })();
      return this.dataPromise;
    },

    build() {
      const starSvg = `<svg class="ts-star-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2L14.4 9.6L22 12L14.4 14.4L12 22L9.6 14.4L2 12L9.6 9.6L12 2Z"/></svg>`;
      const fabSvg = `<svg class="ts-fab-svg" width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M20 11.5C20 15.64 16.42 19 12 19C10.76 19 9.58 18.74 8.53 18.27L4.5 19.5L5.64 15.96C4.61 14.72 4 13.18 4 11.5C4 7.36 7.58 4 12 4C16.42 4 20 7.36 20 11.5Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
        <path d="M12 7.2L13.15 10.35L16.3 11.5L13.15 12.65L12 15.8L10.85 12.65L7.7 11.5L10.85 10.35L12 7.2Z" fill="#F6E29C"/>
      </svg>`;
      const root = document.createElement("div");
      root.id = "ts-chat-root";
      root.innerHTML = `
        <button type="button" class="ts-fab is-new" id="ts-fab"
          aria-label="Mở Trợ lý AI Thoại Sơn" aria-expanded="false" aria-controls="ts-panel">
          ${fabSvg}
          <span class="ts-fab-dot" aria-hidden="true"></span>
        </button>

        <div class="ts-teaser" id="ts-teaser" role="status">
          <button type="button" class="ts-teaser-x" id="ts-teaser-x" aria-label="Ẩn lời chào">
            <i class="fa-solid fa-xmark" aria-hidden="true"></i>
          </button>
          <span class="ts-teaser-head">${starSvg} Trợ lý AI Thoại Sơn</span>
          <small>Đi đâu, ăn gì, tra cứu giá dịch vụ…</small>
        </div>

        <section class="ts-panel" id="ts-panel" role="dialog" aria-modal="false"
          aria-labelledby="ts-title" aria-hidden="true">
          <header class="ts-head">
            <div class="ts-avatar" aria-hidden="true">
              ${starSvg}
            </div>
            <div class="ts-head-text">
              <div class="ts-title-row">
                <h2 class="ts-title" id="ts-title">Trợ lý AI Thoại Sơn</h2>
                <span class="ts-ai-badge">AI</span>
              </div>
              <div class="ts-status" id="ts-status"><i></i><span>Xã Thoại Sơn, An Giang</span></div>
            </div>
            <button type="button" class="ts-head-btn" id="ts-reset" title="Cuộc trò chuyện mới" aria-label="Cuộc trò chuyện mới">
              <i class="fa-solid fa-rotate-right" aria-hidden="true"></i>
            </button>
            <button type="button" class="ts-head-btn ts-head-btn--clear" id="ts-clear" title="Xóa lịch sử chat" aria-label="Xóa lịch sử chat">
              <i class="fa-solid fa-trash-can" aria-hidden="true"></i>
            </button>
            <button type="button" class="ts-head-btn" id="ts-close" title="Thu nhỏ" aria-label="Thu nhỏ trợ lý">
              <i class="fa-solid fa-xmark" aria-hidden="true"></i>
            </button>
          </header>

          <div class="ts-msgs" id="ts-msgs" role="log" aria-live="polite" aria-relevant="additions"></div>

          <div class="ts-suggest" id="ts-suggest">
            <span class="ts-suggest-label" aria-hidden="true">${starSvg}</span>
            <div class="ts-chips" id="ts-chips" aria-label="Gợi ý câu hỏi"></div>
          </div>

          <form class="ts-form" id="ts-form" autocomplete="off">
            <label class="ts-sr" for="ts-input">Câu hỏi của bạn</label>
            <input class="ts-input" id="ts-input" type="text" maxlength="${MAX_INPUT}"
              placeholder="Nhập câu hỏi về điểm đến, món ăn, giá vé…" enterkeyhint="send" />
            <button class="ts-send" id="ts-send" type="submit" aria-label="Gửi câu hỏi" disabled>
              <i class="fa-solid fa-paper-plane" aria-hidden="true"></i>
            </button>
          </form>
          <div class="ts-foot">
            <span id="ts-foot-text">Đối chiếu dữ liệu bản đồ &amp; giá dịch vụ Thoại Sơn</span>
          </div>
        </section>`;
      document.body.appendChild(root);

      const $ = (id) => root.querySelector("#" + id);
      this.el = {
        root,
        fab: $("ts-fab"),
        teaser: $("ts-teaser"),
        panel: $("ts-panel"),
        msgs: $("ts-msgs"),
        chips: $("ts-chips"),
        suggest: $("ts-suggest"),
        form: $("ts-form"),
        input: $("ts-input"),
        send: $("ts-send"),
        status: $("ts-status"),
        foot: $("ts-foot-text"),
      };

      this.el.fab.addEventListener("click", () => this.open());
      $("ts-close").addEventListener("click", () => this.close());
      $("ts-reset").addEventListener("click", () => this.reset());
      $("ts-clear").addEventListener("click", () => this.clearHistory());
      $("ts-teaser-x").addEventListener("click", (e) => {
        e.stopPropagation();
        this.hideTeaser();
      });
      this.el.teaser.addEventListener("click", () => this.open());

      // ── Delegate: bấm link địa điểm trong bubble bot ──
      this.el.msgs.addEventListener("click", (e) => {
        const btn = e.target.closest(".ts-loc-link");
        if (!btn) return;
        const locId = Number(btn.dataset.locId);
        const loc = G.locs().find((l) => Number(l.id) === locId);
        if (!loc) return;
        const m = G.map();
        this.close();
        if (m) {
          m.flyTo({ center: loc.geometry.coordinates, zoom: 16, speed: 1.2 });
          if (typeof window.openLocationSidebar === "function")
            window.openLocationSidebar(loc);
        }
      });

      // ── Delegate: nút "Áp dụng vào Lộ trình" ──
      this.el.msgs.addEventListener("click", (e) => {
        const applyBtn = e.target.closest(".ts-apply-plan-btn");
        if (!applyBtn) return;
        const ids = applyBtn.dataset.ids.split(",").map(Number).filter(Boolean);
        const people = parseInt(applyBtn.dataset.people, 10) || 2;
        const tier = applyBtn.dataset.tier || "standard";
        this.close();
        if (typeof window.ItineraryModule?.applyPlan === "function") {
          window.ItineraryModule.applyPlan({ placeIds: ids, people, tier });
        } else {
          // Fallback: mở modal nếu ItineraryModule chưa sẵn sàng
          document.getElementById("btn-open-itinerary")?.click();
          if (window.Toast)
            window.Toast.show(
              "Lộ trình đã được cập nhật — điều chỉnh thêm bên dưới nhé!",
              "info"
            );
        }
      });

      this.el.input.addEventListener("input", () => this.syncSend());
      this.el.form.addEventListener("submit", (e) => {
        e.preventDefault();
        const text = this.el.input.value.trim();
        if (!text || this.busy) return;
        this.el.input.value = "";
        this.syncSend();
        this.ask(text);
      });
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && this.isOpen) this.close();
      });

      this.scheduleTeaser();
    },

    syncSend() {
      this.el.send.disabled = this.busy || !this.el.input.value.trim();
    },

    open() {
      if (this.isOpen) {
        this.el.input.focus();
        return;
      }
      this.isOpen = true;
      this.hideTeaser();
      this.el.panel.classList.add("is-open");
      this.el.panel.setAttribute("aria-hidden", "false");
      this.el.fab.classList.add("is-hidden");
      this.el.fab.classList.remove("is-new");
      this.el.fab.setAttribute("aria-expanded", "true");
      try {
        sessionStorage.setItem("ts_chat_seen", "1");
      } catch (e) {}

      if (!this.welcomed) this.renderWelcome();
      this.loadData();
      if (window.matchMedia?.("(pointer:fine)").matches) {
        setTimeout(() => this.el.input.focus(), 250);
      }
    },

    close() {
      if (!this.isOpen) return;
      this.isOpen = false;
      const hadFocus = this.el.panel.contains(document.activeElement);
      this.el.panel.classList.remove("is-open");
      this.el.panel.setAttribute("aria-hidden", "true");
      this.el.fab.classList.remove("is-hidden");
      this.el.fab.setAttribute("aria-expanded", "false");
      if (hadFocus) this.el.fab.focus({ preventScroll: true });
    },

    scheduleTeaser() {
      let seen = false;
      try {
        seen = sessionStorage.getItem("ts_chat_seen") === "1";
      } catch (e) {}
      if (seen) {
        this.el.fab.classList.remove("is-new");
        return;
      }
      // Chỉ hiện thẻ chào sau tương tác đầu tiên để không làm sai lệch chỉ số LCP lúc tải trang
      let triggered = false;
      const events = ["pointerdown", "touchstart", "keydown", "wheel"];
      const triggerShow = () => {
        if (triggered) return;
        triggered = true;
        events.forEach((ev) => window.removeEventListener(ev, triggerShow));
        setTimeout(() => {
          if (!this.isOpen) this.el.teaser.classList.add("show");
        }, 600);
        setTimeout(() => this.hideTeaser(), 10600);
      };
      events.forEach((ev) =>
        window.addEventListener(ev, triggerShow, { once: true, passive: true }),
      );
    },
    hideTeaser() {
      this.el.teaser.classList.remove("show");
    },

    reset() {
      this.history = [];
      this.memory = { lastLocation: null, lastCategory: null, shown: [] };
      this.modelLabel = null;
      this.renderWelcome();
      this.updateStatus();
    },

    clearHistory() {
      this.history = [];
      this.memory = { lastLocation: null, lastCategory: null, shown: [] };
      this.modelLabel = null;
      this.el.msgs.innerHTML = "";
      this.addBot(
        "<p>Đã xóa lịch sử trò chuyện. Bạn có thể đặt câu hỏi mới bất cứ lúc nào.</p>",
      );
      this.setChips(null);
      this.updateStatus();
      window.Toast?.show("Đã xóa lịch sử chat", "info");
    },

    aiAvailable() {
      return Boolean(window.USE_SUPABASE_EDGE_GEMINI && G.supa());
    },

    updateStatus(mode) {
      const n = G.locs().length;
      const span = this.el.status.querySelector("span");
      const isOffline = mode === ERR_OFFLINE || mode === "offline";
      const isQuota  = mode === ERR_QUOTA;
      const isTimeout = mode === ERR_TIMEOUT;
      const hasErr = isOffline || isQuota || isTimeout || mode === ERR_SERVER;
      this.el.status.classList.toggle("is-offline", hasErr);
      if (isOffline)
        span.textContent = "Ngoại tuyến • dùng dữ liệu đã lưu";
      else if (isQuota)
        span.textContent = "AI đang bận • dùng dữ liệu nội bộ";
      else if (isTimeout)
        span.textContent = "Mạng chậm • dùng dữ liệu nội bộ";
      else if (mode === ERR_SERVER)
        span.textContent = "Tạm gián đoạn • dùng dữ liệu nội bộ";
      else
        span.textContent = n
          ? `Xã Thoại Sơn • ${n} địa điểm`
          : "Xã Thoại Sơn, An Giang";
      let foot = "Đối chiếu dữ liệu bản đồ & giá dịch vụ Thoại Sơn";
      if (this.modelLabel) foot = `${this.modelLabel} • ` + foot;
      this.el.foot.textContent = foot;
    },

    scrollTo(row) {
      const box = this.el.msgs;
      if (!row) {
        box.scrollTop = box.scrollHeight;
        return;
      }
      const max = box.scrollHeight - box.clientHeight;
      box.scrollTop = Math.max(0, Math.min(max, row.offsetTop - 10));
    },

    addUser(text) {
      const row = document.createElement("div");
      row.className = "ts-row user";
      row.innerHTML = `<div class="ts-col"><div class="ts-bubble">${esc(text)}</div></div>`;
      this.el.msgs.appendChild(row);
      this.scrollTo();
    },

    addBot(html, cards = []) {
      const row = document.createElement("div");
      row.className = "ts-row bot";
      row.innerHTML = `<div class="ts-mini-avatar" aria-hidden="true"><svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2L14.4 9.6L22 12L14.4 14.4L12 22L9.6 14.4L2 12L9.6 9.6L12 2Z"/></svg></div>
        <div class="ts-col"><div class="ts-bubble">${html}</div></div>`;
      const col = row.querySelector(".ts-col");
      cards.forEach((c) => col.appendChild(this.renderCard(c)));
      this.el.msgs.appendChild(row);
      this.scrollTo(row);
      return row;
    },

    showTyping() {
      this.hideTyping();
      const row = document.createElement("div");
      row.className = "ts-row bot";
      row.id = "ts-typing";
      row.innerHTML = `<div class="ts-mini-avatar" aria-hidden="true"><svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2L14.4 9.6L22 12L14.4 14.4L12 22L9.6 14.4L2 12L9.6 9.6L12 2Z"/></svg></div>
        <div class="ts-col"><div class="ts-bubble"><span class="ts-dots" role="img" aria-label="Trợ lý đang soạn câu trả lời"><span></span><span></span><span></span></span></div></div>`;
      this.el.msgs.appendChild(row);
      this.scrollTo();
    },
    hideTyping() {
      this.el.msgs.querySelector("#ts-typing")?.remove();
    },

    renderWelcome() {
      this.el.msgs.innerHTML = "";
      this.welcomed = true;
      this.addBot(
        `<p>Xin chào, mình là <strong>Trợ lý AI Thoại Sơn</strong>.</p>
         <p>Bạn có thể hỏi nhanh về điểm tham quan, quán ăn, bảng giá niêm yết, đặc sản làm quà hoặc nhờ gợi ý lịch trình quanh <strong>Núi Sập – Thoại Sơn</strong>.</p>`,
      );
      const wrap = document.createElement("div");
      wrap.className = "ts-tpl-wrap";
      wrap.innerHTML = `<div class="ts-tpl-label">Chủ đề hỏi nhanh</div>
        <div class="ts-tpl-grid"></div>`;
      const grid = wrap.querySelector(".ts-tpl-grid");
      TEMPLATES.forEach((t) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "ts-tpl";
        b.innerHTML = `<span class="ts-tpl-emoji" aria-hidden="true"><i class="fa-solid ${t.icon}"></i></span>
          <span class="ts-tpl-text"><span class="ts-tpl-title">${esc(t.title)}</span>
          <span class="ts-tpl-hint">${esc(t.hint)}</span></span>`;
        b.addEventListener("click", () => this.ask(t.q));
        grid.appendChild(b);
      });
      this.el.msgs.appendChild(wrap);
      this.setChips(null);
    },

    setChips(list) {
      this.el.chips.innerHTML = "";
      const items = list?.length
        ? list.map((q) => ({ label: q, q }))
        : DEFAULT_CHIPS;
      items.forEach((it) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "ts-chip";
        b.textContent = it.label;
        b.disabled = this.busy;
        b.addEventListener("click", () => this.ask(it.q));
        this.el.chips.appendChild(b);
      });
      this.el.chips.scrollLeft = 0;
    },

    setBusy(v) {
      this.busy = v;
      this.el.msgs.setAttribute("aria-busy", String(v));
      this.el.chips
        .querySelectorAll(".ts-chip")
        .forEach((c) => (c.disabled = v));
      this.syncSend();
    },

    buildCard(loc) {
      const user = G.user();
      const ref = user || DEFAULT_CENTER;
      const [lng, lat] = loc.geometry.coordinates;
      const dist = km(ref[1], ref[0], lat, lng);
      const items = this.prices.filter(
        (p) => Number(p.location_id) === Number(loc.id),
      );
      const priceHtml = items.length
        ? items
            .slice(0, 2)
            .map(
              (i) =>
                `${esc(i.item_name)}: ${money(i.price_min)}đ/${esc(i.unit)}`,
            )
            .join(" • ")
        : "";
      return {
        loc,
        name: loc.properties.name,
        category: loc.properties.category,
        dist,
        fromUser: Boolean(user),
        priceHtml,
        rating: this.ratings[loc.id] || null,
      };
    },

    renderCard(c) {
      if (c && c.nodeType === 1) return c;
      const card = document.createElement("div");
      card.className = "ts-card";
      const distText =
        c.dist < 1
          ? `${Math.round(c.dist * 1000)} m`
          : `${c.dist.toFixed(1)} km`;
      const meta = [
        `<span>Cách ${c.fromUser ? "bạn" : "Núi Sập"} ${distText}</span>`,
      ];
      if (c.rating)
        meta.push(
          `<span>★ ${c.rating.avg.toFixed(1)} (${c.rating.count})</span>`,
        );
      card.innerHTML = `
        <div class="ts-card-top">
          <span class="ts-card-name">${esc(c.name)}</span>
          <span class="ts-pill">${esc(c.category)}</span>
        </div>
        <div class="ts-card-meta">${meta.join(" · ")}</div>
        ${c.priceHtml ? `<div class="ts-card-price">${c.priceHtml}</div>` : ""}
        <div class="ts-card-actions">
          <button type="button" class="ts-btn" data-act="view"><i class="fa-solid fa-location-arrow" aria-hidden="true"></i> Xem bản đồ</button>
          <button type="button" class="ts-btn green" data-act="route"><i class="fa-solid fa-route" aria-hidden="true"></i> Chỉ đường</button>
        </div>`;
      card.querySelector('[data-act="view"]').addEventListener("click", () => {
        const m = G.map();
        this.close();
        if (m) {
          m.flyTo({ center: c.loc.geometry.coordinates, zoom: 16, speed: 1.2 });
          if (typeof window.openLocationSidebar === "function")
            window.openLocationSidebar(c.loc);
        } else window.Toast?.show("Bản đồ chưa sẵn sàng.", "info");
      });
      card.querySelector('[data-act="route"]').addEventListener("click", () => {
        this.close();
        if (typeof window.drawRoute === "function")
          window.drawRoute(
            G.user() || DEFAULT_CENTER,
            c.loc.geometry.coordinates,
          );
        else window.Toast?.show("Chưa thể chỉ đường lúc này.", "info");
      });
      return card;
    },

    remember(cards) {
      const locCards = (cards || []).filter((c) => c && c.loc);
      if (!locCards.length) return;
      this.memory.lastLocation = locCards[0].loc;
      this.memory.lastCategory = locCards[0].category;
      locCards.forEach((c) => {
        if (!this.memory.shown.includes(c.loc.id))
          this.memory.shown.push(c.loc.id);
      });
    },

    async ask(text) {
      text = String(text || "")
        .trim()
        .slice(0, MAX_INPUT);
      if (!text || this.busy) return;

      // Chống bấm gửi liên tục (cooldown 1.8 giây)
      const now = Date.now();
      if (now - this.lastAskAt < ASK_COOLDOWN_MS) {
        window.Toast?.show("Bạn đợi 1–2 giây rồi gửi câu tiếp theo nhé!", "info");
        return;
      }
      this.lastAskAt = now;

      // Ẩn khối "Chủ đề hỏi nhanh" ngay khi người dùng bắt đầu đặt câu hỏi
      this.el.msgs.querySelector(".ts-tpl-wrap")?.remove();

      this.addUser(text);
      this.setBusy(true);
      this.showTyping();
      const t0 = Date.now();

      // Chặn sớm chuỗi lặp ký tự spam ngay ở trình duyệt (0 gọi mạng, 0 token)
      if (/(.)\1{14,}/.test(text)) {
        this.hideTyping();
        this.addBot(
          "<p>Tin nhắn có nhiều ký tự lặp lại, bạn hãy gõ ngắn gọn câu hỏi về địa điểm, giá cả hoặc đặc sản Thoại Sơn nhé!</p>",
          [],
        );
        this.setBusy(false);
        return;
      }

      let result = null;
      let errKind = null;
      const lang = window.I18n?.getLang?.() || "vi";
      const cacheKey = `${lang}:${noTone(text)}`;
      const isLocSensitive = /(gan toi|gan day|quanh day|near me)/i.test(noTone(text));

      try {
        await this.loadData();
        this.prices = window.allPriceItemsCache || this.prices || [];

        // Trả ngay từ bộ nhớ phiên nếu người dùng bấm lại cùng câu hỏi độc lập
        if (!isLocSensitive && this.history.length === 0 && this.sessionCache.has(cacheKey)) {
          const cached = this.sessionCache.get(cacheKey);
          result = this.formatAI(cached.raw);
          this.modelLabel = cached.label;
        } else if (this.aiAvailable()) {
          const ai = await this.callAI(text);
          if (ai) {
            result = this.formatAI(ai.text);
            this.modelLabel = ai.label;
            if (!isLocSensitive && result && ai.label !== "Trợ lý Thoại Sơn") {
              if (this.sessionCache.size > 30) this.sessionCache.clear();
              this.sessionCache.set(cacheKey, { raw: ai.text, label: ai.label });
            }
          }
        }
      } catch (e) {
        errKind = e.kind || ERR_SERVER;
        console.warn("Trợ lý: lỗi AI (" + errKind + "), chuyển sang ngoại tuyến", e);
      }

      const offline = !result;
      if (offline) {
        this.modelLabel = null;
        result = this.answerLocally(text);
        // Gắn thông báo lỗi API ở đầu nếu có
        if (errKind && this.aiAvailable()) {
          const notice = API_ERR_MSGS[errKind] || API_ERR_MSGS[ERR_SERVER];
          result = {
            ...result,
            html: `<p class="ts-err-notice">${notice}</p>` + result.html,
          };
        }
      }

      const wait = 500 - (Date.now() - t0);
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));

      this.hideTyping();
      this.remember(result.cards);
      const row = this.addBot(result.html, result.cards);
      // Gắn listener cho các loc-link trong bubble này
      this._bindLocLinks(row);

      // ── Nút "Áp dụng vào Lộ trình" khi AI trả về JSON lịch trình ──
      if (result.itineraryData) {
        const iData = result.itineraryData;
        const validIds = (iData.placeIds || [])
          .map((id) => parseInt(id, 10))
          .filter(
            (id) =>
              !isNaN(id) &&
              (G.locs() || []).some((l) => Number(l.id) === id)
          );
        if (validIds.length > 0) {
          const applyRow = document.createElement("div");
          applyRow.className = "ts-apply-plan-row";
          const people = parseInt(iData.people, 10) || 2;
          const tier = ["budget", "standard", "comfort"].includes(iData.tier)
            ? iData.tier
            : "standard";
          // Dùng dataset thay innerHTML để tránh XSS
          const applyBtn = document.createElement("button");
          applyBtn.type = "button";
          applyBtn.className = "ts-apply-plan-btn";
          applyBtn.dataset.ids = validIds.join(",");
          applyBtn.dataset.people = String(people);
          applyBtn.dataset.tier = tier;
          applyBtn.innerHTML =
            `<i class="fa-solid fa-route" aria-hidden="true"></i> ` +
            `Áp dụng vào Lộ trình (${validIds.length} điểm)`;
          applyRow.appendChild(applyBtn);
          const col = row?.querySelector(".ts-col");
          if (col) col.appendChild(applyRow);
        }
      }

      this.updateStatus(offline && this.aiAvailable() ? (errKind || "offline") : undefined);
      this.setBusy(false);
      this.setChips(result.follow);
      if (window.matchMedia?.("(pointer:fine)").matches) this.el.input.focus();
    },

    // Bind loc-link buttons vừa được inject vào bubble (AI path)
    _bindLocLinks(row) {
      if (!row) return;
      row.querySelectorAll(".ts-loc-link").forEach((btn) => {
        btn.addEventListener("click", () => {
          const locId = Number(btn.dataset.locId);
          const loc = G.locs().find((l) => Number(l.id) === locId);
          if (!loc) return;
          const m = G.map();
          this.close();
          if (m) {
            m.flyTo({ center: loc.geometry.coordinates, zoom: 16, speed: 1.2 });
            if (typeof window.openLocationSidebar === "function")
              window.openLocationSidebar(loc);
          }
        });
      });
    },

    buildSystemPrompt(userText = "") {
      const locs = G.locs();
      const ref = G.user() || DEFAULT_CENTER;
      const qPlain = noTone(userText);
      const qWords = qPlain.split(" ").filter((w) => w.length >= 2);
      const wantFood = /(an gi|quan an|bun|com|ca phe|nuoc|nhau|am thuc)/.test(qPlain);
      const wantHotel = /(khach san|nha nghi|luu tru|ngu|phong)/.test(qPlain);
      const wantTour = /(di choi|tham quan|canh dep|check in|lich trinh|lo trinh)/.test(qPlain);

      // RAG nhẹ: chỉ lấy tối đa 12 địa điểm liên quan/gần nhất thay vì 60 địa điểm
      const rows = locs
        .map((l) => {
          const [lng, lat] = l.geometry.coordinates;
          const d = km(ref[1], ref[0], lat, lng);
          const namePlain = noTone(`${l.properties.name || ""} ${l.properties.description || ""}`);
          let rel = 0;
          qWords.forEach((w) => {
            if (w.length >= 3 && namePlain.includes(w)) rel += 2;
          });
          if (wantFood && l.properties.category === "Quán ăn") rel += 4;
          if (wantHotel && l.properties.category === "Khách sạn") rel += 4;
          if (wantTour && l.properties.category === "Du lịch") rel += 3;
          return { l, d, rel };
        })
        .sort((a, b) => b.rel - a.rel || a.d - b.d)
        .slice(0, 12)
        .map(({ l, d }) => {
          const ps = this.prices
            .filter((p) => Number(p.location_id) === Number(l.id))
            .slice(0, 4)
            .map(
              (p) =>
                `${p.item_name}:${money(p.price_min)}${
                  p.price_max > p.price_min ? "-" + money(p.price_max) : ""
                }đ/${p.unit}`,
            )
            .join(", ");
          const desc = (l.properties.description || "").slice(0, 75);
          return `[ID:${l.id}] ${l.properties.name} (${l.properties.category}, ${d.toFixed(1)}km) | ${desc} | Giá: ${ps || "chưa niêm yết"}`;
        })
        .join("\n");

      // RAG kho kiến thức: chỉ trích tối đa 3 mục khớp từ khóa nhất thay vì toàn bộ 400+ dòng
      const stripHtml = (h) =>
        String(h || "")
          .replace(/<br\s*\/?>/gi, " ")
          .replace(/<[^>]+>/g, "")
          .replace(/\s+/g, " ")
          .trim();
      const kbItems = Array.isArray(window.TS_KB) ? window.TS_KB : [];
      const kb = kbItems
        .map((item) => {
          const score = (item.keywords || []).reduce(
            (acc, kw) => acc + (qPlain.includes(kw) ? 3 : 0),
            0,
          );
          return { item, score };
        })
        .sort((a, b) => b.score - a.score)
        .filter((x, idx) => x.score > 0 || idx < 2)
        .slice(0, 3)
        .map((x) => `- ${x.item.title}: ${stripHtml(x.item.answer)}`)
        .join("\n");

      return `Bạn là "Trợ lý Thoại Sơn", hướng dẫn viên du lịch thân thiện tại xã Thoại Sơn, tỉnh An Giang.
QUY TẮC:
1. Trả lời tiếng Việt tự nhiên, ngắn gọn (2–4 câu hoặc tối đa 4 gạch đầu dòng "- "), không viết bảng.
2. Chỉ dựa vào dữ liệu bên dưới, KHÔNG bịa giá tiền hay địa chỉ. Từ chối lịch sự trong 1 câu nếu câu hỏi ngoài du lịch An Giang.
3. Khi nhắc địa điểm trong danh sách, thêm [LOC_ID:số] ở cuối (tối đa 3 mã).
4. Dòng cuối cùng luôn là: [GOI_Y: câu hỏi 1 | câu hỏi 2 | câu hỏi 3] (mỗi câu dưới 8 từ).

KIẾN THỨC:
${kb}

ĐỊA ĐIỂM & GIÁ:
${rows || "(chưa có dữ liệu)"}`;
    },

    async callAI(userText) {
      // Giữ tối đa 6 lượt lịch sử gần nhất (cắt gọn <= 250 ký tự/lượt) để giảm token
      const hist = this.history.slice(-6).map((h) => ({
        role: h.role === "model" ? "model" : "user",
        text: String(h.parts?.[0]?.text || "").slice(0, 250),
      }));
      const legacyContents = [
        ...hist.map((h) => ({ role: h.role, parts: [{ text: h.text }] })),
        { role: "user", parts: [{ text: userText }] },
      ];
      const compactSystem = this.buildSystemPrompt(userText);

      const keep = (reply) => {
        const clean = parseAI(reply).text;
        this.history.push({ role: "user", parts: [{ text: userText }] });
        this.history.push({ role: "model", parts: [{ text: clean }] });
        if (this.history.length > 12) {
          this.history = this.history.slice(-12);
        }
      };

      // Phát hiện offline ngay từ đầu
      if (!navigator.onLine) {
        const err = new Error("offline");
        err.kind = ERR_OFFLINE;
        throw err;
      }

      const supa = G.supa();
      if (window.USE_SUPABASE_EDGE_GEMINI && supa) {
        const timeoutPromise = new Promise((_, rej) => {
          setTimeout(() => {
            const err = new Error("timeout");
            err.kind = ERR_TIMEOUT;
            rej(err);
          }, AI_TIMEOUT_MS);
        });

        try {
          // Gửi song song định dạng mới (v3 Server-RAG) + định dạng tương thích ngược đã nén gọn 80%
          // để hoạt động trơn tru kể cả khi Edge Function trên Supabase chưa kịp redeploy
          const fetchPromise = supa.functions.invoke("gemini-chat", {
            body: {
              message: userText,
              history: hist,
              userCoords: G.user() || null,
              lang: window.I18n?.getLang?.() || "vi",
              systemInstruction: compactSystem,
              contents: legacyContents,
            },
          });
          const { data, error } = await Promise.race([fetchPromise, timeoutPromise]);

          if (error) {
            // Phân loại chính xác lỗi 429 (quá tải quota) vs lỗi 5xx/4xx (lỗi dịch vụ/kết nối)
            const status = error?.status || error?.context?.status;
            const errMsg = String(error?.message || "");
            const isQuotaErr =
              status === 429 ||
              /quota|exhausted|rate.?limit/i.test(errMsg);
            const kind = isQuotaErr ? ERR_QUOTA : ERR_SERVER;
            const enriched = new Error(errMsg || "edge error");
            enriched.kind = kind;
            throw enriched;
          }

          if (data?.replyText) {
            keep(data.replyText);
            return {
              text: data.replyText,
              label: data.model ? prettyModel(data.model) : "Gemini",
            };
          }
        } catch (e) {
          // Nếu chưa có kind, cố gắng phân loại
          if (!e.kind) {
            if (!navigator.onLine || e.name === "TypeError") e.kind = ERR_OFFLINE;
            else if (e.message === "timeout") e.kind = ERR_TIMEOUT;
            else e.kind = ERR_SERVER;
          }
          throw e; // ném lên ask() để xử lý
        }
      }
      return null;
    },

    buildSpecialtyCard(spec) {
      const card = document.createElement("div");
      card.className = "ts-card";
      const isFeat =
        spec.is_featured === true &&
        (!spec.featured_until || new Date(spec.featured_until).getTime() >= Date.now());
      const detailUrl = `specialties.html?spec=${encodeURIComponent(spec.id)}`;
      card.innerHTML = `
        <div class="ts-card-top">
          <div class="ts-card-name">${esc(spec.name)}${isFeat ? ' <span class="ts-feat-tag">★ Nổi bật</span>' : ""}</div>
          <span class="ts-pill ts-pill--gold">Đặc sản</span>
        </div>
        <div class="ts-card-meta">
          <span>${esc(spec.price_range || "Liên hệ")}</span>
          ${spec.seller_name ? `<span>· ${esc(spec.seller_name)}</span>` : ""}
        </div>
        <div class="ts-card-actions">
          <a href="${detailUrl}" class="ts-btn" style="text-decoration:none;">
            Xem chi tiết đặc sản
          </a>
        </div>`;
      return card;
    },

    parseSpecialtyMinPrice(priceRange) {
      const s = String(priceRange || "").toLowerCase();
      // Bắt chuỗi như "85.000đ", "110,000", "200k"
      const mFull = s.match(/(\d{1,3}(?:[.,]\d{3})+)/);
      if (mFull) return Number(mFull[1].replace(/[.,]/g, ""));
      const mK = s.match(/(\d+(?:[.,]\d+)?)\s*k\b/);
      if (mK) return Math.round(parseFloat(mK[1].replace(",", ".")) * 1000);
      const mNum = s.match(/\b(\d{4,7})\b/);
      if (mNum) return Number(mNum[1]);
      return null;
    },

    formatAI(raw) {
      const { text, ids, specIds, follow, itineraryData } = parseAI(raw);
      if (!text) return null;
      const locCards = ids
        .map((id) => G.locs().find((l) => Number(l.id) === id))
        .filter(Boolean)
        .map((l) => this.buildCard(l));

      const specCards = (specIds || [])
        .map((sid) => (this.specialties || []).find((s) => String(s.id) === String(sid)))
        .filter(Boolean)
        .map((s) => this.buildSpecialtyCard(s));

      const cards = [...locCards, ...specCards];

      // Xây bảng tra cứu tên địa điểm → loc để inject inline links
      // Ưu tiên các loc được đề cập (ids), sau đó toàn bộ danh sách
      const locMap = {};
      const relevantLocs = ids.length
        ? ids
            .map((id) => G.locs().find((l) => Number(l.id) === id))
            .filter(Boolean)
        : G.locs().slice(0, 30);
      relevantLocs.forEach((l) => {
        const key = esc(l.properties.name);
        locMap[key] = l;
      });

      return { html: richText(text, locMap), cards, follow, itineraryData };
    },

    findLocs(hints) {
      const hs = hints.map(norm);
      return G.locs().filter((l) => {
        const n = norm(l.properties.name);
        return hs.some((h) => n.includes(h));
      });
    },

    nearest(list, n = 3) {
      const ref = G.user() || DEFAULT_CENTER;
      return list
        .map((l) => {
          const [lng, lat] = l.geometry.coordinates;
          return { l, d: km(ref[1], ref[0], lat, lng) };
        })
        .sort((a, b) => a.d - b.d)
        .slice(0, n)
        .map((x) => x.l);
    },

    pickPlaces(list, n = 3) {
      const ref = G.user() || DEFAULT_CENTER;
      return [...list]
        .map((l) => {
          const [lng, lat] = l.geometry.coordinates;
          return {
            l,
            seen: this.memory.shown.includes(l.id) ? 1 : 0,
            r: this.ratings[l.id]?.avg || 0,
            d: km(ref[1], ref[0], lat, lng),
          };
        })
        .sort((a, b) => a.seen - b.seen || b.r - a.r || a.d - b.d)
        .slice(0, n)
        .map((x) => x.l);
    },

    answerLocally(rawQ) {
      const q = norm(rawQ);
      const plain = noTone(rawQ);
      const locs = G.locs();
      const prices = this.prices;
      const locById = {};
      locs.forEach((l) => (locById[l.id] = l));
      const cardsOf = (list) => list.map((l) => this.buildCard(l));
      const reply = (html, list = [], follow = null) => ({
        html,
        cards: cardsOf(list),
        follow,
      });
      const any = (arr) => arr.some((k) => hasPhrase(q, k));

      if (
        /^(xin chao|chao|hello|hi|alo|hey)( ban| bot| em| anh| chi)?$/.test(q)
      )
        return reply(
          "<p>Chào bạn! 😊 Bạn muốn tìm hiểu gì về <strong>Thoại Sơn</strong> hay <strong>An Giang</strong>?</p>",
        );
      if (any(["cam on", "thanks", "thank you"]))
        return reply(
          "<p>Không có gì ạ! 😊 Bạn còn muốn hỏi thêm gì không?</p>",
        );
      if (
        any(["ban la ai", "ban ten gi", "bot la gi", "ai vay", "tro ly la gi"])
      )
        return reply(
          "<p>Mình là <strong>Trợ lý Thoại Sơn</strong>, giúp bạn tìm địa điểm, xem giá và tìm hiểu lịch sử – văn hóa ở <strong>Thoại Sơn</strong> và <strong>An Giang</strong>. Bạn cứ hỏi tự nhiên nhé!</p>",
        );
      if (any(["tam biet", "bye", "hen gap lai"]))
        return reply("<p>Chúc bạn có chuyến đi vui vẻ! 👋</p>");

      if (
        this.memory.lastLocation &&
        any([
          "chi duong",
          "dan duong",
          "duong den do",
          "di den do",
          "di toi do",
        ])
      ) {
        const t = this.memory.lastLocation;
        return reply(
          `<p>Bạn bấm nút <strong>Chỉ đường</strong> ở thẻ bên dưới để xem đường đến <strong>${esc(t.properties.name)}</strong> nhé.</p>`,
          [t],
          [
            "Giá ở đó thế nào?",
            "Còn chỗ nào khác không?",
            "Địa điểm nào gần tôi nhất?",
          ],
        );
      }

      if (
        this.memory.lastLocation &&
        any([
          "o do",
          "cho do",
          "noi do",
          "quan do",
          "diem do",
          "cho nay",
          "chi tiet",
          "chi tiet hon",
          "gia sao",
          "bao nhieu tien",
        ])
      ) {
        const t = this.memory.lastLocation;
        const ps = prices.filter((p) => Number(p.location_id) === Number(t.id));
        const priceText = ps.length
          ? "<ul>" +
            ps
              .slice(0, 6)
              .map(
                (p) =>
                  `<li>${esc(p.item_name)}: <strong>${money(p.price_min)}${
                    p.price_max > p.price_min ? "–" + money(p.price_max) : ""
                  }đ/${esc(p.unit)}</strong></li>`,
              )
              .join("") +
            "</ul>"
          : "<p>Nơi này chưa có bảng giá niêm yết trên bản đồ.</p>";
        const desc = (t.properties.description || "").trim();
        return reply(
          `<p>Về <strong>${esc(t.properties.name)}</strong>:</p>
           <p>${esc(desc ? desc.slice(0, 260) : "Mô tả đang được cập nhật.")}</p>${priceText}`,
          [t],
          [
            "Chỉ đường đến đó thế nào?",
            "Còn chỗ nào khác không?",
            "Quán ăn ngon và bảng giá",
          ],
        );
      }

      if (
        any(["khac", "them", "nua", "goi y them"]) &&
        this.memory.lastCategory
      ) {
        const pool = locs.filter(
          (l) => l.properties.category === this.memory.lastCategory,
        );
        const unseen = pool.filter((l) => !this.memory.shown.includes(l.id));
        if (!unseen.length)
          return reply(
            `<p>Mình đã giới thiệu hết các nơi thuộc nhóm <strong>${esc(this.memory.lastCategory)}</strong> rồi. Bạn thử hỏi nhóm khác nhé!</p>`,
            [],
            [
              "Tìm khách sạn lưu trú",
              "Quán ăn ngon và bảng giá",
              "Điểm tham quan nổi bật",
            ],
          );
        return reply(
          "<p>Mình gợi ý thêm cho bạn vài nơi nữa:</p>",
          this.pickPlaces(unseen, 3),
        );
      }

      const mK = plain.match(/(\d+(?:[.,]\d+)?)\s*(k|nghin|ngan|tr|trieu)\b/);
      const mRaw = plain.match(/\b(\d{5,7})\b/);
      let budget = null;
      if (mK) {
        const n = parseFloat(mK[1].replace(",", "."));
        budget = n * (/^(tr|trieu)$/.test(mK[2]) ? 1000000 : 1000);
      } else if (mRaw) budget = Number(mRaw[1]);

      // ── Graceful Fallback: Tìm kiếm Đặc sản / Quà mang về cục bộ (kể cả khi offline) ──
      const specs = this.specialties || [];
      const wantsSpecialty = any([
        "dac san",
        "qua bieu",
        "mua qua",
        "mang ve",
        "mua sam",
        "mua gi",
        "banh phong",
        "kho ca",
        "mam",
        "thot not",
        "nong san",
      ]);
      const directSpecMatches = specs.filter((s) => {
        const sNorm = norm(`${s.name || ""} ${s.seller_name || ""} ${s.description || ""}`);
        return plain.length >= 3 && sNorm.includes(plain);
      });

      if ((wantsSpecialty || directSpecMatches.length > 0) && specs.length > 0) {
        let pool = directSpecMatches.length > 0 ? directSpecMatches : [...specs];
        // Sắp xếp ưu tiên nổi bật (is_featured còn hạn)
        pool.sort((a, b) => {
          const fa = a.is_featured && (!a.featured_until || new Date(a.featured_until).getTime() >= Date.now()) ? 1 : 0;
          const fb = b.is_featured && (!b.featured_until || new Date(b.featured_until).getTime() >= Date.now()) ? 1 : 0;
          if (fa !== fb) return fb - fa;
          return (Number(b.view_count) || 0) - (Number(a.view_count) || 0);
        });

        if (budget) {
          const inBudget = pool.filter((s) => {
            const minP = this.parseSpecialtyMinPrice(s.price_range);
            return minP === null || minP <= budget;
          });
          if (inBudget.length > 0) pool = inBudget;
        }

        const picked = pool.slice(0, 3);
        const li = picked
          .map(
            (s) =>
              `<li><strong>${esc(s.name)}</strong> (${esc(s.price_range || "Liên hệ")}) – ${esc(s.seller_name || "Thoại Sơn")}</li>`,
          )
          .join("");
        const title = budget
          ? `<p>Gợi ý <strong>đặc sản Thoại Sơn</strong> phù hợp ngân sách khoảng <strong>${money(budget)}đ</strong>:</p>`
          : `<p>Một số <strong>đặc sản Thoại Sơn</strong> nổi bật bạn có thể mua làm quà mang về:</p>`;

        return {
          html: `${title}<ul>${li}</ul><p style="font-size:12px;color:#64748b;">Xem đầy đủ tại trang <a href="specialties.html">Đặc sản Thoại Sơn</a>.</p>`,
          cards: picked.map((s) => this.buildSpecialtyCard(s)),
          follow: [
            "Mua quà dưới 200k",
            "Điểm tham quan nổi bật",
            "Quán ăn ngon và bảng giá",
          ],
        };
      }

      if (budget && prices.length) {
        const fit = prices
          .filter(
            (p) => Number(p.price_min) <= budget && locById[p.location_id],
          )
          .sort((a, b) => b.price_min - a.price_min);
        const seenLoc = new Set();
        const pick = [];
        for (const p of fit) {
          if (seenLoc.has(p.location_id)) continue;
          seenLoc.add(p.location_id);
          pick.push(p);
          if (pick.length === 5) break;
        }
        if (pick.length) {
          const li = pick
            .map(
              (p) =>
                `<li><strong>${esc(p.item_name)}</strong> – ${esc(locById[p.location_id].properties.name)}: <strong>${money(p.price_min)}đ/${esc(p.unit)}</strong></li>`,
            )
            .join("");
          return reply(
            `<p>Với khoảng <strong>${money(budget)}đ</strong>, bạn có thể tham khảo:</p><ul>${li}</ul>`,
            pick.slice(0, 2).map((p) => locById[p.location_id]),
            [
              "Chỉ đường đến đó thế nào?",
              "Còn chỗ nào khác không?",
              "Tìm khách sạn lưu trú",
            ],
          );
        }
      }

      if (any(["gan toi", "gan day", "gan nhat", "gan cho toi", "quanh day"])) {
        const near = this.nearest(locs, 3);
        const note = G.user()
          ? ""
          : "<p>Mình chưa biết vị trí của bạn nên tính từ khu <strong>Núi Sập</strong>. Hãy bật định vị trên bản đồ để chính xác hơn.</p>";
        return reply(
          `<p>Đây là <strong>3 nơi gần ${G.user() ? "bạn" : "Núi Sập"} nhất</strong>:</p>${note}`,
          near,
          [
            "Quán ăn ngon và bảng giá",
            "Tìm khách sạn lưu trú",
            "Chỉ đường đến đó thế nào?",
          ],
        );
      }

      const qTokens = new Set(q.split(" "));
      const priceHits = prices.filter((p) => {
        const n = norm(p.item_name);
        if (n.length < 3) return false;
        if (hasPhrase(q, n)) return true;
        const toks = n.split(" ").filter((w) => w.length > 1);
        return toks.length > 0 && toks.every((w) => qTokens.has(w));
      });
      if (
        priceHits.length &&
        any(["gia", "bao nhieu", "bao nhieu tien", "tien", "het bao nhieu"])
      ) {
        const li = priceHits
          .slice(0, 5)
          .map((p) => {
            const lp = locById[p.location_id]?.properties?.name || "";
            return `<li><strong>${esc(p.item_name)}</strong>${lp ? " – " + esc(lp) : ""}: <strong>${money(p.price_min)}${
              p.price_max > p.price_min ? "–" + money(p.price_max) : ""
            }đ/${esc(p.unit)}</strong></li>`;
          })
          .join("");
        const first = locById[priceHits[0].location_id];
        return reply(
          `<p>Giá niêm yết mình tìm được:</p><ul>${li}</ul>`,
          first ? [first] : [],
          [
            "Chỉ đường đến đó thế nào?",
            "Còn chỗ nào khác không?",
            "Mẹo tránh bị chặt chém",
          ],
        );
      }

      let best = null;
      let bestScore = 0;
      for (const kb of window.TS_KB || []) {
        let s = 0;
        for (const kw of kb.keywords) if (hasPhrase(q, kw)) s += kw.length;
        if (s > bestScore) {
          best = kb;
          bestScore = s;
        }
      }
      if (best) {
        const related = best.locHints
          ? this.findLocs(best.locHints).slice(0, 2)
          : [];
        return reply(`<p>${best.answer}</p>`, related, best.more);
      }

      const STOP = new Set([
        "quan",
        "khu",
        "du",
        "lich",
        "nha",
        "hang",
        "cafe",
        "ca",
        "phe",
        "va",
        "cua",
      ]);
      const nameHits = locs.filter((l) => {
        const n = norm(l.properties.name);
        if (n.length < 3) return false;
        if (hasPhrase(q, n) || (q.length > 3 && n.includes(q))) return true;
        const sig = n.split(" ").filter((w) => w.length > 2 && !STOP.has(w));
        return sig.length > 0 && sig.every((w) => qTokens.has(w));
      });
      if (nameHits.length) {
        if (nameHits.length === 1) {
          const t = nameHits[0];
          this.memory.lastLocation = t;
          const desc = (t.properties.description || "").trim();
          return reply(
            `<p><strong>${esc(t.properties.name)}</strong> thuộc nhóm <strong>${esc(t.properties.category)}</strong>.</p>
             <p>${esc(desc ? desc.slice(0, 260) : "Mô tả đang được cập nhật.")}</p>`,
            [t],
            [
              "Giá ở đó thế nào?",
              "Chỉ đường đến đó thế nào?",
              "Còn chỗ nào khác không?",
            ],
          );
        }
        return reply(
          `<p>Mình tìm thấy <strong>${nameHits.length} nơi</strong> phù hợp:</p>`,
          nameHits.slice(0, 3),
        );
      }

      let cat = null;
      if (
        any([
          "quan an",
          "an uong",
          "mon an",
          "nha hang",
          "ca phe",
          "quan com",
          "bun",
          "banh",
          "an sang",
          "an trua",
          "an toi",
          "do an",
          "thuc don",
          "quan nhau",
          "bang gia",
        ])
      )
        cat = "Quán ăn";
      else if (
        any([
          "khach san",
          "nha nghi",
          "luu tru",
          "thue phong",
          "homestay",
          "resort",
          "cho o",
          "cho nghi",
          "qua dem",
          "ngu",
        ])
      )
        cat = "Khách sạn";
      else if (
        any([
          "du lich",
          "tham quan",
          "diem tham quan",
          "dia diem",
          "di choi",
          "choi o dau",
          "canh dep",
          "check in",
          "chua",
          "den tho",
          "di dau",
          "noi bat",
          "cho choi",
        ])
      )
        cat = "Du lịch";
      if (cat) {
        this.memory.lastCategory = cat;
        const pool = locs.filter((l) => l.properties.category === cat);
        if (!pool.length)
          return reply(
            `<p>Hiện bản đồ chưa có địa điểm nào thuộc nhóm <strong>${esc(cat)}</strong>.</p>`,
          );
        const label = {
          "Quán ăn": "quán ăn",
          "Khách sạn": "nơi lưu trú",
          "Du lịch": "điểm tham quan",
        }[cat];
        return reply(
          `<p>Khu <strong>Thoại Sơn – Núi Sập</strong> có <strong>${pool.length} ${label}</strong> trên bản đồ. Đây là vài nơi tiêu biểu:</p>`,
          this.pickPlaces(pool, 3),
          [
            "Còn chỗ nào khác không?",
            "Chỉ đường đến đó thế nào?",
            "Địa điểm nào gần tôi nhất?",
          ],
        );
      }

      return reply(
        "<p>Mình chưa hiểu rõ câu hỏi này, hoặc chưa có thông tin về nó. 🙏</p><p>Bạn thử hỏi về <strong>địa điểm tham quan, món ăn, giá cả, chỗ ở, đường đi, lễ hội</strong> hoặc <strong>lịch sử Thoại Sơn</strong> nhé. Mình cũng giới thiệu sơ lược về <strong>An Giang</strong>.</p>",
        [],
        [
          "Thoại Sơn có gì chơi?",
          "Thoại Sơn có đặc sản và món ăn gì?",
          "Giới thiệu về tỉnh An Giang",
        ],
      );
    },
  };

  function start() {
    if (document.getElementById("ts-chat-root")) return;
    try {
      localStorage.removeItem("NUISAP_GEMINI_API_KEY");
    } catch (e) {}
    Bot.build();
    window.ThoaiSonChatbot = {
      open: () => Bot.open(),
      close: () => Bot.close(),
      toggle: () => (Bot.isOpen ? Bot.close() : Bot.open()),
      ask: (q) => {
        Bot.open();
        return Bot.ask(q);
      },
      reset: () => Bot.reset(),
    };
  }
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", start);
  else start();
})();
