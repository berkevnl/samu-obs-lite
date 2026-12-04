import { parseGradesHtml } from "./parser.js";

const WORKER_BASE_URL = "https://samu-obs-lite-proxy.berkevnl.workers.dev";
const OBS_ORIGIN = "https://obs.samsun.edu.tr";
const LOGIN_PATH = "/oibs/std/login.aspx";
const CAPTCHA_PATH = "/oibs/captcha/CaptchaImg.aspx";
const GRADES_PATH = "/oibs/std/not_listesi_op.aspx";

const STORAGE_KEYS = {
  cookies: "obs_cookies",
  authenticated: "obs_authenticated",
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
  semesterSelect: document.getElementById("semester-select"),
  statusBanner: document.getElementById("status-banner"),
  courseCount: document.getElementById("course-count"),
  parsedJsonPreview: document.getElementById("parsed-json-preview"),
};

let loginHiddenTokens = {
  viewState: "",
  viewStateGenerator: "",
  requestVerificationToken: "",
};
let gradesFormState = null;
let captchaObjectUrl = null;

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
  sessionStorage.removeItem(STORAGE_KEYS.authenticated);
  gradesFormState = null;
}

function showError(message) {
  els.loginError.textContent = message;
  els.loginError.classList.remove("hidden");
}

function clearError() {
  els.loginError.textContent = "";
  els.loginError.classList.add("hidden");
}

function showStatus(message) {
  els.statusBanner.textContent = message;
  els.statusBanner.classList.remove("hidden");
}

function clearStatus() {
  els.statusBanner.textContent = "";
  els.statusBanner.classList.add("hidden");
}

function setLoading(isLoading) {
  els.loginSubmitBtn.disabled = isLoading;
  els.loginSubmitBtn.textContent = isLoading ? "İşleniyor..." : "Giriş Yap";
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

function renderParsedGrades(parsed, finalUrl) {
  els.sessionUrl.textContent = finalUrl;
  gradesFormState = parsed.formState;

  els.semesterSelect.innerHTML = "";
  for (const sem of parsed.semesters) {
    const opt = document.createElement("option");
    opt.value = sem.value;
    opt.textContent = sem.label;
    opt.selected = sem.value === parsed.selectedSemester;
    els.semesterSelect.appendChild(opt);
  }
  els.semesterSelect.disabled = parsed.semesters.length === 0;

  els.courseCount.textContent = `${parsed.courses.length} ders`;
  els.parsedJsonPreview.textContent = JSON.stringify(
    {
      selectedSemester: parsed.selectedSemester,
      semesters: parsed.semesters,
      courses: parsed.courses,
    },
    null,
    2
  );
}

async function fetchAndRenderGrades({ semesterValue = null } = {}) {
  clearStatus();
  els.semesterSelect.disabled = true;

  try {
    let result;
    if (semesterValue && gradesFormState) {
      const formData = new URLSearchParams({
        __EVENTTARGET: "cmbDonemler",
        __EVENTARGUMENT: "",
        __LASTFOCUS: "",
        tabTAB_ClientState: gradesFormState.tabState,
        __VIEWSTATE: gradesFormState.viewState,
        __VIEWSTATEGENERATOR: gradesFormState.viewStateGenerator,
        __VIEWSTATEENCRYPTED: gradesFormState.viewStateEncrypted,
        cmbDonemler: semesterValue,
      });

      result = await obsFetch(GRADES_PATH, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: formData.toString(),
        refererPath: GRADES_PATH,
      });
    } else {
      result = await obsFetch(GRADES_PATH, {
        method: "GET",
        refererPath: "/oibs/std/index.aspx",
      });
    }

    const html = await result.response.text();
    const doc = parseHtml(html);

    if (isLoginPage(doc, result.finalUrl)) {
      clearSession();
      await initLoginPage();
      showError("Oturum süresi doldu, lütfen tekrar giriş yapın.");
      return;
    }

    const parsed = parseGradesHtml(html);
    if (!parsed.hasTable) {
      showStatus("Not tablosu (#grd_not_listesi) sayfada bulunamadı.");
    }

    els.loginSection.classList.add("hidden");
    els.sessionSection.classList.remove("hidden");
    els.logoutBtn.classList.remove("hidden");
    renderParsedGrades(parsed, result.finalUrl);
  } catch (err) {
    showStatus(`Notlar çekilirken hata oluştu: ${err.message}`);
    els.semesterSelect.disabled = false;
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
    sessionStorage.setItem(STORAGE_KEYS.authenticated, "1");
    await fetchAndRenderGrades();
  } catch (err) {
    showError(err.message || "Giriş isteği sırasında hata oluştu.");
  } finally {
    setLoading(false);
  }
});

els.semesterSelect.addEventListener("change", async (event) => {
  const selectedValue = event.target.value;
  if (!selectedValue) return;
  await fetchAndRenderGrades({ semesterValue: selectedValue });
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

async function bootstrap() {
  const existingCookies = getStoredCookies();
  const isAuth = sessionStorage.getItem(STORAGE_KEYS.authenticated) === "1";

  if (existingCookies && isAuth) {
    await fetchAndRenderGrades();
  } else {
    clearSession();
    await initLoginPage();
  }
}

bootstrap();
