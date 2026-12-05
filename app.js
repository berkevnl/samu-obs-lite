import { parseEnrolledCoursesHtml, parseGradesHtml, parsePortalPage, parseStudentOverviewHtml } from "./parser.js";

const WORKER_BASE_URL = "https://samu-obs-lite-proxy.berkevnl.workers.dev";
const OBS_ORIGIN = "https://obs.samsun.edu.tr";
const LOGIN_PATH = "/oibs/std/login.aspx";
const INDEX_PATH = "/oibs/std/index.aspx";
const CAPTCHA_PATH = "/oibs/captcha/CaptchaImg.aspx";

const STORAGE_KEYS = {
  cookies: "obs_cookies",
  authenticated: "obs_authenticated",
  theme: "obs_theme",
};

const els = {
  loginSection: document.getElementById("login-section"),
  dashboardSection: document.getElementById("dashboard-section"),
  categoryHub: document.getElementById("category-hub"),
  moduleView: document.getElementById("module-view"),
  logoutBtn: document.getElementById("logout-btn"),
  themeToggle: document.getElementById("theme-toggle"),
  welcomeName: document.getElementById("welcome-name"),
  studentNumber: document.getElementById("student-number"),
  profileImage: document.getElementById("profile-image"),
  profileFallback: document.getElementById("profile-fallback"),
  overviewAgno: document.getElementById("overview-agno"),
  overviewRegistration: document.getElementById("overview-registration"),
  overviewTerm: document.getElementById("overview-term"),
  overviewLearning: document.getElementById("overview-learning"),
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
  moduleFilters: document.getElementById("module-filters"),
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
let activeFilterValues = {};
let captchaObjectUrl = null;
let profileObjectUrl = null;
let lastInspectedHtml = "";
let dashboardOverview = {};
let dashboardHomeHtml = "";

function getStoredCookies() {
  return sessionStorage.getItem(STORAGE_KEYS.cookies) || "";
}

function applyTheme(theme) {
  const isDark = theme === "dark";
  document.body.dataset.theme = isDark ? "dark" : "light";
  els.themeToggle.textContent = isDark ? "Açık tema" : "Koyu tema";
  els.themeToggle.setAttribute("aria-pressed", String(isDark));
}

function setOverviewValue(element, value) {
  element.textContent = value || "OBS verisi yok";
}

async function setProfilePhoto(src) {
  if (!src) return;
  if (src.startsWith("data:image/")) {
    els.profileImage.src = src;
    els.profileImage.classList.remove("hidden");
    els.profileFallback.classList.add("hidden");
    return;
  }

  try {
    const imageUrl = new URL(src, `${OBS_ORIGIN}${INDEX_PATH}`);
    if (imageUrl.origin !== OBS_ORIGIN) return;
    const { response } = await obsFetch(`${imageUrl.pathname}${imageUrl.search}`, {
      method: "GET",
      refererPath: INDEX_PATH,
    });
    if (!response.ok || !response.headers.get("Content-Type")?.startsWith("image/")
      || sessionStorage.getItem(STORAGE_KEYS.authenticated) !== "1") return;
    if (profileObjectUrl) URL.revokeObjectURL(profileObjectUrl);
    profileObjectUrl = URL.createObjectURL(await response.blob());
    els.profileImage.src = profileObjectUrl;
    els.profileImage.classList.remove("hidden");
    els.profileFallback.classList.add("hidden");
  } catch {
    // The initials remain visible if OBS does not provide a profile image.
  }
}

function updateDashboardOverview(html) {
  const overview = parseStudentOverviewHtml(html);
  const name = overview.name || "Öğrenci";
  els.welcomeName.textContent = name;
  els.studentNumber.textContent = overview.studentNumber || "";
  els.studentNumber.classList.toggle("hidden", !overview.studentNumber);
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toLocaleUpperCase("tr-TR");
  els.profileFallback.textContent = initials || "Ö";
  void setProfilePhoto(overview.photoSrc);
  dashboardOverview = Object.fromEntries(Object.entries({ ...dashboardOverview, ...overview }).filter(([, value]) => Boolean(value)));
  setOverviewValue(els.overviewAgno, dashboardOverview.agno);
  setOverviewValue(els.overviewRegistration, dashboardOverview.registrationDate);
  setOverviewValue(els.overviewTerm, dashboardOverview.activeTerm);
  setOverviewValue(els.overviewLearning, dashboardOverview.learningInfo);
  return overview;
}

async function loadDashboardOverview(homeHtml = dashboardHomeHtml) {
  const matchesStudentOverview = ({ label, path }) =>
    /agno|gano|transkript|öğrenci[_\s-]?bilgi|ogrenci[_\s-]?bilgi|kişisel bilgi|öğrenim bilgi|akademik bilgi|özlük|profil/.test(`${label} ${path}`.toLocaleLowerCase("tr-TR"));
  const isKnownCategory = ({ path }) => Object.values(CATEGORIES).some((category) => category.path === path);
  const homeTargets = homeHtml ? extractNavigationTargets(parseHtml(homeHtml), INDEX_PATH) : [];
  const frameTargets = homeTargets.filter(({ label }) => label.startsWith("iframe:")).slice(0, 3);
  const frameResults = await Promise.allSettled(frameTargets.map(({ path }) =>
    obsFetch(path, { method: "GET", refererPath: INDEX_PATH }).then(async (result) => ({ ...result, html: await result.response.text() }))
  ));
  const framePages = frameResults
    .filter((result) => result.status === "fulfilled" && !isLoginPage(parseHtml(result.value.html), result.value.finalUrl))
    .map((result) => result.value);
  const nestedTargets = framePages.flatMap(({ html, finalUrl }) => extractNavigationTargets(parseHtml(html), finalUrl));
  const targets = [...homeTargets, ...nestedTargets]
    .filter((target) => matchesStudentOverview(target) && !isKnownCategory(target))
    .filter((target, index, all) => all.findIndex((candidate) => candidate.path === target.path) === index)
    .slice(0, 4);
  const requests = await Promise.allSettled([
    obsFetch(CATEGORIES.grades.path, { method: "GET", refererPath: INDEX_PATH }).then(async (result) => ({ ...result, html: await result.response.text() })),
    obsFetch(CATEGORIES.enrolled.path, { method: "GET", refererPath: INDEX_PATH }).then(async (result) => ({ ...result, html: await result.response.text() })),
    ...targets.map(({ path }) => obsFetch(path, { method: "GET", refererPath: INDEX_PATH }).then(async (result) => ({ ...result, html: await result.response.text() }))),
  ]);
  const gradeResult = requests[0].status === "fulfilled" ? requests[0].value : null;
  const enrolledResult = requests[1].status === "fulfilled" ? requests[1].value : null;
  const gradePage = gradeResult && !isLoginPage(parseHtml(gradeResult.html), gradeResult.finalUrl)
    ? parseGradesHtml(gradeResult.html)
    : null;
  const enrolledPage = enrolledResult && !isLoginPage(parseHtml(enrolledResult.html), enrolledResult.finalUrl)
    ? parseEnrolledCoursesHtml(enrolledResult.html)
    : null;
  const gradeOverview = gradeResult && gradePage ? parseStudentOverviewHtml(gradeResult.html) : {};
  const enrolledOverview = enrolledResult && enrolledPage ? parseStudentOverviewHtml(enrolledResult.html) : {};
  const extraOverviews = [
    ...framePages.map(({ html }) => parseStudentOverviewHtml(html)),
    ...requests.slice(2)
    .filter((result) => result.status === "fulfilled" && !isLoginPage(parseHtml(result.value.html), result.value.finalUrl))
    .map((result) => parseStudentOverviewHtml(result.value.html)),
  ];
  const extraValue = (key) => extraOverviews.map((overview) => overview[key]).find(Boolean) || "";

  dashboardOverview = {
    ...dashboardOverview,
    agno: gradeOverview.agno || enrolledOverview.agno || extraValue("agno") || dashboardOverview.agno,
    registrationDate: gradeOverview.registrationDate || enrolledOverview.registrationDate || extraValue("registrationDate") || dashboardOverview.registrationDate,
    activeTerm: (gradePage?.semesters.find((semester) => semester.value === gradePage.selectedSemester)?.label)
      || (enrolledPage?.semesters.find((semester) => semester.value === enrolledPage.selectedSemester)?.label)
      || gradeOverview.activeTerm || enrolledOverview.activeTerm || extraValue("activeTerm") || dashboardOverview.activeTerm,
    learningInfo: gradeOverview.learningInfo || enrolledOverview.learningInfo
      || enrolledPage?.courses.find((course) => course.program)?.program || extraValue("learningInfo") || dashboardOverview.learningInfo,
  };
  setOverviewValue(els.overviewAgno, dashboardOverview.agno);
  setOverviewValue(els.overviewRegistration, dashboardOverview.registrationDate);
  setOverviewValue(els.overviewTerm, dashboardOverview.activeTerm);
  setOverviewValue(els.overviewLearning, dashboardOverview.learningInfo);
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
  activeFilterValues = {};
  lastInspectedHtml = "";
  dashboardHomeHtml = "";
  dashboardOverview = {};
  if (profileObjectUrl) URL.revokeObjectURL(profileObjectUrl);
  profileObjectUrl = null;
  els.profileImage.removeAttribute("src");
  els.profileImage.classList.add("hidden");
  els.profileFallback.classList.remove("hidden");
  els.welcomeName.textContent = "Öğrenci";
  els.studentNumber.textContent = "";
  els.studentNumber.classList.add("hidden");
  els.profileFallback.textContent = "Ö";
  for (const element of [els.overviewAgno, els.overviewRegistration, els.overviewTerm, els.overviewLearning]) {
    element.textContent = "OBS verisi yok";
  }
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
  activeFilterValues = {};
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

  if (normalized === INDEX_PATH) updateDashboardOverview(html);
  if (normalized === INDEX_PATH) dashboardHomeHtml = html;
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

function renderPortalContent(parsed) {
  const count = parsed.profile.length || parsed.count;
  els.moduleCount.textContent = `${count} ${parsed.profile.length ? "bilgi" : (parsed.countLabel || "kayıt")}`;

  if (parsed.profile.length) {
    const profile = document.createElement("dl");
    profile.className = "grid gap-3 sm:grid-cols-2";
    for (const item of parsed.profile) {
      const card = document.createElement("div");
      card.className = "rounded-xl border border-slate-200 bg-white p-4 shadow-sm";
      const label = document.createElement("dt");
      label.className = "text-xs font-medium text-slate-500";
      label.textContent = item.label;
      const value = document.createElement("dd");
      value.className = "mt-1 break-words text-sm font-semibold text-slate-900";
      value.textContent = item.value;
      card.append(label, value);
      profile.appendChild(card);
    }
    els.moduleContent.appendChild(profile);
  }

  if (parsed.tables.length === 0 && parsed.profile.length === 0) {
    els.moduleContent.appendChild(createEmptyBox("Bu sayfada gösterilecek kayıt bulunamadı."));
    return;
  }

  for (const tableData of parsed.tables) {
    const section = document.createElement("section");
    section.className = "overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm";
    if (tableData.title) {
      const heading = document.createElement("h3");
      heading.className = "border-b border-slate-100 px-4 py-3 text-sm font-semibold text-slate-800";
      heading.textContent = tableData.title;
      section.appendChild(heading);
    }

    const scroll = document.createElement("div");
    scroll.className = "overflow-x-auto";
    const table = document.createElement("table");
    table.className = "min-w-full divide-y divide-slate-200 text-left text-sm";
    if (tableData.headers.length) {
      const thead = document.createElement("thead");
      thead.className = "bg-slate-50 text-xs font-medium uppercase tracking-wide text-slate-500";
      const tr = document.createElement("tr");
      for (const header of tableData.headers) {
        const th = document.createElement("th");
        th.className = "whitespace-nowrap px-4 py-3";
        th.textContent = header;
        tr.appendChild(th);
      }
      thead.appendChild(tr);
      table.appendChild(thead);
    }
    const tbody = document.createElement("tbody");
    tbody.className = "divide-y divide-slate-100 text-slate-700";
    for (const row of tableData.rows) {
      const tr = document.createElement("tr");
      for (const cell of row) {
        const td = document.createElement("td");
        td.className = "min-w-24 px-4 py-3 align-top";
        td.textContent = cell || "—";
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    scroll.appendChild(table);
    section.appendChild(scroll);
    els.moduleContent.appendChild(section);
  }
}

function renderInternshipContent(parsed) {
  if (parsed.tables.length || parsed.profile.length) {
    renderPortalContent(parsed);
    return;
  }
  els.moduleCount.textContent = "Staj kaydı";
  els.moduleContent.appendChild(createEmptyBox("OBS sayfasında görüntülenecek staj kaydı bulunmuyor."));
}

function renderWeeklySchedule(parsed) {
  const lessonCount = parsed.scheduleDays.reduce((total, day) => total + day.lessons.length, 0);
  const activeDays = parsed.scheduleDays.filter((day) => day.lessons.length).length;
  els.moduleCount.textContent = `${lessonCount} ders · ${activeDays} gün`;

  if (!lessonCount) {
    els.moduleContent.appendChild(createEmptyBox("Bu dönem için haftalık ders programı bulunamadı."));
    return;
  }

  const grid = document.createElement("div");
  grid.className = "relative left-1/2 w-[calc(100vw-2rem)] max-w-[88rem] -translate-x-1/2 grid grid-cols-1 gap-3 lg:grid-cols-3 xl:grid-cols-5";
  const dayPalette = [
    { column: "border-blue-200 bg-blue-50/50", heading: "bg-blue-100/70", count: "text-blue-800", card: "border-blue-200 border-l-blue-700", time: "text-blue-800" },
    { column: "border-emerald-200 bg-emerald-50/50", heading: "bg-emerald-100/70", count: "text-emerald-800", card: "border-emerald-200 border-l-emerald-700", time: "text-emerald-800" },
    { column: "border-amber-200 bg-amber-50/60", heading: "bg-amber-100/70", count: "text-amber-800", card: "border-amber-200 border-l-amber-700", time: "text-amber-800" },
    { column: "border-violet-200 bg-violet-50/50", heading: "bg-violet-100/70", count: "text-violet-800", card: "border-violet-200 border-l-violet-700", time: "text-violet-800" },
    { column: "border-rose-200 bg-rose-50/50", heading: "bg-rose-100/70", count: "text-rose-800", card: "border-rose-200 border-l-rose-700", time: "text-rose-800" },
  ];

  for (const [dayIndex, day] of parsed.scheduleDays.entries()) {
    const colors = dayPalette[dayIndex % dayPalette.length];
    const column = document.createElement("section");
    column.className = `min-w-0 overflow-hidden rounded-md border ${colors.column}`;

    const heading = document.createElement("div");
    heading.className = `flex items-center justify-between border-b border-white/80 px-3 py-2 ${colors.heading}`;
    const dayName = document.createElement("h3");
    dayName.className = "text-sm font-semibold text-slate-800";
    dayName.textContent = day.name;
    const dayCount = document.createElement("span");
    dayCount.className = `rounded bg-white/80 px-1.5 py-0.5 text-[11px] ${colors.count}`;
    dayCount.textContent = `${day.lessons.length} ders`;
    heading.append(dayName, dayCount);

    const lessonList = document.createElement("div");
    lessonList.className = "grid content-start gap-1.5 p-1.5";
    if (!day.lessons.length) {
      const empty = document.createElement("p");
      empty.className = "px-2 py-3 text-xs text-slate-400";
      empty.textContent = "Ders yok";
      lessonList.appendChild(empty);
    }

    for (const lesson of day.lessons) {
      const card = document.createElement("article");
      card.className = `rounded border border-l-[3px] bg-white/90 p-2.5 ${colors.card}`;

      const timeRange = document.createElement("div");
      timeRange.className = "grid grid-cols-2 gap-2 border-b border-slate-100 pb-1.5";
      for (const [label, value] of [["Başlangıç", lesson.startTime], ["Bitiş", lesson.endTime]]) {
        if (!value) continue;
        const timePart = document.createElement("div");
        const timeLabel = document.createElement("span");
        timeLabel.className = "block text-[9px] leading-tight text-slate-500";
        timeLabel.textContent = label;
        const timeValue = document.createElement("span");
        timeValue.className = `mt-0.5 block text-[13px] font-semibold tabular-nums ${colors.time}`;
        timeValue.textContent = value;
        timePart.append(timeLabel, timeValue);
        timeRange.appendChild(timePart);
      }
      card.appendChild(timeRange);

      if (lesson.code || lesson.branch) {
        const codeLine = document.createElement("div");
        codeLine.className = "mt-1 flex flex-wrap items-center gap-1";
        if (lesson.code) {
          const code = document.createElement("span");
          code.className = "font-mono text-[11px] font-semibold text-slate-800";
          code.textContent = lesson.code;
          codeLine.appendChild(code);
        }
        if (lesson.branch) {
          const branch = document.createElement("span");
          branch.className = "text-xs text-slate-500";
          branch.textContent = `Şube ${lesson.branch}`;
          codeLine.appendChild(branch);
        }
        card.appendChild(codeLine);
      }

      const name = document.createElement("h4");
      name.className = "mt-1 text-sm font-semibold leading-snug text-slate-900";
      name.textContent = lesson.name || "Ders adı belirtilmemiş";
      card.appendChild(name);

      for (const [label, value] of [["Derslik", lesson.room], ["Öğretim elemanı", lesson.instructor]]) {
        if (!value) continue;
        const detail = document.createElement("p");
        detail.className = "mt-1 flex flex-wrap gap-x-1 text-[11px] leading-snug text-slate-600";
        const detailLabel = document.createElement("span");
        detailLabel.className = "font-medium text-slate-500";
        detailLabel.textContent = `${label}:`;
        const detailValue = document.createElement("span");
        detailValue.className = "break-words text-slate-800";
        detailValue.textContent = value;
        detail.append(detailLabel, detailValue);
        card.appendChild(detail);
      }

      lessonList.appendChild(card);
    }

    column.append(heading, lessonList);
    grid.appendChild(column);
  }

  els.moduleContent.appendChild(grid);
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
  announcements: {
    title: "Duyurular",
    path: "/oibs/std/announcement.aspx",
    parse: (html) => parsePortalPage(html, "announcements"),
    render: renderPortalContent,
  },
  calendar: {
    title: "Akademik Takvim",
    path: "/oibs/std/st_akademik_takvim.aspx",
    parse: (html) => parsePortalPage(html, "calendar"),
    render: renderPortalContent,
  },
  advisor: {
    title: "Danışman Bilgileri",
    path: "/oibs/std/ogr_danisman.aspx",
    parse: (html) => parsePortalPage(html, "advisor"),
    render: renderPortalContent,
  },
  exams: {
    title: "Sınav Takvimi",
    path: "/oibs/std/sinav_takvimi.aspx",
    parse: (html) => parsePortalPage(html, "exams"),
    render: renderPortalContent,
  },
  schedule: {
    title: "Ders Programım",
    path: "/oibs/std/std_time_table.aspx",
    parse: (html) => parsePortalPage(html, "schedule"),
    render: renderWeeklySchedule,
  },
  departmentSchedule: {
    title: "Bölüm Ders Programı",
    path: "/oibs/std/std_time_table_dep.aspx",
    parse: (html) => parsePortalPage(html, "departmentSchedule"),
    render: renderPortalContent,
  },
  attendance: {
    title: "Devamsızlık Durumu",
    path: "/oibs/std/ders_yoklama_durum.aspx",
    parse: (html) => parsePortalPage(html, "attendance"),
    render: renderPortalContent,
  },
  internship: {
    title: "Staj Bilgileri",
    path: "/oibs/std/staj_bilgileri.aspx",
    parse: (html) => parsePortalPage(html, "internship"),
    render: renderInternshipContent,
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

function renderModuleFilters(filters) {
  els.moduleFilters.replaceChildren();
  for (const filter of filters || []) {
    if (!filter.options.length) continue;
    const label = document.createElement("label");
    label.className = "flex items-center gap-2 text-sm font-medium text-slate-600";
    label.textContent = `${filter.label}:`;
    const select = document.createElement("select");
    select.dataset.filterName = filter.name;
    select.className = "rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800";
    for (const optionData of filter.options) {
      const option = document.createElement("option");
      option.value = optionData.value;
      option.textContent = optionData.label;
      option.selected = (activeFilterValues[filter.name] ?? filter.options.find((item) => item.selected)?.value) === optionData.value;
      select.appendChild(option);
    }
    label.appendChild(select);
    els.moduleFilters.appendChild(label);
  }
}

async function openCategory(categoryKey, { semesterValue = null, filterValues = null, filterName = null } = {}) {
  const category = CATEGORIES[categoryKey];
  if (!category) return;

  if (activeCategoryKey !== categoryKey) activeFilterValues = {};
  if (filterValues) activeFilterValues = { ...filterValues };
  activeCategoryKey = categoryKey;
  clearStatus();
  showModuleView(category.title);
  setModuleLoading(true);

  try {
    let result;
    if ((semesterValue || Object.keys(activeFilterValues).length) && activeFormState) {
      const formData = new URLSearchParams({
        ...activeFormState,
        ...activeFilterValues,
        __EVENTTARGET: semesterValue ? "cmbDonemler" : (filterName || Object.keys(activeFilterValues).at(-1) || ""),
        __EVENTARGUMENT: "",
        ...(semesterValue ? { cmbDonemler: semesterValue } : {}),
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
    for (const filter of parsed.selectOptions || []) {
      if (!(filter.name in activeFilterValues)) {
        const selected = filter.options.find((option) => option.selected);
        if (selected) activeFilterValues[filter.name] = selected.value;
      }
    }
    renderSemesterSelect(parsed.semesters, parsed.selectedSemester);
    renderModuleFilters(parsed.selectOptions);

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
    dashboardHomeHtml = html;
    updateDashboardOverview(html);
    showDashboardHub();
    void loadDashboardOverview(html);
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

els.moduleFilters.addEventListener("change", async (event) => {
  const select = event.target.closest("select[data-filter-name]");
  if (!select || !activeCategoryKey) return;
  activeFilterValues[select.dataset.filterName] = select.value;
  await openCategory(activeCategoryKey, { filterValues: activeFilterValues, filterName: select.dataset.filterName });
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

applyTheme(sessionStorage.getItem(STORAGE_KEYS.theme) || "light");
els.themeToggle.addEventListener("click", () => {
  const nextTheme = document.body.dataset.theme === "dark" ? "light" : "dark";
  sessionStorage.setItem(STORAGE_KEYS.theme, nextTheme);
  applyTheme(nextTheme);
});

async function bootstrap() {
  const existingCookies = getStoredCookies();
  const isAuth = sessionStorage.getItem(STORAGE_KEYS.authenticated) === "1";

  if (existingCookies && isAuth) {
    const alive = await inspectObsPath(INDEX_PATH, LOGIN_PATH, { showOutput: false });
    if (alive) {
      showDashboardHub();
      void loadDashboardOverview();
    }
  } else {
    clearSession();
    await initLoginPage();
  }
}

bootstrap();
