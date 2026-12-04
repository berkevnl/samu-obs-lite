import { parseEnrolledCoursesHtml, parseGradesHtml } from "./parser.js";

const WORKER_BASE_URL = "https://samu-obs-lite-proxy.berkevnl.workers.dev";
const OBS_ORIGIN = "https://obs.samsun.edu.tr";
const LOGIN_PATH = "/oibs/std/login.aspx";
const INDEX_PATH = "/oibs/std/index.aspx";
const CAPTCHA_PATH = "/oibs/captcha/CaptchaImg.aspx";

const STORAGE_KEYS = {
  cookies: "obs_cookies",
  authenticated: "obs_authenticated",
};

const els = {
  loginSection: document.getElementById("login-section"),
  dashboardSection: document.getElementById("dashboard-section"),
  categoryHub: document.getElementById("category-hub"),
  moduleView: document.getElementById("module-view"),
  logoutBtn: document.getElementById("logout-btn"),
  loginForm: document.getElementById("login-form"),
  loginError: document.getElementById("login-error"),
  loginSubmitBtn: document.getElementById("login-submit-btn"),
  username: document.getElementById("username"),
  password: document.getElementById("password"),
  captchaImg: document.getElementById("captcha-img"),
  captchaCode: document.getElementById("captcha-code"),
  refreshCaptchaBtn: document.getElementById("refresh-captcha-btn"),
  backToCategoriesBtn: document.getElementById("back-to-categories-btn"),
  moduleTitle: document.getElementById("module-title"),
  moduleCount: document.getElementById("module-count"),
  semesterWrap: document.getElementById("semester-wrap"),
  semesterSelect: document.getElementById("semester-select"),
  statusBanner: document.getElementById("status-banner"),
  moduleLoading: document.getElementById("module-loading"),
  moduleContent: document.getElementById("module-content"),
  inspectPathForm: document.getElementById("inspect-path-form"),
  inspectPathInput: document.getElementById("inspect-path-input"),
  discoveredLinks: document.getElementById("discovered-links"),
  inspectOutputWrap: document.getElementById("inspect-output-wrap"),
  inspectMeta: document.getElementById("inspect-meta"),
  inspectHtmlPreview: document.getElementById("inspect-html-preview"),
  copyInspectHtmlBtn: document.getElementById("copy-inspect-html-btn"),
};

let loginHiddenTokens = {
  viewState: "",
  viewStateGenerator: "",
  requestVerificationToken: "",
};
let activeCategoryKey = null;
let activeFormState = null;
let captchaObjectUrl = null;
let lastInspectedHtml = "";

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
  activeCategoryKey = null;
  activeFormState = null;
  lastInspectedHtml = "";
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

function setLoginLoading(isLoading) {
  els.loginSubmitBtn.disabled = isLoading;
  els.loginSubmitBtn.textContent = isLoading ? "Giriş yapılıyor..." : "Giriş Yap";
}

function setModuleLoading(isLoading) {
  els.semesterSelect.disabled = isLoading;
  els.moduleLoading.classList.toggle("hidden", !isLoading);
  els.moduleContent.classList.toggle("opacity-50", isLoading);
}

function showDashboardHub() {
  activeCategoryKey = null;
  activeFormState = null;
  els.loginSection.classList.add("hidden");
  els.dashboardSection.classList.remove("hidden");
  els.categoryHub.classList.remove("hidden");
  els.moduleView.classList.add("hidden");
  els.logoutBtn.classList.remove("hidden");
}

function showModuleView(title) {
  els.moduleTitle.textContent = title;
  els.loginSection.classList.add("hidden");
  els.dashboardSection.classList.remove("hidden");
  els.categoryHub.classList.add("hidden");
  els.moduleView.classList.remove("hidden");
  els.logoutBtn.classList.remove("hidden");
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
  els.dashboardSection.classList.add("hidden");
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
    addTarget(link.textContent.replace(/\s+/g, " ").trim(), link.getAttribute("href"));
  }
  for (const el of doc.querySelectorAll("[onclick]")) {
    const match = (el.getAttribute("onclick") || "").match(/['"]([^'"]*\.aspx[^'"]*)['"]/i);
    if (match) {
      addTarget(el.textContent.replace(/\s+/g, " ").trim(), match[1]);
    }
  }
  return targets;
}

