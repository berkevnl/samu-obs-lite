const WORKER_BASE_URL = "https://samu-obs-lite-proxy.berkevnl.workers.dev";
const OBS_ORIGIN = "https://obs.samsun.edu.tr";
const LOGIN_PATH = "/oibs/std/login.aspx";
const CAPTCHA_PATH = "/oibs/captcha/CaptchaImg.aspx";

const STORAGE_KEYS = {
  cookies: "obs_cookies",
  lastUrl: "obs_last_url",
};

const els = {
  loginSection: document.getElementById("login-section"),
  sessionSection: document.getElementById("session-section"),
  logoutBtn: document.getElementById("logout-btn"),
  loginForm: document.getElementById("login-form"),
  loginError: document.getElementById("login-error"),
  loginSubmitBtn: document.getElementById("login-submit-btn"),
  username: document.getElementById("username"),
  password: document.getElementById("password"),
  captchaImg: document.getElementById("captcha-img"),
  captchaCode: document.getElementById("captcha-code"),
  refreshCaptchaBtn: document.getElementById("refresh-captcha-btn"),
  sessionUrl: document.getElementById("session-url"),
  discoveredLinks: document.getElementById("discovered-links"),
  fetchPathForm: document.getElementById("fetch-path-form"),
  manualPath: document.getElementById("manual-path"),
  fetchedMeta: document.getElementById("fetched-meta"),
  rawHtmlPreview: document.getElementById("raw-html-preview"),
  copyHtmlBtn: document.getElementById("copy-html-btn"),
};

let loginHiddenTokens = {
  viewState: "",
  viewStateGenerator: "",
  requestVerificationToken: "",
};
let captchaObjectUrl = null;
let lastFetchedHtml = "";

function getStoredCookies() {
  return sessionStorage.getItem(STORAGE_KEYS.cookies) || "";
}

function setStoredCookies(cookieStr) {
  if (cookieStr) {
    sessionStorage.setItem(STORAGE_KEYS.cookies, cookieStr);
  }
}

function clearSession() {
  sessionStorage.removeItem(STORAGE_KEYS.cookies);
  sessionStorage.removeItem(STORAGE_KEYS.lastUrl);
  lastFetchedHtml = "";
}

function showError(message) {
  els.loginError.textContent = message;
  els.loginError.classList.remove("hidden");
}

function clearError() {
  els.loginError.textContent = "";
  els.loginError.classList.add("hidden");
}

function setLoading(isLoading, label = "Giriş Yap") {
  els.loginSubmitBtn.disabled = isLoading;
  els.loginSubmitBtn.textContent = isLoading ? "İşleniyor..." : label;
}

async function obsFetch(path, { method = "GET", body = null, headers = {}, refererPath = LOGIN_PATH } = {}) {
  const reqHeaders = new Headers(headers);
  const cookies = getStoredCookies();
  if (cookies) {
    reqHeaders.set("X-OBS-Cookie", cookies);
  }
  reqHeaders.set("X-OBS-Referer", `${OBS_ORIGIN}${refererPath}`);

  const response = await fetch(`${WORKER_BASE_URL}${path}`, {
    method,
    headers: reqHeaders,
    body,
  });

  const updatedCookies = response.headers.get("X-OBS-Set-Cookie");
  if (updatedCookies) {
    setStoredCookies(updatedCookies);
  }

  const finalUrl = response.headers.get("X-OBS-Final-Url") || path;
  return { response, finalUrl };
}

function parseHtml(htmlText) {
  return new DOMParser().parseFromString(htmlText, "text/html");
}

function extractHiddenTokens(doc) {
  const getVal = (selector) => doc.querySelector(selector)?.value || "";
  return {
    viewState: getVal('input[name="__VIEWSTATE"]'),
    viewStateGenerator: getVal('input[name="__VIEWSTATEGENERATOR"]'),
    requestVerificationToken: getVal('input[name="__RequestVerificationToken"]'),
  };
}

function isLoginPage(doc, finalUrl) {
  return (
    finalUrl.toLowerCase().includes("/login.aspx") ||
    Boolean(doc.querySelector("#txtParamT01") && doc.querySelector("#txtSecCode"))
  );
}

