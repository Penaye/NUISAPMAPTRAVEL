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
  const AI_TIMEOUT_MS = 20000;

  // ---------- Phân loại lỗi API ----------
  const ERR_QUOTA   = "quota";   // 429 – hết quota
  const ERR_SERVER  = "server";  // 500/503 – server lỗi
  const ERR_TIMEOUT = "timeout"; // request quá lâu
  const ERR_OFFLINE = "offline"; // mất mạng hoàn toàn

  const API_ERR_MSGS = {
    [ERR_QUOTA]:   "🙏 Trợ lý đang quá tải, bạn thử lại sau ít phút nhé!",
    [ERR_SERVER]:  "⚠️ Dịch vụ AI tạm thời gián đoạn. Mình sẽ trả lời bằng dữ liệu có sẵn.",
    [ERR_TIMEOUT]: "⏱️ Trợ lý phản hồi hơi lâu, mình dùng dữ liệu nội bộ trước nhé.",
    [ERR_OFFLINE]: "📶 Bạn đang offline. Mình dùng dữ liệu đã tải để trả lời.",
  };

  // ---------- Gợi ý cố định ----------
  const TEMPLATES = [
    {
      emoji: "🏞️",
      title: "Đi chơi ở đâu?",
      hint: "Điểm tham quan nổi bật",
      q: "Thoại Sơn có địa điểm tham quan nào nổi bật?",
    },
    {
      emoji: "🏺",
      title: "Óc Eo – Ba Thê",
      hint: "Di tích hơn 1.500 năm",
      q: "Óc Eo – Ba Thê là gì?",
    },
    {
      emoji: "🍜",
      title: "Ăn gì ngon?",
      hint: "Đặc sản và món nên thử",
      q: "Thoại Sơn có đặc sản và món ăn gì?",
    },
    {
      emoji: "💰",
      title: "Có 200k thì sao?",
      hint: "Gợi ý theo túi tiền",
      q: "Có 200k thì ăn chơi gì ở Thoại Sơn?",
    },
    {
      emoji: "🗓️",
      title: "Đi lúc nào đẹp?",
      hint: "Mùa, lễ hội, giờ đẹp",
      q: "Khi nào đi Thoại Sơn đẹp nhất?",
    },
    {
      emoji: "🛵",
      title: "Đường đi",
      hint: "Từ Long Xuyên đến Thoại Sơn",
      q: "Từ Long Xuyên đi Thoại Sơn thế nào?",
    },
  ];

  const DEFAULT_CHIPS = [
    {
      label: "🏞️ Điểm tham quan",
      q: "Thoại Sơn có địa điểm tham quan nào nổi bật?",
    },
    { label: "🍜 Ăn uống & giá", q: "Quán ăn ngon và bảng giá" },
    { label: "🏨 Lưu trú", q: "Tìm khách sạn lưu trú" },
    { label: "📍 Gần tôi", q: "Địa điểm nào gần tôi nhất?" },
    { label: "📜 Lịch sử", q: "Lịch sử Núi Sập và Thoại Ngọc Hầu" },
    { label: "🗺️ Về An Giang", q: "Giới thiệu về tỉnh An Giang" },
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
    const m = n.match(/^gemma-(\d+)-(\d+)b/i);
    if (m) return `Gemma ${m[1]} ${m[2]}B`;
    if (/^gemini/i.test(n))
      return n
        .replace(/^gemini-?/i, "Gemini ")
        .replace(/-/g, " ")
        .replace(/\b\w/g, (c) => c.toUpperCase())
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
    let follow = [];
    text = text.replace(/\[GOI_Y:\s*([^\]]*)\]/gi, (_, s) => {
      follow = s
        .split("|")
        .map((x) => x.trim())
        .filter((x) => x.length > 2 && x.length <= 60)
        .slice(0, 3);
      return "";
    });
    text = text.replace(/\[(?:GOI_Y|LOC_ID):[^\]]*$/i, "");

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
    dataPromise: null,
    modelLabel: null,
    el: {},

    loadData() {
      if (this.dataPromise) return this.dataPromise;
      this.dataPromise = (async () => {
        const supa = G.supa();
        const jobs = [];
        if (!(window.allPriceItemsCache || []).length && supa) {
          jobs.push(
            supa
              .from("price_items")
              .select("*")
              .then(({ data }) => {
                window.allPriceItemsCache = data || [];
              }),
          );
        }
        if (supa) {
          jobs.push(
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
              }),
          );
        }
        try {
          await Promise.all(jobs);
        } catch (e) {
          console.warn("Trợ lý: không tải được một phần dữ liệu", e);
        }
        this.prices = window.allPriceItemsCache || [];
        this.updateStatus();
      })();
      return this.dataPromise;
    },

    build() {
      const root = document.createElement("div");
      root.id = "ts-chat-root";
      root.innerHTML = `
        <button type="button" class="ts-fab is-new" id="ts-fab"
          aria-label="Mở trợ lý du lịch Thoại Sơn" aria-expanded="false" aria-controls="ts-panel">
          <i class="fa-solid fa-comment-dots" aria-hidden="true"></i>
          <span class="ts-fab-dot" aria-hidden="true"></span>
        </button>

        <div class="ts-teaser" id="ts-teaser" role="status">
          <button type="button" class="ts-teaser-x" id="ts-teaser-x" aria-label="Ẩn lời chào">
            <i class="fa-solid fa-xmark" aria-hidden="true"></i>
          </button>
          Hỏi mình về Thoại Sơn nhé! 👋
          <small>Đi đâu, ăn gì, giá bao nhiêu…</small>
        </div>

        <section class="ts-panel" id="ts-panel" role="dialog" aria-modal="false"
          aria-labelledby="ts-title" aria-hidden="true">
          <header class="ts-head">
            <div class="ts-avatar" aria-hidden="true"><i class="fa-solid fa-mountain-sun"></i></div>
            <div class="ts-head-text">
              <h2 class="ts-title" id="ts-title">Trợ lý Thoại Sơn</h2>
              <div class="ts-status" id="ts-status"><i></i><span>Thoại Sơn &amp; An Giang</span></div>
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
            <i class="fa-solid fa-lightbulb ts-suggest-label" aria-hidden="true"></i>
            <div class="ts-chips" id="ts-chips" aria-label="Gợi ý câu hỏi"></div>
          </div>

          <form class="ts-form" id="ts-form" autocomplete="off">
            <label class="ts-sr" for="ts-input">Câu hỏi của bạn</label>
            <input class="ts-input" id="ts-input" type="text" maxlength="${MAX_INPUT}"
              placeholder="Hỏi về Thoại Sơn, An Giang…" enterkeyhint="send" />
            <button class="ts-send" id="ts-send" type="submit" aria-label="Gửi câu hỏi" disabled>
              <i class="fa-solid fa-paper-plane" aria-hidden="true"></i>
            </button>
          </form>
          <div class="ts-foot">
            <span id="ts-foot-text">Thông tin mang tính tham khảo</span>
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
      setTimeout(() => {
        if (!this.isOpen) this.el.teaser.classList.add("show");
      }, 4000);
      setTimeout(() => this.hideTeaser(), 14000);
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
        "<p>🗑️ Lịch sử trò chuyện đã được xóa. Bạn có thể bắt đầu cuộc hội thoại mới!</p>",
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
        span.textContent = "📶 Offline – dùng dữ liệu có sẵn";
      else if (isQuota)
        span.textContent = "⚡ AI quá tải – dùng dữ liệu nội bộ";
      else if (isTimeout)
        span.textContent = "⏱️ AI chậm – dùng dữ liệu nội bộ";
      else if (mode === ERR_SERVER)
        span.textContent = "⚠️ AI gián đoạn – dùng dữ liệu nội bộ";
      else
        span.textContent = n
          ? `Thoại Sơn & An Giang • ${n} địa điểm`
          : "Thoại Sơn & An Giang";
      let foot = "Thông tin mang tính tham khảo";
      if (this.modelLabel) foot = `Trả lời bởi ${this.modelLabel} • ` + foot;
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
      row.innerHTML = `<div class="ts-mini-avatar" aria-hidden="true"><i class="fa-solid fa-mountain-sun"></i></div>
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
      row.innerHTML = `<div class="ts-mini-avatar" aria-hidden="true"><i class="fa-solid fa-mountain-sun"></i></div>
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
        `<p>Chào bạn! 👋 Mình là <strong>Trợ lý Thoại Sơn</strong>.</p>
         <p>Mình giúp bạn tìm chỗ chơi, chỗ ăn, chỗ ở, xem giá và tìm hiểu lịch sử – văn hóa ở <strong>Thoại Sơn</strong> và <strong>An Giang</strong>. Bạn chọn gợi ý bên dưới hoặc gõ câu hỏi nhé!</p>`,
      );
      const wrap = document.createElement("div");
      wrap.className = "ts-tpl-wrap";
      wrap.innerHTML = `<div class="ts-tpl-label"><i class="fa-solid fa-lightbulb" aria-hidden="true"></i> Gợi ý cho bạn</div>
        <div class="ts-tpl-grid"></div>`;
      const grid = wrap.querySelector(".ts-tpl-grid");
      TEMPLATES.forEach((t) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "ts-tpl";
        b.innerHTML = `<span class="ts-tpl-emoji" aria-hidden="true">${t.emoji}</span>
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
      const card = document.createElement("div");
      card.className = "ts-card";
      const distText =
        c.dist < 1
          ? `${Math.round(c.dist * 1000)} m`
          : `${c.dist.toFixed(1)} km`;
      const meta = [
        `<span>📏 Cách ${c.fromUser ? "bạn" : "Núi Sập"} ${distText}</span>`,
      ];
      if (c.rating)
        meta.push(
          `<span>⭐ ${c.rating.avg.toFixed(1)} (${c.rating.count})</span>`,
        );
      card.innerHTML = `
        <div class="ts-card-top">
          <span class="ts-card-name">📍 ${esc(c.name)}</span>
          <span class="ts-pill">${esc(c.category)}</span>
        </div>
        <div class="ts-card-meta">${meta.join("")}</div>
        ${c.priceHtml ? `<div class="ts-card-price">🏷️ ${c.priceHtml}</div>` : ""}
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
      if (!cards.length) return;
      this.memory.lastLocation = cards[0].loc;
      this.memory.lastCategory = cards[0].category;
      cards.forEach((c) => {
        if (!this.memory.shown.includes(c.loc.id))
          this.memory.shown.push(c.loc.id);
      });
    },

    async ask(text) {
      text = String(text || "")
        .trim()
        .slice(0, MAX_INPUT);
      if (!text || this.busy) return;
      this.addUser(text);
      this.setBusy(true);
      this.showTyping();
      const t0 = Date.now();

      let result = null;
      let errKind = null;

      try {
        await this.loadData();
        if (this.aiAvailable()) {
          const ai = await this.callAI(text);
          if (ai) {
            result = this.formatAI(ai.text);
            if (ai) this.modelLabel = ai.label;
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

    buildSystemPrompt() {
      const locs = G.locs();
      const ref = G.user() || DEFAULT_CENTER;
      const rows = locs
        .map((l) => {
          const [lng, lat] = l.geometry.coordinates;
          return { l, d: km(ref[1], ref[0], lat, lng) };
        })
        .sort((a, b) => a.d - b.d)
        .slice(0, 60)
        .map(({ l, d }) => {
          const ps = this.prices
            .filter((p) => Number(p.location_id) === Number(l.id))
            .slice(0, 5)
            .map(
              (p) =>
                `${p.item_name}:${money(p.price_min)}${
                  p.price_max > p.price_min ? "-" + money(p.price_max) : ""
                }đ/${p.unit}`,
            )
            .join(", ");
          const desc = (l.properties.description || "").slice(0, 90);
          return `[ID:${l.id}] ${l.properties.name} (${l.properties.category}, cách ${d.toFixed(1)}km) | ${desc} | Giá: ${ps || "chưa niêm yết"}`;
        })
        .join("\n");

      const kb = window.TS_KB_TEXT ? window.TS_KB_TEXT() : "";

      return `Bạn là "Trợ lý Thoại Sơn", một hướng dẫn viên du lịch thân thiện, trả lời các câu hỏi về tỉnh An Giang, đặc biệt là xã Thoại Sơn (Núi Sập, Hồ Ông Thoại, Óc Eo – Ba Thê).

CÁCH TRẢ LỜI (rất quan trọng):
1. Viết tiếng Việt ĐƠN GIẢN như đang nói chuyện với khách du lịch: câu ngắn, từ dễ hiểu, không dùng từ chuyên môn. Nếu buộc phải dùng thì giải thích ngay bằng một câu ngắn.
2. Đi thẳng vào câu trả lời, dài 2–5 câu, hoặc tối đa 4 gạch đầu dòng (bắt đầu bằng "- "). Không viết bảng, không viết tiêu đề.
3. Có thể dùng **in đậm** cho tên địa điểm, số tiền, giờ giấc, ngày tháng.
4. Chỉ dựa vào PHẦN KIẾN THỨC và DANH SÁCH ĐỊA ĐIỂM bên dưới. TUYỆT ĐỐI không bịa giá tiền, giờ mở cửa, số điện thoại hay địa chỉ. Nếu chưa chắc, hãy nói "mình chưa chắc" và khuyên hỏi người địa phương hoặc UBND xã.
5. Với câu hỏi chung về An Giang, được dùng thêm hiểu biết chung đáng tin cậy, nhưng phải nói rõ đó là thông tin tham khảo nếu không chắc.
6. Nếu câu hỏi không liên quan đến du lịch, lịch sử, văn hóa, ăn uống, đi lại ở An Giang: từ chối lịch sự trong 1 câu rồi gợi ý chủ đề bạn giúp được.
7. Khi nhắc tới địa điểm có trong danh sách, thêm mã [LOC_ID:số] ở cuối câu trả lời (tối đa 3 mã) để hiện thẻ bản đồ.
8. Dòng CUỐI CÙNG luôn là gợi ý hỏi tiếp, đúng dạng: [GOI_Y: câu hỏi 1 | câu hỏi 2 | câu hỏi 3]. Mỗi câu dưới 8 từ, viết như khách đang hỏi.

PHẦN KIẾN THỨC:
${kb}

DANH SÁCH ĐỊA ĐIỂM & GIÁ NIÊM YẾT (gần nhất trước):
${rows || "(chưa có dữ liệu)"}`;
    },

    async callAI(userText) {
      const system = this.buildSystemPrompt();
      const hist = this.history.slice(-8);
      const keep = (reply) => {
        const clean = parseAI(reply).text;
        this.history.push({ role: "user", parts: [{ text: userText }] });
        this.history.push({ role: "model", parts: [{ text: clean }] });
      };

      // Phát hiện offline ngay từ đầu
      if (!navigator.onLine) {
        const err = new Error("offline");
        err.kind = ERR_OFFLINE;
        throw err;
      }

      const supa = G.supa();
      if (window.USE_SUPABASE_EDGE_GEMINI && supa) {
        // Bọc trong timeout promise
        const timeoutPromise = new Promise((_, rej) => {
          setTimeout(() => {
            const err = new Error("timeout");
            err.kind = ERR_TIMEOUT;
            rej(err);
          }, AI_TIMEOUT_MS);
        });

        try {
          const fetchPromise = supa.functions.invoke("gemini-chat", {
            body: {
              systemInstruction: system,
              contents: [
                ...hist,
                { role: "user", parts: [{ text: userText }] },
              ],
            },
          });
          const { data, error } = await Promise.race([fetchPromise, timeoutPromise]);

          if (error) {
            // Phân loại lỗi HTTP từ Edge Function
            const status = error?.status || error?.context?.status;
            const kind =
              status === 429 ? ERR_QUOTA :
              (status >= 500 || String(error?.message).includes("quota") || String(error?.message).includes("exhausted")) ? ERR_QUOTA :
              ERR_SERVER;
            const enriched = new Error(error.message || "edge error");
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

    formatAI(raw) {
      const { text, ids, follow, itineraryData } = parseAI(raw);
      if (!text) return null;
      const cards = ids
        .map((id) => G.locs().find((l) => Number(l.id) === id))
        .filter(Boolean)
        .map((l) => this.buildCard(l));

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