function renderDiscoveredLinks(doc, baseUrl) {
  const targets = extractNavigationTargets(doc, baseUrl);
  els.discoveredLinks.innerHTML = "";

  for (const item of targets) {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className =
      "w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-left text-xs hover:border-slate-400 hover:bg-slate-100";

    const titleEl = document.createElement("div");
    titleEl.className = "truncate font-medium text-slate-800";
    titleEl.textContent = item.label;

    const pathEl = document.createElement("div");
    pathEl.className = "truncate font-mono text-[11px] text-slate-500";
    pathEl.textContent = item.path;

    btn.append(titleEl, pathEl);
    btn.addEventListener("click", () => inspectObsPath(item.path, baseUrl));
    li.appendChild(btn);
    els.discoveredLinks.appendChild(li);
  }
}

async function inspectObsPath(path, refererPath = INDEX_PATH, { showOutput = true } = {}) {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  const { response, finalUrl } = await obsFetch(normalized, {
    method: "GET",
    refererPath,
  });
  const html = await response.text();
  const doc = parseHtml(html);

  if (isLoginPage(doc, finalUrl)) {
    clearSession();
    await initLoginPage();
    showError("Oturum süresi doldu, lütfen tekrar giriş yapın.");
    return false;
  }

  renderDiscoveredLinks(doc, finalUrl);
  if (showOutput) {
    lastInspectedHtml = html;
    els.inspectOutputWrap.classList.remove("hidden");
    els.inspectMeta.textContent = `Yol: ${finalUrl} | Boyut: ${html.length} karakter`;
    els.inspectHtmlPreview.textContent = html;
  }
  return true;
}

function getLetterBadgeClasses(letter) {
  const normalized = (letter || "").toUpperCase();
  if (["AA", "BA", "BB", "CB", "CC"].includes(normalized)) {
    return "bg-emerald-100 text-emerald-800 border-emerald-200";
  }
  if (["DC", "DD"].includes(normalized)) {
    return "bg-amber-100 text-amber-800 border-amber-200";
  }
  if (["FD", "FF", "DZ", "YZ", "FZ"].includes(normalized)) {
    return "bg-red-100 text-red-800 border-red-200";
  }
  return "bg-slate-100 text-slate-600 border-slate-200";
}

function getStatusClasses(resultStatus, passStatus) {
  const passLower = (passStatus || "").toLowerCase();
  if (passLower.includes("geçti")) {
    return "text-emerald-700";
  }
  if (passLower.includes("kaldı") || passLower.includes("devamsız")) {
    return "text-red-700";
  }
  if ((resultStatus || "").toLowerCase().includes("sonuçlandırılmadı")) {
    return "text-amber-700";
  }
  return "text-slate-600";
}

function createEmptyBox(message) {
  const emptyBox = document.createElement("div");
  emptyBox.className =
    "rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500";
  emptyBox.textContent = message;
  return emptyBox;
}