async function loadCaptchaImage() {
  const { response } = await obsFetch(`${CAPTCHA_PATH}?t=${Date.now()}`, {
    method: "GET",
    refererPath: LOGIN_PATH,
  });

  if (!response.ok) {
    throw new Error(`Güvenlik kodu yüklenemedi (HTTP ${response.status}).`);
  }

  const blob = await response.blob();
  if (captchaObjectUrl) {
    URL.revokeObjectURL(captchaObjectUrl);
  }
  captchaObjectUrl = URL.createObjectURL(blob);
  els.captchaImg.src = captchaObjectUrl;
}

async function initLoginPage() {
  clearError();
  els.loginSection.classList.remove("hidden");
  els.sessionSection.classList.add("hidden");
  els.logoutBtn.classList.add("hidden");

  try {
    const { response } = await obsFetch(LOGIN_PATH, { method: "GET" });
    if (!response.ok) {
      throw new Error(`OBS giriş sayfası alınamadı (HTTP ${response.status}).`);
    }
    const html = await response.text();
    const doc = parseHtml(html);
    loginHiddenTokens = extractHiddenTokens(doc);
    await loadCaptchaImage();
  } catch (err) {
    showError(err.message || "OBS bağlantısı başlatılamadı.");
  }
}

function extractNavigationTargets(doc, basePath) {
  const targets = [];
  const seen = new Set();

  const addTarget = (label, path) => {
    if (!path || path.startsWith("javascript:") || path === "#") return;
    let normalized = path;
    try {
      const resolved = new URL(path, `${OBS_ORIGIN}${basePath}`);
      if (resolved.origin !== OBS_ORIGIN) return;
      normalized = resolved.pathname + resolved.search;
    } catch {
      return;
    }
    if (seen.has(normalized)) return;
    seen.add(normalized);
    targets.push({ label: label || normalized, path: normalized });
  };

  for (const frame of doc.querySelectorAll("iframe[src]")) {
    addTarget(`iframe: ${frame.id || "içerik"}`, frame.getAttribute("src"));
  }

  for (const link of doc.querySelectorAll("a[href]")) {
    const text = link.textContent.replace(/\s+/g, " ").trim();
    const href = link.getAttribute("href");
    addTarget(text, href);
  }

  for (const el of doc.querySelectorAll("[onclick]")) {
    const onclick = el.getAttribute("onclick") || "";
    const match = onclick.match(/['"]([^'"]*\.aspx[^'"]*)['"]/i);
    if (match) {
      const text = el.textContent.replace(/\s+/g, " ").trim();
      addTarget(text, match[1]);
    }
  }

  return targets;
}

function renderFetchedPage(html, finalUrl) {
  lastFetchedHtml = html;
  const doc = parseHtml(html);
  els.sessionUrl.textContent = finalUrl;

  const tables = doc.querySelectorAll("table").length;
  els.fetchedMeta.textContent = `Yol: ${finalUrl} | Boyut: ${html.length} karakter | Tablo sayısı: ${tables}`;
  els.rawHtmlPreview.textContent = html;

  const targets = extractNavigationTargets(doc, finalUrl);
  els.discoveredLinks.innerHTML = "";

  if (targets.length === 0) {
    const li = document.createElement("li");
    li.className = "text-xs text-slate-500";
    li.textContent = "Sayfada ek .aspx/iframe bağlantısı bulunamadı.";
    els.discoveredLinks.appendChild(li);
    return;
  }

  for (const item of targets) {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className =
      "w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-left text-xs hover:border-slate-400 hover:bg-slate-100";
    btn.innerHTML = `<div class="font-medium text-slate-800 truncate"></div><div class="font-mono text-[11px] text-slate-500 truncate"></div>`;
    btn.children[0].textContent = item.label;
    btn.children[1].textContent = item.path;
    btn.addEventListener("click", () => loadAuthenticatedPage(item.path, finalUrl));
    li.appendChild(btn);
    els.discoveredLinks.appendChild(li);
  }
}

async function loadAuthenticatedPage(path, refererPath = LOGIN_PATH) {
  try {
    const { response, finalUrl } = await obsFetch(path, {
      method: "GET",
      refererPath,
    });
    const html = await response.text();
    const doc = parseHtml(html);

    if (isLoginPage(doc, finalUrl)) {
      clearSession();
      await initLoginPage();
      showError("Oturum süresi doldu, lütfen tekrar giriş yapın.");
      return;
    }

    sessionStorage.setItem(STORAGE_KEYS.lastUrl, finalUrl);
    els.loginSection.classList.add("hidden");
    els.sessionSection.classList.remove("hidden");
    els.logoutBtn.classList.remove("hidden");
    renderFetchedPage(html, finalUrl);
  } catch (err) {
    els.fetchedMeta.textContent = `Hata: ${err.message}`;
  }
}

els.loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  clearError();

  const username = els.username.value.trim();
  const password = els.password.value;
  const secCode = els.captchaCode.value.trim();

  if (!username || !password || !secCode) {
    showError("Lütfen tüm alanları doldurun.");
    return;
  }

  setLoading(true);
  try {
    const formData = new URLSearchParams({
      __EVENTTARGET: "btnLogin",
      __EVENTARGUMENT: "",
      __VIEWSTATE: loginHiddenTokens.viewState,
      __VIEWSTATEGENERATOR: loginHiddenTokens.viewStateGenerator,
      __RequestVerificationToken: loginHiddenTokens.requestVerificationToken,
      txtParamT01: username,
      txtParamT02: password,
      txtParamT1: password,
      txtSecCode: secCode,
      txt_scrWidth: String(window.screen?.width || 1920),
      txt_scrHeight: String(window.screen?.height || 1080),
    });

    const { response, finalUrl } = await obsFetch(LOGIN_PATH, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formData.toString(),
      refererPath: LOGIN_PATH,
    });

    const html = await response.text();
    const doc = parseHtml(html);

    if (isLoginPage(doc, finalUrl)) {
      const obsErr = doc.querySelector("#lblSonuclar")?.textContent?.trim();
      loginHiddenTokens = extractHiddenTokens(doc);
      els.captchaCode.value = "";
      await loadCaptchaImage();
      showError(obsErr || "Giriş başarısız. Kullanıcı adı, şifre veya güvenlik kodunu kontrol edin.");
      return;
    }

    els.password.value = "";
    els.captchaCode.value = "";
    sessionStorage.setItem(STORAGE_KEYS.lastUrl, finalUrl);
    els.loginSection.classList.add("hidden");
    els.sessionSection.classList.remove("hidden");
    els.logoutBtn.classList.remove("hidden");
    renderFetchedPage(html, finalUrl);
  } catch (err) {
    showError(err.message || "Giriş isteği sırasında hata oluştu.");
  } finally {
    setLoading(false);
  }
});

