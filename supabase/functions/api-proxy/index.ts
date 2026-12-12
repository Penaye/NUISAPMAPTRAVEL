// ============================================================
// SUPABASE EDGE FUNCTION: api-proxy
// File: supabase/functions/api-proxy/index.ts
// Chuyển toàn bộ lời gọi dịch vụ ngoài (OSRM, Nominatim, VietQR)
// và thông tin tài khoản ngân hàng về phía Backend (Supabase Secrets).
// ============================================================

// deno-lint-ignore no-explicit-any
const denoRuntime = (globalThis as any).Deno;

// Giới hạn tần suất theo IP trong Deno Isolate (chống spam dịch vụ proxy)
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(req: Request, action: string): boolean {
  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("cf-connecting-ip") ||
    "unknown";
  const key = `${ip}:${action}`;
  const now = Date.now();
  const limit = action === "vietqr" ? 15 : 40;
  const windowMs = 60_000;

  const entry = rateBuckets.get(key);
  if (!entry || now > entry.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= limit) return false;
  entry.count += 1;
  return true;
}

function isAllowedOrigin(origin: string | null): boolean {
  if (!origin) return true;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) return true;

  const envOrigins = String(denoRuntime?.env?.get("ALLOWED_ORIGINS") || "")
    .split(",")
    .map((s: string) => s.trim())
    .filter(Boolean);

  if (envOrigins.length === 0) return true;
  return envOrigins.includes(origin);
}

function corsHeaders(origin: string | null): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": origin || "*",
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  };
}

function jsonResponse(
  body: unknown,
  status: number,
  origin: string | null,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders(origin),
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

async function handleRoute(
  payload: Record<string, unknown>,
  origin: string | null,
): Promise<Response> {
  const mode = payload.mode === "walking" ? "foot" : "driving";
  const coords = Array.isArray(payload.coords) ? payload.coords : [];

  if (coords.length < 2 || coords.length > 25) {
    return jsonResponse({ error: "Invalid coordinates count" }, 400, origin);
  }

  const validPairs: string[] = [];
  for (const c of coords) {
    if (!Array.isArray(c) || c.length < 2) {
      return jsonResponse({ error: "Invalid coordinate pair" }, 400, origin);
    }
    const lng = Number(c[0]);
    const lat = Number(c[1]);
    if (
      !Number.isFinite(lng) ||
      !Number.isFinite(lat) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      return jsonResponse({ error: "Coordinate out of range" }, 400, origin);
    }
    validPairs.push(`${lng},${lat}`);
  }

  const url = `https://router.project-osrm.org/route/v1/${mode}/${validPairs.join(";")}?geometries=geojson&overview=full`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);

  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      return jsonResponse(
        { error: "Routing service unavailable" },
        502,
        origin,
      );
    }
    const data = await res.json();
    return jsonResponse({ routes: data.routes || [] }, 200, origin);
  } catch {
    return jsonResponse({ error: "Routing request failed" }, 502, origin);
  } finally {
    clearTimeout(timer);
  }
}

async function handleReverseGeocode(
  payload: Record<string, unknown>,
  origin: string | null,
): Promise<Response> {
  const lat = Number(payload.lat);
  const lng = Number(payload.lng);
  const lang =
    typeof payload.lang === "string" ? payload.lang.slice(0, 10) : "vi";

  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return jsonResponse({ error: "Invalid lat/lng" }, 400, origin);
  }

  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
    String(lat),
  )}&lon=${encodeURIComponent(String(lng))}&accept-language=${encodeURIComponent(lang)}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "TravelMapBackendProxy/1.0",
      },
    });
    if (!res.ok) {
      return jsonResponse({ display_name: "" }, 200, origin);
    }
    const data = await res.json();
    return jsonResponse(
      { display_name: data?.display_name || "" },
      200,
      origin,
    );
  } catch {
    return jsonResponse({ display_name: "" }, 200, origin);
  } finally {
    clearTimeout(timer);
  }
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function handleVietQr(
  payload: Record<string, unknown>,
  origin: string | null,
): Promise<Response> {
  const bankId = String(denoRuntime?.env?.get("VIETQR_BANK_ID") || "").trim();
  const bankName = String(
    denoRuntime?.env?.get("VIETQR_BANK_NAME") || bankId,
  ).trim();
  const accountNo = String(
    denoRuntime?.env?.get("VIETQR_ACCOUNT_NO") || "",
  ).trim();
  const accountName = String(
    denoRuntime?.env?.get("VIETQR_ACCOUNT_NAME") || "",
  ).trim();
  const template = String(
    denoRuntime?.env?.get("VIETQR_TEMPLATE") || "compact2",
  ).trim();

  if (!bankId || !accountNo) {
    return jsonResponse(
      {
        error:
          "Chưa cấu hình VIETQR_BANK_ID / VIETQR_ACCOUNT_NO trên Supabase Secrets.",
      },
      503,
      origin,
    );
  }

  const amount = Math.max(0, Math.round(Number(payload.amount) || 0));
  const transferContent = String(payload.transferContent || "").slice(0, 80);

  const qrUrl =
    `https://img.vietqr.io/image/${encodeURIComponent(bankId)}-${encodeURIComponent(accountNo)}-${encodeURIComponent(template)}.png` +
    `?amount=${amount}&addInfo=${encodeURIComponent(transferContent)}&accountName=${encodeURIComponent(accountName)}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);

  try {
    const res = await fetch(qrUrl, { signal: controller.signal });
    if (!res.ok) {
      return jsonResponse({ error: "Không thể tạo ảnh VietQR" }, 502, origin);
    }
    const contentType = res.headers.get("content-type") || "image/png";
    const buf = new Uint8Array(await res.arrayBuffer());
    const qrDataUrl = `data:${contentType};base64,${uint8ToBase64(buf)}`;

    return jsonResponse(
      {
        bankId,
        bankName,
        accountNo,
        accountName,
        qrDataUrl,
      },
      200,
      origin,
    );
  } catch {
    return jsonResponse({ error: "Lỗi kết nối dịch vụ VietQR" }, 502, origin);
  } finally {
    clearTimeout(timer);
  }
}

denoRuntime.serve(async (req: Request) => {
  const origin = req.headers.get("origin");

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders(origin) });
  }

  if (!isAllowedOrigin(origin)) {
    return jsonResponse({ error: "Origin not allowed" }, 403, origin);
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405, origin);
  }

  try {
    const payload = (await req.json()) as Record<string, unknown>;
    const action = String(payload?.action || "");

    if (!checkRateLimit(req, action)) {
      return jsonResponse(
        { error: "Quá nhiều yêu cầu, vui lòng thử lại sau 1 phút." },
        429,
        origin,
      );
    }

    if (action === "route") {
      return await handleRoute(payload, origin);
    }
    if (action === "reverse-geocode") {
      return await handleReverseGeocode(payload, origin);
    }
    if (action === "vietqr") {
      return await handleVietQr(payload, origin);
    }

    return jsonResponse({ error: "Unknown action" }, 400, origin);
  } catch {
    return jsonResponse({ error: "Invalid JSON payload" }, 400, origin);
  }
});