function renderGradesContent(parsed) {
  els.moduleCount.textContent = `${parsed.courses.length} ders`;
  if (parsed.courses.length === 0) {
    els.moduleContent.appendChild(createEmptyBox("Bu dönem için not kaydı bulunamadı."));
    return;
  }

  const list = document.createElement("div");
  list.className = "grid gap-3";

  for (const course of parsed.courses) {
    const card = document.createElement("article");
    card.className =
      "rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-slate-300";

    const topRow = document.createElement("div");
    topRow.className = "flex flex-wrap items-start justify-between gap-3";

    const titleWrap = document.createElement("div");
    titleWrap.className = "min-w-0 flex-1";

    const metaLine = document.createElement("div");
    metaLine.className = "flex flex-wrap items-center gap-2";

    const codeBadge = document.createElement("span");
    codeBadge.className =
      "rounded bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-700";
    codeBadge.textContent = course.code;

    const branchText = document.createElement("span");
    branchText.className = "text-xs text-slate-500";
    branchText.textContent = `Şube ${course.branch}`;

    const statusText = document.createElement("span");
    statusText.className = `text-xs font-medium ${getStatusClasses(
      course.resultStatus,
      course.passStatus
    )}`;
    statusText.textContent =
      course.passStatus && course.passStatus !== "--"
        ? `${course.resultStatus} · ${course.passStatus}`
        : course.resultStatus;

    metaLine.append(codeBadge, branchText, statusText);

    const courseName = document.createElement("h3");
    courseName.className = "mt-1.5 text-base font-semibold text-slate-900";
    courseName.textContent = course.name;

    titleWrap.append(metaLine, courseName);

    const gradeSummary = document.createElement("div");
    gradeSummary.className = "flex shrink-0 items-center gap-3";

    const avgBox = document.createElement("div");
    avgBox.className = "text-right";

    const avgLabel = document.createElement("div");
    avgLabel.className = "text-[11px] uppercase tracking-wide text-slate-400";
    avgLabel.textContent = "Ort";

    const avgValue = document.createElement("div");
    avgValue.className = "text-sm font-semibold text-slate-800";
    avgValue.textContent = course.average || "--";

    avgBox.append(avgLabel, avgValue);

    const letterBadge = document.createElement("div");
    letterBadge.className = `flex h-10 min-w-[2.75rem] items-center justify-center rounded-lg border px-2 text-sm font-bold ${getLetterBadgeClasses(
      course.letterGrade
    )}`;
    letterBadge.textContent = course.letterGrade || "--";

    gradeSummary.append(avgBox, letterBadge);
    topRow.append(titleWrap, gradeSummary);

    const examsRow = document.createElement("div");
    examsRow.className = "mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3";

    if (course.exams.length === 0) {
      const emptyExam = document.createElement("span");
      emptyExam.className = "text-xs text-slate-400";
      emptyExam.textContent = "Henüz sınav notu girilmedi";
      examsRow.appendChild(emptyExam);
    } else {
      for (const exam of course.exams) {
        const pill = document.createElement("span");
        pill.className =
          "inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-700";

        const labelEl = document.createElement("span");
        labelEl.className = "text-slate-500";
        labelEl.textContent = `${exam.label}:`;

        const scoreEl = document.createElement("span");
        scoreEl.className = "font-semibold text-slate-900";
        scoreEl.textContent = exam.score;

        pill.append(labelEl, scoreEl);
        examsRow.appendChild(pill);
      }
    }

    card.append(topRow, examsRow);
    list.appendChild(card);
  }

  els.moduleContent.appendChild(list);
}

function createStatBox(label, value) {
  const box = document.createElement("div");
  box.className = "rounded-xl border border-slate-200 bg-white p-4 shadow-sm";

  const valueEl = document.createElement("div");
  valueEl.className = "text-xl font-semibold text-slate-900";
  valueEl.textContent = String(value);

  const labelEl = document.createElement("div");
  labelEl.className = "mt-0.5 text-xs text-slate-500";
  labelEl.textContent = label;

  box.append(valueEl, labelEl);
  return box;
}

function createDetailPill(label, value) {
  const pill = document.createElement("span");
  pill.className =
    "inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs";

  const labelEl = document.createElement("span");
  labelEl.className = "text-slate-500";
  labelEl.textContent = `${label}:`;

  const valueEl = document.createElement("span");
  valueEl.className = "font-semibold text-slate-900";
  valueEl.textContent = value;

  pill.append(labelEl, valueEl);
  return pill;
}

function renderEnrolledContent(parsed) {
  els.moduleCount.textContent = `${parsed.summary.totalCourses} ders`;

  const statsGrid = document.createElement("div");
  statsGrid.className = "grid grid-cols-2 gap-3 sm:grid-cols-4";
  statsGrid.append(
    createStatBox("Toplam Ders", parsed.summary.totalCourses),
    createStatBox("Toplam Kredi", parsed.summary.totalCredits),
    createStatBox("Toplam AKTS", parsed.summary.totalAkts),
    createStatBox("Sonuçlanan", parsed.summary.gradedCourses)
  );
  els.moduleContent.appendChild(statsGrid);

  if (parsed.courses.length === 0) {
    els.moduleContent.appendChild(createEmptyBox("Bu dönem için alınan ders bulunamadı."));
    return;
  }

  const list = document.createElement("div");
  list.className = "grid gap-3";

  for (const course of parsed.courses) {
    const card = document.createElement("article");
    card.className =
      "rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-slate-300";

    const topRow = document.createElement("div");
    topRow.className = "flex flex-wrap items-start justify-between gap-3";

    const left = document.createElement("div");
    left.className = "min-w-0 flex-1";

    const codeBadge = document.createElement("span");
    codeBadge.className =
      "rounded bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-700";
    codeBadge.textContent = course.code;

    const title = document.createElement("h3");
    title.className = "mt-1.5 text-base font-semibold text-slate-900";
    title.textContent = course.name;

    const subInfo = document.createElement("p");
    subInfo.className = "mt-1 text-xs text-slate-600";
    subInfo.textContent = [course.instructor, course.program].filter(Boolean).join(" · ");

    left.append(codeBadge, title, subInfo);

    const gradeBadge = document.createElement("div");
    gradeBadge.className = `flex h-10 min-w-[2.75rem] shrink-0 items-center justify-center rounded-lg border px-2 text-sm font-bold ${getLetterBadgeClasses(
      course.grade
    )}`;
    gradeBadge.textContent = course.grade || "--";

    topRow.append(left, gradeBadge);

    const detailsRow = document.createElement("div");
    detailsRow.className = "mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3";
    detailsRow.append(
      createDetailPill("Şube", course.branch || "--"),
      createDetailPill("Kredi", course.credit),
      createDetailPill("AKTS", course.akts),
      createDetailPill("T+U", course.tu)
    );

    card.append(topRow, detailsRow);
    list.appendChild(card);
  }

  els.moduleContent.appendChild(list);
}