els.refreshCaptchaBtn.addEventListener("click", async () => {
  clearError();
  try {
    await initLoginPage();
  } catch (err) {
    showError(err.message);
  }
});

els.logoutBtn.addEventListener("click", async () => {
  clearSession();
  await initLoginPage();
});

els.fetchPathForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const path = els.manualPath.value.trim();
  if (!path) return;
  const normalized = path.startsWith("/") ? path : `/${path}`;
  await loadAuthenticatedPage(normalized, sessionStorage.getItem(STORAGE_KEYS.lastUrl) || LOGIN_PATH);
});

els.copyHtmlBtn.addEventListener("click", async () => {
  if (!lastFetchedHtml) return;
  await navigator.clipboard.writeText(lastFetchedHtml);
  const prev = els.copyHtmlBtn.textContent;
  els.copyHtmlBtn.textContent = "Kopyalandı";
  setTimeout(() => {
    els.copyHtmlBtn.textContent = prev;
  }, 1500);
});

async function bootstrap() {
  const existingCookies = getStoredCookies();
  const lastUrl = sessionStorage.getItem(STORAGE_KEYS.lastUrl);

  if (existingCookies && lastUrl) {
    await loadAuthenticatedPage(lastUrl, LOGIN_PATH);
  } else {
    clearSession();
    await initLoginPage();
  }
}

bootstrap();
