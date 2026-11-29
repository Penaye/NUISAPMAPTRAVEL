// ============================================================
// DASHBOARD ANALYTICS v2 – Chart.js
// Nâng cấp:
//  • Bộ lọc thời gian: 7 ngày / 30 ngày / Tất cả
//  • Thêm biểu đồ: Top địa điểm bookmark/review
//  • Thêm biểu đồ: Tỉ lệ Thường vs Sponsored
//  • Stat card: đếm địa điểm Pending + Sponsored
// ============================================================
window.DashboardAnalytics = {
  categoryChartInstance: null,
  monthlyChartInstance: null,
  topChartInstance: null,
  sponsoredChartInstance: null,
  currentRange: "all", // "7" | "30" | "all"

  init: async function () {
    this._setupRangeFilter();
    await this._loadAll();
  },

  // ── Bộ lọc thời gian ──────────────────────────────────────
  _setupRangeFilter() {
    const container = document.getElementById("analytics-range-filter");
    if (!container) return;
    container.querySelectorAll(".range-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        container
          .querySelectorAll(".range-btn")
          .forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        this.currentRange = btn.dataset.range;
        await this._loadAll();
      });
    });
  },

  // Trả về Date cutoff theo range, hoặc null nếu "all"
  _cutoff() {
    if (this.currentRange === "all") return null;
    const d = new Date();
    d.setDate(d.getDate() - Number(this.currentRange));
    return d;
  },

  async _loadAll() {
    await Promise.all([
      this.renderOverviewStats(),
      this.renderCategoryChart(),
      this.renderMonthlyChart(),
      this.renderTopLocationsChart(),
      this.renderSponsoredChart(),
    ]);
  },

  // ── 1. Stat cards ─────────────────────────────────────────
  renderOverviewStats: async function () {
    const supabase = window.DashboardApp.supabase;
    const cutoff = this._cutoff();

    // Locations (all / by range)
    let locQ = supabase
      .from("locations")
      .select("status, is_sponsored, created_at", { count: "exact" });
    if (cutoff) locQ = locQ.gte("created_at", cutoff.toISOString());
    const { data: locData, count: locCount } = await locQ;

    const totalLocations = locCount || 0;
    const pendingCount = (locData || []).filter(
      (l) => l.status === "pending"
    ).length;
    const sponsoredCount = (locData || []).filter(
      (l) => l.is_sponsored
    ).length;

    // Reviews (all / by range)
    let revQ = supabase.from("reviews").select("rating, created_at");
    if (cutoff) revQ = revQ.gte("created_at", cutoff.toISOString());
    const { data: reviews } = await revQ;

    const totalReviews = reviews ? reviews.length : 0;
    let avgRating = 0;
    if (totalReviews > 0) {
      const sum = reviews.reduce((acc, cur) => acc + (cur.rating || 0), 0);
      avgRating = (sum / totalReviews).toFixed(1);
    }

    // Bookmarks
    const { count: bmCount } = await supabase
      .from("user_bookmarks")
      .select("*", { count: "exact", head: true });

    const set = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.textContent = v;
    };
    set("stat-location-count", totalLocations);
    set("stat-review-count", totalReviews);
    set("stat-avg-rating", `${avgRating} ⭐`);
    set("stat-pending-count", pendingCount);
    set("stat-sponsored-count", sponsoredCount);
    set("stat-bookmark-count", bmCount ?? "–");
  },

  // ── 2. Biểu đồ tròn: Phân loại địa điểm ──────────────────
  renderCategoryChart: async function () {
    const supabase = window.DashboardApp.supabase;
    const canvas = document.getElementById("categoryChart");
    if (!canvas) return;

    let q = supabase
      .from("locations")
      .select("categories!locations_category_id_fkey(name), created_at");
    const cutoff = this._cutoff();
    if (cutoff) q = q.gte("created_at", cutoff.toISOString());

    const { data, error } = await q;
    if (error || !data) return;

    const counts = {};
    data.forEach((item) => {
      const catName = item.categories?.name || "Chưa phân loại";
      counts[catName] = (counts[catName] || 0) + 1;
    });

    const labels = Object.keys(counts);
    const chartData = Object.values(counts);
    const BG = ["#2E8B57", "#FF8C00", "#800080", "#0052cc", "#64748b"];

    if (this.categoryChartInstance) this.categoryChartInstance.destroy();
    this.categoryChartInstance = new Chart(canvas.getContext("2d"), {
      type: "doughnut",
      data: {
        labels,
        datasets: [{ data: chartData, backgroundColor: BG, borderWidth: 2, borderColor: "#fff" }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { position: "bottom" } },
      },
    });
  },

  // ── 3. Biểu đồ cột: Địa điểm theo tháng ──────────────────
  renderMonthlyChart: async function () {
    const supabase = window.DashboardApp.supabase;
    const canvas = document.getElementById("monthlyChart");
    if (!canvas) return;

    const { data, error } = await supabase
      .from("locations")
      .select("created_at");
    if (error || !data) return;

    const range = this.currentRange;
    let monthLabels = [];
    const monthsMap = {};

    if (range === "7" || range === "30") {
      // Hiển thị theo ngày
      const days = Number(range);
      for (let i = days - 1; i >= 0; i--) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        const key = `${d.getDate()}/${d.getMonth() + 1}`;
        monthLabels.push(key);
        monthsMap[key] = 0;
      }
      data.forEach((item) => {
        if (!item.created_at) return;
        const d = new Date(item.created_at);
        const key = `${d.getDate()}/${d.getMonth() + 1}`;
        if (monthsMap[key] !== undefined) monthsMap[key]++;
      });
    } else {
      // Hiển thị theo 6 tháng gần nhất
      const now = new Date();
      for (let i = 5; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const key = `${d.getMonth() + 1}/${d.getFullYear()}`;
        monthLabels.push(key);
        monthsMap[key] = 0;
      }
      data.forEach((item) => {
        if (!item.created_at) return;
        const d = new Date(item.created_at);
        const key = `${d.getMonth() + 1}/${d.getFullYear()}`;
        if (monthsMap[key] !== undefined) monthsMap[key]++;
      });
    }

    const counts = monthLabels.map((m) => monthsMap[m]);
    const displayLabels = range === "all"
      ? monthLabels.map((m) => `T${m}`)
      : monthLabels;

    if (this.monthlyChartInstance) this.monthlyChartInstance.destroy();
    this.monthlyChartInstance = new Chart(canvas.getContext("2d"), {
      type: "bar",
      data: {
        labels: displayLabels,
        datasets: [{
          label: "Địa điểm mới",
          data: counts,
          backgroundColor: "#0052cc",
          borderRadius: 6,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: { y: { beginAtZero: true, ticks: { precision: 0 } } },
        plugins: { legend: { display: false } },
      },
    });
  },

  // ── 4. Biểu đồ ngang: Top địa điểm (review + bookmark) ───
  renderTopLocationsChart: async function () {
    const supabase = window.DashboardApp.supabase;
    const canvas = document.getElementById("topLocChart");
    if (!canvas) return;

    const cutoff = this._cutoff();

    // Reviews theo location
    let rQ = supabase.from("reviews").select("location_id, created_at");
    if (cutoff) rQ = rQ.gte("created_at", cutoff.toISOString());
    const { data: revData } = await rQ;

    // Bookmarks theo location
    let bQ = supabase.from("user_bookmarks").select("location_id");
    const { data: bmData } = await bQ;

    // Locations để lấy tên
    const { data: locData } = await supabase
      .from("locations")
      .select("id, name")
      .eq("status", "active");

    if (!locData) return;

    const nameMap = {};
    locData.forEach((l) => (nameMap[l.id] = l.name));

    const revCounts = {};
    (revData || []).forEach((r) => {
      revCounts[r.location_id] = (revCounts[r.location_id] || 0) + 1;
    });
    const bmCounts = {};
    (bmData || []).forEach((b) => {
      bmCounts[b.location_id] = (bmCounts[b.location_id] || 0) + 1;
    });

    // Gộp điểm: 1 review = 1 điểm, 1 bookmark = 0.5 điểm
    const scores = {};
    Object.keys({ ...revCounts, ...bmCounts }).forEach((id) => {
      scores[id] = (revCounts[id] || 0) + (bmCounts[id] || 0) * 0.5;
    });

    const top = Object.entries(scores)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 7);

    const labels = top.map(([id]) =>
      (nameMap[id] || `#${id}`).slice(0, 20)
    );
    const revVals = top.map(([id]) => revCounts[id] || 0);
    const bmVals = top.map(([id]) => bmCounts[id] || 0);

    if (this.topChartInstance) this.topChartInstance.destroy();
    this.topChartInstance = new Chart(canvas.getContext("2d"), {
      type: "bar",
      data: {
        labels,
        datasets: [
          { label: "Đánh giá", data: revVals, backgroundColor: "#10b981", borderRadius: 4 },
          { label: "Bookmark", data: bmVals, backgroundColor: "#f59e0b", borderRadius: 4 },
        ],
      },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { position: "top" } },
        scales: {
          x: { beginAtZero: true, ticks: { precision: 0 }, stacked: false },
          y: { stacked: false },
        },
      },
    });
  },

  // ── 5. Biểu đồ tròn: Thường vs Sponsored ─────────────────
  renderSponsoredChart: async function () {
    const supabase = window.DashboardApp.supabase;
    const canvas = document.getElementById("sponsoredChart");
    if (!canvas) return;

    let q = supabase.from("locations").select("is_sponsored, created_at");
    const cutoff = this._cutoff();
    if (cutoff) q = q.gte("created_at", cutoff.toISOString());

    const { data, error } = await q;
    if (error || !data) return;

    const sponsored = data.filter((l) => l.is_sponsored).length;
    const normal = data.length - sponsored;

    if (this.sponsoredChartInstance) this.sponsoredChartInstance.destroy();
    this.sponsoredChartInstance = new Chart(canvas.getContext("2d"), {
      type: "doughnut",
      data: {
        labels: ["Địa điểm thường", "Sponsored ⭐"],
        datasets: [{
          data: [normal, sponsored],
          backgroundColor: ["#94a3b8", "#f59e0b"],
          borderWidth: 2,
          borderColor: "#fff",
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: "bottom" },
          tooltip: {
            callbacks: {
              label: (ctx) => {
                const total = ctx.dataset.data.reduce((a, b) => a + b, 0);
                const pct = total ? ((ctx.parsed / total) * 100).toFixed(1) : 0;
                return ` ${ctx.label}: ${ctx.parsed} (${pct}%)`;
              },
            },
          },
        },
      },
    });
  },
};
