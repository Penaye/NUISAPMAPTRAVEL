// ============================================================
// NUISAP MAP – SUPABASE EMAIL AUTH MODULE (auth.js)
// Hỗ trợ 3 luồng chính:
//   1. Đăng ký & Xác nhận email (Confirm Signup)
//   2. Quên mật khẩu & Đặt lại mật khẩu (PASSWORD_RECOVERY)
//   3. Xác minh lại danh tính bằng OTP 6 số (Reauthentication)
// ============================================================
(function () {
  "use strict";

  function getClient() {
    return window.supabaseClient || null;
  }

  const AUTH_RETURN_KEY = "nuisap_auth_return_url";

  function isAuthExemptPage() {
    const path = (window.location.pathname || "").toLowerCase();
    return /(^|\/)(auth|offline)(\.html)?$/i.test(path);
  }

  function hasCachedSupabaseSession() {
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && /^sb-.*-auth-token$/i.test(k)) {
          const raw = localStorage.getItem(k);
          if (raw && raw.includes("access_token")) return true;
        }
      }
    } catch (_) {}
    return false;
  }

  function getDefaultHomeUrl() {
    return new URL("about.html", window.location.href).href;
  }

  // Chỉ chấp nhận URL cùng origin, không trỏ ngược về auth.html; mặc định sau đăng nhập vào about.html (trừ link quét QR ?loc= / ?spec=)
  function sanitizeReturnUrl(rawUrl) {
    if (!rawUrl) return null;
    try {
      const parsed = new URL(String(rawUrl).trim(), window.location.href);
      if (parsed.origin !== window.location.origin) return null;
      if (/(^|\/)(auth|offline)(\.html)?$/i.test(parsed.pathname)) return null;
      ["code", "token_hash", "type", "error", "error_code", "error_description"].forEach((k) =>
        parsed.searchParams.delete(k),
      );
      if (
        parsed.hash &&
        /(access_token|refresh_token|error|type=signup|type=recovery|type=email)/i.test(
          parsed.hash,
        )
      ) {
        parsed.hash = "";
      }
      const isQrDeepLink =
        parsed.searchParams.has("loc") ||
        parsed.searchParams.has("spec") ||
        parsed.searchParams.has("zone");
      if (!isQrDeepLink) {
        return getDefaultHomeUrl();
      }
      return parsed.href;
    } catch (_) {
      return null;
    }
  }

  function rememberReturnUrl(candidateUrl) {
    const clean = sanitizeReturnUrl(candidateUrl);
    if (clean) {
      try {
        localStorage.setItem(AUTH_RETURN_KEY, clean);
      } catch (_) {}
      return clean;
    }
    return null;
  }

  function getReturnUrl() {
    let saved = null;
    try {
      saved = localStorage.getItem(AUTH_RETURN_KEY);
    } catch (_) {}
    return sanitizeReturnUrl(saved) || getDefaultHomeUrl();
  }

  function consumeReturnUrl() {
    const target = getReturnUrl();
    try {
      localStorage.removeItem(AUTH_RETURN_KEY);
    } catch (_) {}
    return target;
  }

  function captureReturnUrlOnAuthPage() {
    const searchParams = new URLSearchParams(window.location.search);
    const fromQuery =
      searchParams.get("redirect") ||
      searchParams.get("returnTo") ||
      searchParams.get("next");
    if (fromQuery && rememberReturnUrl(fromQuery)) {
      return getReturnUrl();
    }
    const existing = getReturnUrl();
    rememberReturnUrl(existing);
    return existing;
  }

  function notify(message, type = "info", duration = 4500) {
    if (window.Toast && typeof window.Toast.show === "function") {
      window.Toast.show(message, type, duration);
    }
  }

  // Parse tham số từ hash (#access_token=...&type=...) hoặc query (?mode=...)
  function parseInitialUrlAuthInfo() {
    const rawHash = (window.__INITIAL_AUTH_HASH__ || window.location.hash || "").replace(/^#/, "");
    const rawSearch = (window.__INITIAL_AUTH_SEARCH__ || window.location.search || "").replace(/^\?/, "");
    const hashParams = new URLSearchParams(rawHash);
    const searchParams = new URLSearchParams(rawSearch);

    const type = hashParams.get("type") || searchParams.get("type") || "";
    const mode = searchParams.get("mode") || hashParams.get("mode") || "";
    const errorCode = hashParams.get("error_code") || searchParams.get("error_code") || "";
    const errorDesc =
      hashParams.get("error_description") ||
      searchParams.get("error_description") ||
      hashParams.get("error") ||
      "";
    const hasAuthTokens =
      hashParams.has("access_token") ||
      hashParams.has("token_hash") ||
      searchParams.has("code") ||
      searchParams.has("token_hash");

    return {
      type,
      mode,
      errorCode,
      errorDesc,
      hasAuthTokens,
      isRecovery: type === "recovery" || mode === "recovery",
      isEmailConfirm:
        type === "signup" ||
        type === "email" ||
        type === "invite" ||
        type === "email_change",
    };
  }

  function cleanAuthUrlParams() {
    try {
      const url = new URL(window.location.href);
      [
        "code",
        "token_hash",
        "type",
        "mode",
        "error",
        "error_code",
        "error_description",
      ].forEach((k) => url.searchParams.delete(k));
      const cleanHash =
        url.hash &&
        /(access_token|refresh_token|error|type=signup|type=recovery|type=email)/i.test(url.hash)
          ? ""
          : url.hash;
      window.history.replaceState({}, document.title, url.pathname + url.search + cleanHash);
      window.__INITIAL_AUTH_HASH__ = "";
    } catch (_) {
      // Ignore history API errors
    }
  }

  // ============================================================
  // VIỆT HÓA THÔNG BÁO LỖI SUPABASE AUTH
  // ============================================================
  function translateError(error) {
    if (!error) return "Đã xảy ra lỗi không xác định. Vui lòng thử lại!";
    const raw = String(error.message || error.error_description || error || "").trim();
    const code = String(error.code || error.error_code || "").toLowerCase();
    const lower = raw.toLowerCase();
    const status = Number(error.status || 0);

    if (
      code === "invalid_credentials" ||
      lower.includes("invalid login credentials")
    ) {
      return "Email hoặc mật khẩu không chính xác!";
    }
    if (code === "email_not_confirmed" || lower.includes("email not confirmed")) {
      return "Tài khoản chưa được xác nhận email. Vui lòng kiểm tra hộp thư (kể cả mục Spam)!";
    }
    if (
      code === "user_already_exists" ||
      code === "email_exists" ||
      lower.includes("already registered") ||
      lower.includes("already been registered")
    ) {
      return "Email này đã được đăng ký tài khoản!";
    }
    if (
      code === "weak_password" ||
      lower.includes("password should be at least")
    ) {
      return "Mật khẩu phải có ít nhất 6 ký tự!";
    }
    if (
      code === "same_password" ||
      lower.includes("different from the old password")
    ) {
      return "Mật khẩu mới phải khác với mật khẩu hiện tại!";
    }
    if (
      status === 429 ||
      code.includes("rate_limit") ||
      code === "over_email_send_rate_limit" ||
      code === "over_request_rate_limit" ||
      lower.includes("rate limit") ||
      lower.includes("only request this after") ||
      lower.includes("too many requests")
    ) {
      return "Bạn đã gửi yêu cầu quá nhiều lần. Vui lòng đợi ít phút rồi thử lại!";
    }
    if (
      code === "otp_expired" ||
      code === "otp_disabled" ||
      code === "reauthentication_not_valid" ||
      lower.includes("invalid nonce") ||
      lower.includes("nonce") ||
      lower.includes("token has expired") ||
      lower.includes("invalid or has expired") ||
      lower.includes("expired")
    ) {
      return "Mã OTP hoặc liên kết xác thực không hợp lệ hoặc đã hết hạn. Vui lòng yêu cầu mã mới!";
    }
    if (
      status >= 500 ||
      lower.includes("error sending") ||
      lower.includes("unexpected_failure")
    ) {
      return "Máy chủ Supabase không gửi được email OTP (lỗi 500). Vui lòng kiểm tra cấu hình Custom SMTP hoặc mẫu Email Reauthentication trên Supabase Dashboard!";
    }
    if (
      code === "reauthentication_needed" ||
      lower.includes("reauthentication")
    ) {
      return "Vui lòng lấy và nhập mã OTP xác minh từ email trước khi đổi mật khẩu!";
    }
    if (
      code === "validation_failed" ||
      lower.includes("invalid format") ||
      lower.includes("unable to validate email")
    ) {
      return "Định dạng địa chỉ email không hợp lệ!";
    }
    if (
      code === "provider_disabled" ||
      lower.includes("provider is not enabled") ||
      lower.includes("unsupported provider")
    ) {
      return "Đăng nhập Google chưa được bật trên hệ thống (cần kích hoạt Google Provider trên Supabase).";
    }
    if (
      lower.includes("failed to fetch") ||
      lower.includes("networkerror") ||
      lower.includes("network request failed")
    ) {
      return "Không thể kết nối máy chủ. Vui lòng kiểm tra mạng Internet!";
    }
    return raw || "Thao tác xác thực thất bại. Vui lòng thử lại!";
  }

  function redirectToAuthGate() {
    if (isAuthExemptPage()) return;
    rememberReturnUrl(window.location.href);
    try {
      document.documentElement.style.visibility = "hidden";
    } catch (_) {}
    const authUrl = new URL("auth.html", window.location.href);
    const relTarget =
      window.location.pathname + window.location.search + window.location.hash;
    authUrl.searchParams.set("redirect", relTarget);
    window.location.replace(authUrl.href);
  }

  async function enforceMandatoryAuth() {
    if (isAuthExemptPage()) return true;

    const urlInfo = parseInitialUrlAuthInfo();
    const isAuthCallback =
      urlInfo.hasAuthTokens || urlInfo.isRecovery || urlInfo.isEmailConfirm;

    // Chặn ngay lập tức nếu không có token callback trên URL và không có phiên lưu trong máy
    if (!isAuthCallback && !hasCachedSupabaseSession()) {
      redirectToAuthGate();
      return false;
    }

    const db = getClient();
    if (!db) {
      if (!hasCachedSupabaseSession()) {
        redirectToAuthGate();
        return false;
      }
      return true;
    }

    // Tự động chuyển về trang đăng nhập ngay khi người dùng đăng xuất
    db.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") {
        redirectToAuthGate();
      }
    });

    try {
      const {
        data: { session },
      } = await db.auth.getSession();

      if (session) {
        document.documentElement.style.visibility = "";
        return true;
      }

      // Nếu đang quay về từ Google OAuth / link xác nhận email, chờ SDK đổi mã sang session
      if (isAuthCallback) {
        const resolvedSession = await new Promise((resolve) => {
          let settled = false;
          const timer = setTimeout(() => {
            if (!settled) {
              settled = true;
              sub?.subscription?.unsubscribe?.();
              resolve(null);
            }
          }, 3000);

          const { data: sub } = db.auth.onAuthStateChange((event, nextSession) => {
            if (
              nextSession &&
              (event === "SIGNED_IN" ||
                event === "INITIAL_SESSION" ||
                event === "PASSWORD_RECOVERY")
            ) {
              if (!settled) {
                settled = true;
                clearTimeout(timer);
                sub?.subscription?.unsubscribe?.();
                resolve(nextSession);
              }
            }
          });
        });

        if (resolvedSession) {
          document.documentElement.style.visibility = "";
          return true;
        }
      }

      // Giữ quyền xem ngoại tuyến nếu máy đang mất mạng nhưng vẫn còn phiên đã lưu trước đó
      if (navigator.onLine === false && hasCachedSupabaseSession()) {
        document.documentElement.style.visibility = "";
        return true;
      }

      redirectToAuthGate();
      return false;
    } catch (_) {
      if (navigator.onLine === false && hasCachedSupabaseSession()) {
        document.documentElement.style.visibility = "";
        return true;
      }
      redirectToAuthGate();
      return false;
    }
  }

  // ============================================================
  // PUBLIC SERVICE: window.AuthService
  // ============================================================
  const AuthService = {
    translateError,
    parseInitialUrlAuthInfo,
    cleanAuthUrlParams,
    rememberReturnUrl,
    getReturnUrl,
    consumeReturnUrl,
    enforceMandatoryAuth,

    async getSession() {
      const db = getClient();
      if (!db) throw new Error("Không tìm thấy cấu hình Supabase.");
      const { data, error } = await db.auth.getSession();
      if (error) throw error;
      return data.session;
    },

    // 1. ĐĂNG KÝ & XÁC NHẬN EMAIL (Confirm Signup)
    async signUp(email, password) {
      const db = getClient();
      if (!db) throw new Error("Không tìm thấy cấu hình Supabase.");
      const cleanEmail = String(email || "").trim();
      const fullName = cleanEmail.split("@")[0] || "Du khách";
      const redirectBackUrl = getReturnUrl();

      const { data, error } = await db.auth.signUp({
        email: cleanEmail,
        password,
        options: {
          emailRedirectTo: redirectBackUrl,
          data: { full_name: fullName },
        },
      });
      if (error) throw error;

      // Trường hợp Supabase bật chống dò email: trả về user với mảng identities rỗng nếu email đã tồn tại
      if (
        data?.user &&
        Array.isArray(data.user.identities) &&
        data.user.identities.length === 0
      ) {
        const dupErr = new Error("User already registered");
        dupErr.code = "user_already_exists";
        throw dupErr;
      }

      return {
        user: data.user,
        session: data.session,
        needsEmailConfirmation: !data.session,
      };
    },

    async resendSignupConfirmation(email) {
      const db = getClient();
      if (!db) throw new Error("Không tìm thấy cấu hình Supabase.");
      const { error } = await db.auth.resend({
        type: "signup",
        email: String(email || "").trim(),
        options: { emailRedirectTo: getReturnUrl() },
      });
      if (error) throw error;
      return true;
    },

    async signIn(email, password) {
      const db = getClient();
      if (!db) throw new Error("Không tìm thấy cấu hình Supabase.");
      const { data, error } = await db.auth.signInWithPassword({
        email: String(email || "").trim(),
        password,
      });
      if (error) throw error;
      return data;
    },

    // ĐĂNG NHẬP VỚI GOOGLE OAUTH
    async signInWithGoogle() {
      const db = getClient();
      if (!db) throw new Error("Không tìm thấy cấu hình Supabase.");
      const redirectBackUrl = getReturnUrl();
      const { data, error } = await db.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: redirectBackUrl,
          queryParams: {
            access_type: "offline",
            prompt: "select_account",
          },
        },
      });
      if (error) throw error;
      return data;
    },

    // 2. QUÊN MẬT KHẨU & ĐẶT LẠI MẬT KHẨU (Reset Password)
    async sendPasswordReset(email) {
      const db = getClient();
      if (!db) throw new Error("Không tìm thấy cấu hình Supabase.");
      const redirectUrl = new URL("auth.html?mode=recovery", window.location.href).href;
      const { data, error } = await db.auth.resetPasswordForEmail(
        String(email || "").trim(),
        { redirectTo: redirectUrl },
      );
      if (error) throw error;
      return data;
    },

    async updatePassword(newPassword) {
      const db = getClient();
      if (!db) throw new Error("Không tìm thấy cấu hình Supabase.");
      const { data, error } = await db.auth.updateUser({
        password: newPassword,
      });
      if (error) throw error;
      return data;
    },

    // 3. XÁC MINH LẠI DANH TÍNH BẰNG OTP (Reauthentication)
    async reauthenticate() {
      const db = getClient();
      if (!db) throw new Error("Không tìm thấy cấu hình Supabase.");
      if (typeof db.auth.reauthenticate !== "function") {
        throw new Error("Phiên bản Supabase SDK hiện tại không hỗ trợ reauthenticate().");
      }
      const { data, error } = await db.auth.reauthenticate();
      if (error) throw error;
      return data;
    },

    async updatePasswordWithOtp(newPassword, otpCode) {
      const db = getClient();
      if (!db) throw new Error("Không tìm thấy cấu hình Supabase.");
      const cleanOtp = String(otpCode || "").trim();
      const { data, error } = await db.auth.updateUser({
        password: newPassword,
        nonce: cleanOtp,
      });
      if (error) throw error;
      return data;
    },

    // Lắng nghe sự kiện xác thực toàn cục (dùng trên index.html & auth.html)
    initGlobalAuthListener({ onSessionConfirmed, onPasswordRecovery } = {}) {
      const db = getClient();
      if (!db) return null;

      const urlInfo = parseInitialUrlAuthInfo();
      let handledConfirmToast = false;
      let handledRecovery = false;

      // Nếu link email trả về lỗi (ví dụ hết hạn token)
      if (urlInfo.errorCode || urlInfo.errorDesc) {
        const msg = translateError({
          code: urlInfo.errorCode,
          message: urlInfo.errorDesc.replace(/\+/g, " "),
        });
        setTimeout(() => notify(msg, "error", 6500), 250);
        cleanAuthUrlParams();
      }

      const { data: sub } = db.auth.onAuthStateChange((event, session) => {
        if (event === "PASSWORD_RECOVERY" || (urlInfo.isRecovery && session)) {
          if (handledRecovery) return;
          handledRecovery = true;
          cleanAuthUrlParams();
          if (typeof onPasswordRecovery === "function") {
            onPasswordRecovery(session);
          } else if (!window.location.pathname.endsWith("auth.html")) {
            // Nếu link khôi phục mật khẩu rơi về trang chủ, nhớ trang gốc rồi chuyển sang form đặt mật khẩu mới
            rememberReturnUrl(window.location.href);
            window.location.href = new URL("auth.html?mode=recovery", window.location.href).href;
          }
          return;
        }

        if (
          (event === "SIGNED_IN" || event === "INITIAL_SESSION") &&
          session &&
          (urlInfo.isEmailConfirm || urlInfo.hasAuthTokens) &&
          !urlInfo.isRecovery
        ) {
          if (!handledConfirmToast) {
            handledConfirmToast = true;
            cleanAuthUrlParams();
            const isGoogle =
              session.user?.app_metadata?.provider === "google" ||
              (session.user?.app_metadata?.providers || []).includes("google");
            if (urlInfo.isEmailConfirm) {
              notify(
                "Xác thực email thành công! Tài khoản của bạn đã sẵn sàng.",
                "success",
                5500,
              );
            } else if (isGoogle) {
              notify("Đăng nhập với Google thành công! Chào mừng bạn.", "success", 4500);
            } else {
              notify("Đăng nhập thành công!", "success", 4000);
            }
          }
          // Tự động đồng bộ tên & ảnh đại diện từ Google sang bảng profiles nếu chưa có
          if (session.user?.user_metadata) {
            const meta = session.user.user_metadata;
            const gName = meta.full_name || meta.name || "";
            const gAvatar = meta.avatar_url || meta.picture || "";
            if (gName || gAvatar) {
              db.from("profiles")
                .select("full_name, avatar_url")
                .eq("id", session.user.id)
                .maybeSingle()
                .then(({ data: p }) => {
                  if (!p) return;
                  const patch = {};
                  if (!p.full_name && gName) patch.full_name = gName;
                  if (!p.avatar_url && gAvatar) patch.avatar_url = gAvatar;
                  if (Object.keys(patch).length > 0) {
                    db.from("profiles").update(patch).eq("id", session.user.id);
                  }
                })
                .catch(() => {});
            }
          }
          if (typeof onSessionConfirmed === "function") {
            onSessionConfirmed(session);
          }

          // Nếu Supabase OAuth / Email Confirm fallback redirect về trang chủ, tự động đưa người dùng tới trang đích (mặc định about.html)
          if (!/(^|\/)auth(\.html)?$/i.test(window.location.pathname)) {
            let savedRaw = null;
            try {
              savedRaw = localStorage.getItem(AUTH_RETURN_KEY);
            } catch (_) {}
            const savedTarget = sanitizeReturnUrl(savedRaw) || getDefaultHomeUrl();
            try {
              localStorage.removeItem(AUTH_RETURN_KEY);
            } catch (_) {}
            const curUrl = new URL(window.location.href);
            const dstUrl = new URL(savedTarget);
            const normPath = (p) =>
              p.replace(/\/$/, "/index").replace(/\.html$/i, "").toLowerCase();
            const isSamePage =
              normPath(curUrl.pathname) === normPath(dstUrl.pathname) &&
              curUrl.search === dstUrl.search;
            if (!isSamePage) {
              window.location.replace(savedTarget);
            }
          }
        } else if (event === "SIGNED_IN" && session && typeof onSessionConfirmed === "function") {
          onSessionConfirmed(session);
        }
      });

      return sub;
    },
  };

  window.AuthService = AuthService;

  // ============================================================
  // CONTROLLER GIAO DIỆN DÀNH RIÊNG CHO TRANG auth.html
  // ============================================================
  function initAuthPageController() {
    const submitBtn = document.getElementById("login-btn");
    const emailInput = document.getElementById("email-input");
    if (!submitBtn || !emailInput) return; // Không phải trang auth.html

    const db = getClient();
    if (!db) {
      notify("Không tìm thấy cấu hình Supabase (kiểm tra lại config.js).", "error", 0);
      return;
    }

    const passwordGroup = document.getElementById("password-group");
    const passwordLabel = document.getElementById("password-label");
    const passwordInput = document.getElementById("password-input");
    const confirmPasswordGroup = document.getElementById("confirm-password-group");
    const confirmPasswordInput = document.getElementById("confirm-password-input");
    const emailGroup = document.getElementById("email-group");
    const loginOptionsRow = document.getElementById("login-options-row");
    const forgotBtn = document.getElementById("forgot-password-btn");
    const authInfoBanner = document.getElementById("auth-info-banner");
    const resendConfirmBtn = document.getElementById("resend-confirm-btn");
    const socialSection = document.getElementById("social-auth-section");

    const btnText = submitBtn.querySelector(".btn-text");
    const btnLoader = submitBtn.querySelector(".btn-loader");
    const formTitle = document.querySelector(".form-header h2");
    const formSubtitle = document.querySelector(".form-header p");
    const toggleWrapper = document.getElementById("auth-toggle-row") || document.querySelector(".p");
    const toggleText = document.getElementById("auth-toggle-text");
    const toggleBtn = document.getElementById("auth-toggle-btn") || toggleWrapper?.querySelector(".span");
    const backToLoginRow = document.getElementById("back-to-login-row");
    const backToLoginBtn = document.getElementById("back-to-login-btn");

    // 4 chế độ: 'login' | 'signup' | 'forgot' | 'recovery'
    let currentMode = "login";
    let lastRegisteredEmail = "";

    function setLoading(isLoading) {
      submitBtn.disabled = isLoading;
      if (btnText) btnText.style.display = isLoading ? "none" : "inline";
      if (btnLoader) btnLoader.style.display = isLoading ? "inline-block" : "none";
    }

    function showBanner(html, tone = "info", showResend = false) {
      if (!authInfoBanner) return;
      if (!html) {
        authInfoBanner.style.display = "none";
        if (resendConfirmBtn) resendConfirmBtn.style.display = "none";
        return;
      }
      authInfoBanner.className = `auth-info-banner ${tone}`;
      authInfoBanner.querySelector(".banner-text").textContent = html;
      authInfoBanner.style.display = "flex";
      if (resendConfirmBtn) {
        resendConfirmBtn.style.display = showResend ? "inline-flex" : "none";
      }
    }

    function setMode(mode) {
      currentMode = mode;
      showBanner("");

      if (mode === "login") {
        formTitle.textContent = "Chào mừng trở lại! 👋";
        formSubtitle.textContent = "Vui lòng đăng nhập để truy cập hệ thống NUISAPMAPTRAVEL";
        btnText.textContent = "Đăng nhập ngay";
        if (emailGroup) emailGroup.style.display = "block";
        if (passwordGroup) passwordGroup.style.display = "block";
        if (passwordLabel) passwordLabel.textContent = "Mật khẩu";
        if (passwordInput) {
          passwordInput.placeholder = "Nhập mật khẩu";
          passwordInput.autocomplete = "current-password";
        }
        if (confirmPasswordGroup) confirmPasswordGroup.style.display = "none";
        if (loginOptionsRow) loginOptionsRow.style.display = "flex";
        if (toggleWrapper) toggleWrapper.style.display = "block";
        if (toggleText) toggleText.textContent = "Chưa có tài khoản? ";
        if (toggleBtn) toggleBtn.textContent = "Đăng ký";
        if (backToLoginRow) backToLoginRow.style.display = "none";
        if (socialSection) socialSection.style.display = "block";
      } else if (mode === "signup") {
        formTitle.textContent = "Tạo tài khoản mới 🚀";
        formSubtitle.textContent = "Đăng ký bằng email để nhận liên kết kích hoạt tài khoản";
        btnText.textContent = "Đăng ký tài khoản";
        if (emailGroup) emailGroup.style.display = "block";
        if (passwordGroup) passwordGroup.style.display = "block";
        if (passwordLabel) passwordLabel.textContent = "Mật khẩu (tối thiểu 6 ký tự)";
        if (passwordInput) {
          passwordInput.placeholder = "Tạo mật khẩu mới";
          passwordInput.autocomplete = "new-password";
        }
        if (confirmPasswordGroup) confirmPasswordGroup.style.display = "block";
        if (loginOptionsRow) loginOptionsRow.style.display = "none";
        if (toggleWrapper) toggleWrapper.style.display = "block";
        if (toggleText) toggleText.textContent = "Đã có tài khoản? ";
        if (toggleBtn) toggleBtn.textContent = "Đăng nhập";
        if (backToLoginRow) backToLoginRow.style.display = "none";
        if (socialSection) socialSection.style.display = "block";
      } else if (mode === "forgot") {
        formTitle.textContent = "Quên mật khẩu? 🔑";
        formSubtitle.textContent = "Nhập email đã đăng ký, chúng tôi sẽ gửi liên kết đặt lại mật khẩu";
        btnText.textContent = "Gửi liên kết khôi phục";
        if (emailGroup) emailGroup.style.display = "block";
        if (passwordGroup) passwordGroup.style.display = "none";
        if (confirmPasswordGroup) confirmPasswordGroup.style.display = "none";
        if (loginOptionsRow) loginOptionsRow.style.display = "none";
        if (toggleWrapper) toggleWrapper.style.display = "none";
        if (backToLoginRow) backToLoginRow.style.display = "block";
        if (socialSection) socialSection.style.display = "none";
      } else if (mode === "recovery") {
        formTitle.textContent = "Đặt lại mật khẩu mới 🔒";
        formSubtitle.textContent = "Nhập mật khẩu mới cho tài khoản của bạn";
        btnText.textContent = "Cập nhật mật khẩu mới";
        if (emailGroup) emailGroup.style.display = "none";
        if (passwordGroup) passwordGroup.style.display = "block";
        if (passwordLabel) passwordLabel.textContent = "Mật khẩu mới";
        if (passwordInput) {
          passwordInput.value = "";
          passwordInput.placeholder = "Nhập mật khẩu mới (ít nhất 6 ký tự)";
          passwordInput.autocomplete = "new-password";
        }
        if (confirmPasswordGroup) confirmPasswordGroup.style.display = "block";
        if (confirmPasswordInput) confirmPasswordInput.value = "";
        if (loginOptionsRow) loginOptionsRow.style.display = "none";
        if (toggleWrapper) toggleWrapper.style.display = "none";
        if (backToLoginRow) backToLoginRow.style.display = "block";
        if (socialSection) socialSection.style.display = "none";
        showBanner(
          "Phiên khôi phục hợp lệ. Vui lòng đặt mật khẩu mới bên dưới.",
          "success",
        );
      }
    }

    // Ghi nhớ trang gốc người dùng đang đứng trước khi vào auth.html
    captureReturnUrlOnAuthPage();

    const urlInfo = parseInitialUrlAuthInfo();
    if (urlInfo.isRecovery) {
      setMode("recovery");
    } else if (urlInfo.mode === "signup") {
      setMode("signup");
    } else if (urlInfo.mode === "forgot") {
      setMode("forgot");
    } else {
      setMode("login");
    }

    // Lắng nghe PASSWORD_RECOVERY và xác nhận email
    AuthService.initGlobalAuthListener({
      onPasswordRecovery() {
        setMode("recovery");
        notify("Đã xác nhận liên kết khôi phục. Mời bạn nhập mật khẩu mới!", "info");
      },
      onSessionConfirmed() {
        if (currentMode !== "recovery" && !urlInfo.isRecovery) {
          setTimeout(() => {
            window.location.href = consumeReturnUrl();
          }, 1100);
        }
      },
    });

    // Kiểm tra phiên đăng nhập sẵn có (KHÔNG tự chuyển trang nếu đang ở luồng đặt lại mật khẩu)
    (async () => {
      try {
        const session = await AuthService.getSession();
        if (session && !urlInfo.isRecovery && currentMode !== "recovery") {
          const targetUrl = consumeReturnUrl();
          if (urlInfo.isEmailConfirm) {
            cleanAuthUrlParams();
            notify("Xác thực email thành công! Đang chuyển tới trang giới thiệu...", "success");
            setTimeout(() => {
              window.location.href = targetUrl;
            }, 1100);
          } else {
            window.location.href = targetUrl;
          }
        }
      } catch (_) {
        // Ignore initial session check error
      }
    })();

    // Sự kiện chuyển đổi chế độ
    toggleBtn?.addEventListener("click", () => {
      setMode(currentMode === "login" ? "signup" : "login");
    });

    forgotBtn?.addEventListener("click", () => {
      setMode("forgot");
      emailInput.focus();
    });

    backToLoginBtn?.addEventListener("click", async () => {
      if (currentMode === "recovery") {
        await db.auth.signOut().catch(() => {});
        cleanAuthUrlParams();
      }
      setMode("login");
    });

    // Nút gửi lại email xác nhận đăng ký
    resendConfirmBtn?.addEventListener("click", async () => {
      const targetEmail = lastRegisteredEmail || emailInput.value.trim();
      if (!targetEmail) {
        notify("Vui lòng nhập địa chỉ email cần gửi lại xác nhận!", "warning");
        return;
      }
      resendConfirmBtn.disabled = true;
      const oldText = resendConfirmBtn.textContent;
      resendConfirmBtn.textContent = "Đang gửi...";
      try {
        await AuthService.resendSignupConfirmation(targetEmail);
        notify("Đã gửi lại email xác nhận! Hãy kiểm tra hộp thư của bạn.", "success");
      } catch (err) {
        notify(translateError(err), "error");
      } finally {
        resendConfirmBtn.disabled = false;
        resendConfirmBtn.textContent = oldText;
      }
    });

    // Xử lý Submit chính theo từng chế độ
    submitBtn.addEventListener("click", async (e) => {
      e.preventDefault();
      const email = emailInput.value.trim();
      const password = passwordInput ? passwordInput.value : "";
      const confirmPw = confirmPasswordInput ? confirmPasswordInput.value : "";

      if (currentMode === "login") {
        if (!email || !password) {
          notify("Vui lòng nhập đầy đủ Email và Mật khẩu!", "warning");
          return;
        }
        setLoading(true);
        try {
          await AuthService.signIn(email, password);
          notify("Đăng nhập thành công! Đang chuyển tới trang giới thiệu...", "success", 2200);
          setTimeout(() => {
            window.location.href = consumeReturnUrl();
          }, 900);
        } catch (err) {
          const msg = translateError(err);
          notify(msg, "error");
          if (String(err?.message || "").toLowerCase().includes("email not confirmed")) {
            lastRegisteredEmail = email;
            showBanner(
              `Tài khoản ${email} chưa được kích hoạt qua email.`,
              "warning",
              true,
            );
          }
        } finally {
          setLoading(false);
        }
      } else if (currentMode === "signup") {
        if (!email || !password) {
          notify("Vui lòng nhập đầy đủ Email và Mật khẩu!", "warning");
          return;
        }
        if (password.length < 6) {
          notify("Mật khẩu phải có ít nhất 6 ký tự!", "warning");
          return;
        }
        if (confirmPasswordInput && password !== confirmPw) {
          notify("Mật khẩu xác nhận không khớp!", "warning");
          return;
        }

        setLoading(true);
        try {
          const res = await AuthService.signUp(email, password);
          lastRegisteredEmail = email;

          if (res.needsEmailConfirmation) {
            notify(
              "Đăng ký thành công! Vui lòng kiểm tra hộp thư email để xác nhận tài khoản.",
              "success",
              6500,
            );
            setMode("login");
            emailInput.value = email;
            if (passwordInput) passwordInput.value = "";
            showBanner(
              `Đã gửi email xác nhận tới ${email}. Hãy bấm vào liên kết trong hộp thư (kiểm tra cả mục Spam/Quảng cáo) để kích hoạt tài khoản.`,
              "success",
              true,
            );
          } else {
            notify("Đăng ký thành công! Đang chuyển tới trang giới thiệu...", "success", 2500);
            setTimeout(() => {
              window.location.href = consumeReturnUrl();
            }, 1000);
          }
        } catch (err) {
          notify(translateError(err), "error");
        } finally {
          setLoading(false);
        }
      } else if (currentMode === "forgot") {
        if (!email) {
          notify("Vui lòng nhập địa chỉ Email đã đăng ký!", "warning");
          emailInput.focus();
          return;
        }
        setLoading(true);
        try {
          await AuthService.sendPasswordReset(email);
          notify(
            "Đã gửi liên kết đặt lại mật khẩu! Vui lòng kiểm tra hộp thư email của bạn.",
            "success",
            6000,
          );
          showBanner(
            `Liên kết khôi phục mật khẩu đã được gửi tới ${email}. Bấm vào liên kết trong email để mở trang đặt mật khẩu mới.`,
            "success",
          );
        } catch (err) {
          notify(translateError(err), "error");
        } finally {
          setLoading(false);
        }
      } else if (currentMode === "recovery") {
        if (!password || password.length < 6) {
          notify("Vui lòng nhập mật khẩu mới tối thiểu 6 ký tự!", "warning");
          return;
        }
        if (confirmPasswordInput && password !== confirmPw) {
          notify("Mật khẩu xác nhận không khớp!", "warning");
          return;
        }

        setLoading(true);
        try {
          const session = await AuthService.getSession();
          if (!session) {
            notify(
              "Phiên đặt lại mật khẩu đã hết hạn. Vui lòng yêu cầu gửi lại liên kết mới!",
              "error",
            );
            setMode("forgot");
            return;
          }
          await AuthService.updatePassword(password);
          cleanAuthUrlParams();
          notify("Đặt lại mật khẩu mới thành công! Đang chuyển tới trang giới thiệu...", "success", 3500);
          setTimeout(() => {
            window.location.href = consumeReturnUrl();
          }, 1200);
        } catch (err) {
          notify(translateError(err), "error");
        } finally {
          setLoading(false);
        }
      }
    });

    // Nhấn Enter để submit thuận tiện
    [emailInput, passwordInput, confirmPasswordInput].forEach((inp) => {
      inp?.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          submitBtn.click();
        }
      });
    });

    // Nút Tiếp tục với Google (OAuth)
    const googleBtn =
      document.getElementById("google-oauth-btn") ||
      document.querySelector(".btn.google");
    googleBtn?.addEventListener("click", async () => {
      const gText = googleBtn.querySelector(".google-btn-text");
      const gLoader = googleBtn.querySelector(".btn-loader-dark");
      googleBtn.disabled = true;
      if (gText) gText.textContent = "Đang chuyển sang Google...";
      if (gLoader) gLoader.style.display = "inline-block";

      try {
        await AuthService.signInWithGoogle();
      } catch (err) {
        notify(translateError(err), "error", 5500);
        googleBtn.disabled = false;
        if (gText) gText.textContent = "Tiếp tục với Google";
        if (gLoader) gLoader.style.display = "none";
      }
    });
  }

  // Bắt buộc đăng nhập ngay khi vào mọi trang (trừ auth.html & offline.html)
  enforceMandatoryAuth();

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initAuthPageController);
  } else {
    initAuthPageController();
  }
})();