const CATEGORIES = {
  grades: {
    title: "Not Listesi",
    path: "/oibs/std/not_listesi_op.aspx",
    parse: parseGradesHtml,
    render: renderGradesContent,
  },
  enrolled: {
    title: "Alınan Dersler",
    path: "/oibs/std/ogr_alinan_dersler.aspx",
    parse: parseEnrolledCoursesHtml,
    render: renderEnrolledContent,
  },
};

function renderSemesterSelect(semesters, selectedSemester) {
  els.semesterSelect.innerHTML = "";
  const hasSemesters = semesters && semesters.length > 0;
  els.semesterWrap.classList.toggle("hidden", !hasSemesters);

  if (!hasSemesters) return;

  for (const sem of semesters) {
    const opt = document.createElement("option");
    opt.value = sem.value;
    opt.textContent = sem.label;
    opt.selected = sem.value === selectedSemester;
    els.semesterSelect.appendChild(opt);
  }
}

async function openCategory(categoryKey, { semesterValue = null } = {}) {
  const category = CATEGORIES[categoryKey];
  if (!category) return;

  activeCategoryKey = categoryKey;
  clearStatus();
  showModuleView(category.title);
  setModuleLoading(true);

  try {
    let result;
    if (semesterValue && activeFormState) {
      const formData = new URLSearchParams({
        ...activeFormState,
        __EVENTTARGET: "cmbDonemler",
        __EVENTARGUMENT: "",
        cmbDonemler: semesterValue,
      });

      result = await obsFetch(category.path, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: formData.toString(),
        refererPath: category.path,
      });
    } else {
      result = await obsFetch(category.path, {
        method: "GET",
        refererPath: INDEX_PATH,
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

    const parsed = category.parse(html);
    activeFormState = parsed.formState || null;
    renderSemesterSelect(parsed.semesters, parsed.selectedSemester);

    els.moduleContent.innerHTML = "";
    if (!parsed.hasData) {
      showStatus(`${category.title} içeriği sayfada bulunamadı.`);
    }
    category.render(parsed);
  } catch (err) {
    showStatus(`${category.title} yüklenirken hata oluştu: ${err.message}`);
  } finally {
    setModuleLoading(false);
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

  setLoginLoading(true);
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
    showDashboardHub();
    renderDiscoveredLinks(doc, finalUrl);
  } catch (err) {
    showError(err.message || "Giriş isteği sırasında hata oluştu.");
  } finally {
    setLoginLoading(false);
  }
});

for (const btn of document.querySelectorAll(".category-card")) {
  btn.addEventListener("click", () => {
    openCategory(btn.dataset.category);
  });
}

els.backToCategoriesBtn.addEventListener("click", () => {
  showDashboardHub();
});

els.semesterSelect.addEventListener("change", async (event) => {
  const selectedValue = event.target.value;
  if (!selectedValue || !activeCategoryKey) return;
  await openCategory(activeCategoryKey, { semesterValue: selectedValue });
});

els.inspectPathForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const path = els.inspectPathInput.value.trim() || INDEX_PATH;
  await inspectObsPath(path);
});

els.copyInspectHtmlBtn.addEventListener("click", async () => {
  if (!lastInspectedHtml) return;
  await navigator.clipboard.writeText(lastInspectedHtml);
  const prev = els.copyInspectHtmlBtn.textContent;
  els.copyInspectHtmlBtn.textContent = "Kopyalandı";
  setTimeout(() => {
    els.copyInspectHtmlBtn.textContent = prev;
  }, 1500);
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
    const alive = await inspectObsPath(INDEX_PATH, LOGIN_PATH, { showOutput: false });
    if (alive) {
      showDashboardHub();
    }
  } else {
    clearSession();
    await initLoginPage();
  }
}

bootstrap();
