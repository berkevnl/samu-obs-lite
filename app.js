import { parseEnrolledCoursesHtml, parseGradesHtml, parseGradeStatsLink, parseGradeStatsHtml, examKey, parsePortalPage, parseSiteAnnouncementHtml, parseSiteHomeHtml, parseStudentOverviewHtml, parseStudentFaculty, parseStudentDepartment, parseStudentClassYear, expandFacultyName, findDepartmentSite, parseDepartmentAnnouncementsHtml, parseExamTableRows } from "./parser.js";
import { readXlsxRows } from "./xlsx.js";
import { getPref, setPref } from "./prefs.js";
import { applyStaticTranslations, getLang, setLang, t } from "./i18n.js";

// Yerelde açıldığında (npx wrangler dev --port 8799) yerel Worker kullanılır.
const WORKER_BASE_URL = ["localhost", "127.0.0.1"].includes(location.hostname)
  ? "http://127.0.0.1:8799"
  : "https://samu-obs-lite-proxy.berkevnl.workers.dev";
const OBS_ORIGIN = "https://obs.samsun.edu.tr";
const LOGIN_PATH = "/oibs/std/login.aspx";
const INDEX_PATH = "/oibs/std/index.aspx";
const GENERAL_INFO_PATH = "/oibs/std/ogr_genel_bilgiler.aspx";
const CAPTCHA_PATH = "/oibs/captcha/CaptchaImg.aspx";
const SITE_HOME_PATH = "/__site/home";
const SITE_ANNOUNCEMENT_PATH = "/__site/announcement";
const SITE_FILE_PATH = "/__site/file";
const SITE_ITEM_LIMIT = 5;
const TRANSCRIPT_LABEL = "Transkript"; // OBS menüsündeki bağlantı adı

// Oturum verisi yalnızca sessionStorage'da tutulur ve çıkışta silinir.
// Tema ve dil tercihleri çerezdedir ve çıkışta silinmez.
const STORAGE_KEYS = {
  cookies: "obs_cookies",
  authenticated: "obs_authenticated",
};
const PREF_KEYS = {
  theme: "samu_theme",
};

const els = {
  loginSection: document.getElementById("login-section"),
  dashboardSection: document.getElementById("dashboard-section"),
  categoryHub: document.getElementById("category-hub"),
  moduleView: document.getElementById("module-view"),
  logoutBtn: document.getElementById("logout-btn"),
  themeToggle: document.getElementById("theme-toggle"),
  langButtons: Array.from(document.querySelectorAll("[data-lang]")),
  welcomeName: document.getElementById("welcome-name"),
  studentNumber: document.getElementById("student-number"),
  profileImage: document.getElementById("profile-image"),
  profileFallback: document.getElementById("profile-fallback"),
  overviewAgno: document.getElementById("overview-agno"),
  overviewRegistration: document.getElementById("overview-registration"),
  overviewTerm: document.getElementById("overview-term"),
  overviewLearning: document.getElementById("overview-learning"),
  overviewFaculty: document.getElementById("overview-faculty"),
  overviewClass: document.getElementById("overview-class"),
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
  siteNewsList: document.getElementById("site-news-list"),
  siteAnnouncementsList: document.getElementById("site-announcements-list"),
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
let transcriptObjectUrl = null;
let dashboardOverview = {};
let dashboardHomeHtml = "";
let overviewLoading = false;
let currentView = null; // { category, parsed } — dil değişince yeniden çizmek için
let siteFeed = { status: "loading", news: [], announcements: [] };
let siteFeedRequest = 0; // Çıkıştan sonra gelen eski yanıtlar yok sayılır.
let gradeCards = new Map(); // Ders → ekrandaki kartı; ortalama gelince yalnızca o kart yenilenir.
const classAverageCache = new Map(); // Yalnızca bellekte tutulur, çıkışta silinir.
let classAverageQueue = Promise.resolve();
let categoryRequest = 0; // Sayfa veya dönem değişince eski isteğin yanıtı yok sayılır.
let overviewPending = Promise.resolve();
let studentPlacementPending = null; // Sınav takvimi, bölüm ve sınıf okunana kadar bu isteği bekler.

function getStoredCookies() {
  return sessionStorage.getItem(STORAGE_KEYS.cookies) || "";
}

function getTheme() {
  return document.body.dataset.theme === "dark" ? "dark" : "light";
}

function applyTheme(theme) {
  const isDark = theme === "dark";
  document.body.dataset.theme = isDark ? "dark" : "light";
  els.themeToggle.textContent = isDark ? t("Açık tema") : t("Koyu tema");
  els.themeToggle.setAttribute("aria-pressed", String(isDark));
}

function updateLangButtons() {
  const current = getLang();
  for (const button of els.langButtons) {
    const active = button.dataset.lang === current;
    button.setAttribute("aria-pressed", String(active));
    button.classList.toggle("is-active", active);
  }
}

function renderOverview() {
  els.welcomeName.textContent = dashboardOverview.name || t("Öğrenci");
  // Öğrenci numarası etiketi seçili dile göre yazılır.
  const number = dashboardOverview.studentNumber || "";
  els.studentNumber.textContent = number ? `${t("Öğrenci Numarası")}: ${number}` : "";
  els.studentNumber.classList.toggle("hidden", !number);
  const fields = [
    [els.overviewAgno, "agno"],
    [els.overviewRegistration, "registrationDate"],
    [els.overviewTerm, "activeTerm"],
    [els.overviewLearning, "learningInfo"],
  ];
  for (const [element, key] of fields) {
    element.textContent = dashboardOverview[key] || t(overviewLoading ? "Yükleniyor…" : "OBS verisi yok");
  }
  els.overviewFaculty.textContent = dashboardOverview.faculty || "";
  els.overviewFaculty.classList.toggle("hidden", !dashboardOverview.faculty);
  const { classYear } = dashboardOverview;
  els.overviewClass.textContent = classYear
    ? t("{n}. sınıf", { n: classYear })
    : t(overviewLoading ? "Yükleniyor…" : "OBS verisi yok");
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
  const name = overview.name || t("Öğrenci");
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toLocaleUpperCase("tr-TR");
  els.profileFallback.textContent = initials || "Ö";
  void setProfilePhoto(overview.photoSrc);
  dashboardOverview = Object.fromEntries(Object.entries({ ...dashboardOverview, ...overview }).filter(([, value]) => Boolean(value)));
  renderOverview();
  return overview;
}

// Fakülte ve sınıf bilgisi. Bulunamayan alan boş bırakılır.
async function loadStudentPlacement(homeHtml) {
  const fetchPage = async (path) => (await obsFetch(path, { method: "GET", refererPath: INDEX_PATH })).response.text();
  const readClassYear = async () => {
    const direct = parseStudentClassYear(await fetchPage(GENERAL_INFO_PATH));
    if (direct) return direct;
    // Bazı OBS sayfaları yalnızca menü bağlantısından açılır.
    const { link } = await findMenuLink("Genel Bilgiler");
    return link ? parseStudentClassYear(await fetchPage(link.path)) : "";
  };
  const readAdvisor = async () => parsePortalPage(await fetchPage(CATEGORIES.advisor.path), "advisor");
  const readFaculty = async (advisorPending) => {
    const shortName = parseStudentFaculty(homeHtml);
    if (!shortName) return "";
    // Tam ad danışman sayfasından okunur; kısaltmayla uyuşmazsa kısaltma gösterilir.
    const advisor = await advisorPending;
    return expandFacultyName(shortName, advisor.profile.find((field) => field.label === "Fakülte")?.value);
  };
  // Bölüm adı danışman sayfasındaki "Bölüm" alanından, yoksa ana sayfadaki "Fakülte/BÖLÜM" etiketinden alınır.
  const readDepartment = async (advisorPending) => {
    const advisor = await advisorPending;
    return advisor.profile.find((field) => field.label === "Bölüm")?.value || parseStudentDepartment(homeHtml);
  };
  const advisorPending = readAdvisor();
  const [classYear, faculty, department] = await Promise.allSettled([readClassYear(), readFaculty(advisorPending), readDepartment(advisorPending)]);
  return {
    classYear: classYear.value || "",
    faculty: faculty.value || parseStudentFaculty(homeHtml),
    department: department.value || parseStudentDepartment(homeHtml),
  };
}

async function loadDashboardOverview(homeHtml = dashboardHomeHtml) {
  overviewLoading = true;
  renderOverview();
  const placementPending = loadStudentPlacement(homeHtml);
  studentPlacementPending = placementPending;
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
    // Transkript bağlantısı her açılışta belge ürettiği için özet taramasına alınmaz.
    .filter((target) => matchesStudentOverview(target) && !isKnownCategory(target) && target.label !== TRANSCRIPT_LABEL)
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

  const placement = await placementPending;
  dashboardOverview = {
    ...dashboardOverview,
    ...placement,
    agno: gradeOverview.agno || enrolledOverview.agno || extraValue("agno") || dashboardOverview.agno,
    registrationDate: gradeOverview.registrationDate || enrolledOverview.registrationDate || extraValue("registrationDate") || dashboardOverview.registrationDate,
    activeTerm: (gradePage?.semesters.find((semester) => semester.value === gradePage.selectedSemester)?.label)
      || (enrolledPage?.semesters.find((semester) => semester.value === enrolledPage.selectedSemester)?.label)
      || gradeOverview.activeTerm || enrolledOverview.activeTerm || extraValue("activeTerm") || dashboardOverview.activeTerm,
    learningInfo: gradeOverview.learningInfo || enrolledOverview.learningInfo
      || enrolledPage?.courses.find((course) => course.program)?.program || extraValue("learningInfo") || dashboardOverview.learningInfo,
  };
  overviewLoading = false;
  renderOverview();
}

function createSiteItem(item, leading, meta) {
  const row = document.createElement("li");
  const link = document.createElement("a");
  link.href = item.url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.className = "hub-item flex items-center gap-2.5 px-2.5 py-2 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-700";
  const text = document.createElement("span");
  text.className = "min-w-0 flex-1";
  const title = document.createElement("span");
  title.className = "site-title text-[13px] font-semibold leading-snug text-slate-900";
  title.title = item.title;
  title.textContent = item.title;
  text.appendChild(title);
  if (meta) {
    const detail = document.createElement("span");
    detail.className = "block text-[11px] text-slate-500";
    detail.textContent = meta;
    text.appendChild(detail);
  }
  link.append(leading, text);
  row.appendChild(link);
  return row;
}

function createNewsThumb(item) {
  const frame = document.createElement("span");
  frame.className = "h-10 w-12 shrink-0 overflow-hidden rounded-md bg-slate-100";
  if (item.image) {
    const image = document.createElement("img");
    image.src = item.image;
    image.alt = "";
    image.loading = "lazy";
    image.referrerPolicy = "no-referrer";
    image.className = "h-full w-full object-cover";
    image.addEventListener("error", () => image.remove());
    frame.appendChild(image);
  }
  return frame;
}

function createDateBadge(item) {
  const badge = document.createElement("span");
  badge.className = "tile tile-violet flex h-10 w-12 shrink-0 flex-col items-center justify-center rounded-md";
  const day = document.createElement("span");
  day.className = "text-sm font-bold leading-none";
  day.textContent = item.day;
  const month = document.createElement("span");
  month.className = "mt-0.5 text-[10px] leading-none";
  month.textContent = item.month;
  badge.append(day, month);
  return badge;
}

function createSiteMessage(message) {
  const row = document.createElement("li");
  row.className = "p-5 text-center text-sm text-slate-500";
  row.textContent = message;
  return row;
}

function renderSiteFeed() {
  const lists = [
    [els.siteNewsList, siteFeed.news, (item) => createSiteItem(item, createNewsThumb(item), item.time)],
    [els.siteAnnouncementsList, siteFeed.announcements, (item) => createSiteItem(item, createDateBadge(item))],
  ];
  for (const [list, items, build] of lists) {
    if (siteFeed.status === "loading") {
      list.replaceChildren(createSiteMessage(t("Yükleniyor…")));
    } else if (!items.length) {
      list.replaceChildren(createSiteMessage(t(siteFeed.status === "error" ? "samsun.edu.tr içeriği alınamadı." : "Gösterilecek içerik bulunamadı.")));
    } else {
      list.replaceChildren(...items.slice(0, SITE_ITEM_LIMIT).map(build));
    }
  }
}

// Her girişte üniversite sitesinden yeniden çekilir. OBS çerezleri bu isteğe eklenmez.
function loadSiteFeed() {
  return fetchSiteFeed();
}

async function fetchSiteFeed() {
  const requestId = ++siteFeedRequest;
  siteFeed = { status: "loading", news: [], announcements: [] };
  renderSiteFeed();
  let next;
  try {
    const response = await fetch(`${WORKER_BASE_URL}${SITE_HOME_PATH}`, { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    next = { status: "ready", ...parseSiteHomeHtml(await response.text()) };
  } catch {
    next = { status: "error", news: [], announcements: [] };
  }
  if (requestId !== siteFeedRequest) return;
  siteFeed = next;
  renderSiteFeed();
}

function setStoredCookies(cookieStr) {
  if (cookieStr) {
    sessionStorage.setItem(STORAGE_KEYS.cookies, cookieStr);
  }
}

function clearSession() {
  if (history.state) history.replaceState(null, "");
  sessionStorage.removeItem(STORAGE_KEYS.cookies);
  sessionStorage.removeItem(STORAGE_KEYS.authenticated);
  activeCategoryKey = null;
  activeFormState = null;
  activeFilterValues = {};
  currentView = null;
  dashboardHomeHtml = "";
  dashboardOverview = {};
  overviewLoading = false;
  siteFeedRequest += 1;
  studentPlacementPending = null;
  overviewPending = Promise.resolve();
  categoryRequest += 1;
  classAverageCache.clear();
  gradeCards = new Map();
  siteFeed = { status: "loading", news: [], announcements: [] };
  if (profileObjectUrl) URL.revokeObjectURL(profileObjectUrl);
  profileObjectUrl = null;
  releaseTranscript();
  els.moduleContent.replaceChildren();
  els.profileImage.removeAttribute("src");
  els.profileImage.classList.add("hidden");
  els.profileFallback.classList.remove("hidden");
  els.studentNumber.textContent = "";
  els.studentNumber.classList.add("hidden");
  els.profileFallback.textContent = "Ö";
  renderOverview();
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
  els.loginSubmitBtn.textContent = isLoading ? t("Giriş yapılıyor...") : t("Giriş Yap");
}

function setModuleLoading(isLoading) {
  els.semesterSelect.disabled = isLoading;
  els.moduleLoading.classList.toggle("hidden", !isLoading);
  els.moduleContent.classList.toggle("opacity-50", isLoading);
}

function showDashboardHub() {
  categoryRequest += 1;
  activeCategoryKey = null;
  activeFormState = null;
  activeFilterValues = {};
  currentView = null;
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

// OBS giriş sonrası, otomatik gönderilen bir form içeren ara sayfa (redirect.aspx) döndürebilir.
// Ana sayfaya ulaşana kadar bu formları (en fazla birkaç kez) gönderir. Diğer formlara dokunmaz.
async function followAutoPostForms(initialHtml, initialUrl) {
  let html = initialHtml;
  let url = initialUrl;
  for (let step = 0; step < 3; step += 1) {
    const doc = parseHtml(html);
    const form = doc.querySelector("form[action]");
    if (!form || !/redirect\.aspx/i.test(form.getAttribute("action") || "")) break;

    const fields = new URLSearchParams();
    for (const input of form.querySelectorAll("input[name]")) {
      fields.set(input.name, input.value || "");
    }
    const target = new URL(form.getAttribute("action"), `${OBS_ORIGIN}${url}`);
    const result = await obsFetch(`${target.pathname}${target.search}`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: fields.toString(),
      refererPath: url,
    });
    html = await result.response.text();
    url = result.finalUrl;
  }
  return { html, finalUrl: url };
}

function releaseTranscript() {
  if (transcriptObjectUrl) URL.revokeObjectURL(transcriptObjectUrl);
  transcriptObjectUrl = null;
}

// Ara sayfa HTML dönerse içindeki yönlendirme adresini bulur.
function findPageRedirect(html, doc) {
  const script = html.match(/(?:location(?:\.href)?\s*=|location\.(?:replace|assign)\(|window\.open\()\s*['"]([^'"]+)['"]/i);
  const refresh = doc.querySelector('meta[http-equiv="refresh" i]')?.getAttribute("content")?.match(/url\s*=\s*['"]?([^'"]+)/i);
  const frame = doc.querySelector('iframe[src*=".aspx"]')?.getAttribute("src");
  return script?.[1] || refresh?.[1] || frame || "";
}

// OBS menüsündeki bağlantılar oturuma özeldir; her seferinde güncel menüden okunur.
async function findMenuLink(label) {
  const home = await obsFetch(INDEX_PATH, { method: "GET", refererPath: LOGIN_PATH });
  const landed = await followAutoPostForms(await home.response.text(), home.finalUrl);
  const homeDoc = parseHtml(landed.html);
  if (isLoginPage(homeDoc, landed.finalUrl)) return { expired: true };

  const findLink = (html, base) => extractNavigationTargets(parseHtml(html), base)
    .find((target) => target.label === label);
  let link = findLink(landed.html, landed.finalUrl) || findLink(dashboardHomeHtml, INDEX_PATH);
  if (!link) {
    // Menü bir iç çerçevede olabilir.
    const frames = extractNavigationTargets(homeDoc, landed.finalUrl).filter((target) => target.label.startsWith("iframe:")).slice(0, 3);
    for (const frame of frames) {
      const page = await obsFetch(frame.path, { method: "GET", refererPath: INDEX_PATH });
      link = findLink(await page.response.text(), page.finalUrl);
      if (link) break;
    }
  }
  return { link };
}

// OBS'nin ürettiği orijinal transkript PDF'ini alır. Bağlantı oturuma özel olduğu için
// güncel menüden okunur; belge yalnızca bellekte tutulur.
async function loadTranscript() {
  releaseTranscript();
  const { expired, link } = await findMenuLink(TRANSCRIPT_LABEL);
  if (expired) return { expired: true };
  if (!link) throw new Error(t("Transkript bağlantısı OBS menüsünde bulunamadı."));

  let path = link.path;
  let referer = INDEX_PATH;
  for (let step = 0; step < 4 && path; step += 1) {
    const { response, finalUrl } = await obsFetch(path, { method: "GET", refererPath: referer });
    const bytes = await response.arrayBuffer();
    if (response.ok && new TextDecoder().decode(bytes.slice(0, 5)) === "%PDF-") {
      // Tür sabitlenir: içerik hiçbir koşulda sayfa olarak çalıştırılmaz.
      transcriptObjectUrl = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
      return { hasData: true, url: transcriptObjectUrl };
    }
    const followed = await followAutoPostForms(new TextDecoder().decode(bytes), finalUrl);
    const doc = parseHtml(followed.html);
    if (isLoginPage(doc, followed.finalUrl)) return { expired: true };
    const next = findPageRedirect(followed.html, doc);
    const target = next ? new URL(next, `${OBS_ORIGIN}${followed.finalUrl}`) : null;
    path = target?.origin === OBS_ORIGIN ? `${target.pathname}${target.search}` : "";
    referer = followed.finalUrl;
  }
  throw new Error(t("OBS transkript belgesi döndürmedi."));
}

function renderTranscriptContent(parsed) {
  const card = document.createElement("section");
  card.className = "overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200";

  const actions = document.createElement("div");
  actions.className = "flex flex-wrap items-center gap-2 border-b border-slate-100 p-4";
  const linkClass = "rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700";
  const open = document.createElement("a");
  open.href = parsed.url;
  open.target = "_blank";
  open.rel = "noopener";
  open.className = linkClass;
  open.textContent = t("Belgeyi aç");
  const download = document.createElement("a");
  download.href = parsed.url;
  download.download = "transkript.pdf";
  download.className = linkClass;
  download.textContent = t("İndir");
  actions.append(open, download);

  // Mobil tarayıcılar PDF'i sayfa içinde gösteremeyebilir; orada yalnızca düğmeler kalır.
  const preview = document.createElement("iframe");
  preview.src = parsed.url;
  preview.title = t("Transkript");
  preview.className = "hidden h-[75vh] w-full sm:block";

  card.append(actions, preview);
  els.moduleContent.appendChild(card);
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

function isSecurityQuestionError(doc) {
  const message = doc.getElementById("lblSonuclar")?.textContent?.toLocaleLowerCase("tr-TR") || "";
  return /güvenlik|captcha|doğrulama kodu/.test(message);
}

async function loadCaptchaImage() {
  const { response } = await obsFetch(`${CAPTCHA_PATH}?t=${Date.now()}`, {
    method: "GET",
    refererPath: LOGIN_PATH,
  });

  if (!response.ok) {
    throw new Error(t("Güvenlik kodu yüklenemedi (HTTP {status}).", { status: response.status }));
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
      throw new Error(t("OBS giriş sayfası alınamadı (HTTP {status}).", { status: response.status }));
    }
    const html = await response.text();
    const doc = parseHtml(html);
    loginHiddenTokens = extractHiddenTokens(doc);
    await loadCaptchaImage();
  } catch (err) {
    showError(err.message || t("OBS bağlantısı başlatılamadı."));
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

// ---------------------------------------------------------------------------
// Görünüm yardımcıları
// ---------------------------------------------------------------------------

// Harf notu rengi başarıya göre: AA/BA yeşil, BB turkuaz, CB sarı, CC turuncu, DC/DD pembe-kırmızı, başarısız kırmızı.
const LETTER_TONES = {
  green: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  teal: "bg-teal-50 text-teal-700 ring-teal-200",
  yellow: "bg-yellow-50 text-yellow-800 ring-yellow-300",
  orange: "bg-orange-50 text-orange-700 ring-orange-200",
  rose: "bg-rose-50 text-rose-700 ring-rose-200",
  red: "bg-red-50 text-red-700 ring-red-200",
  neutral: "bg-slate-100 text-slate-600 ring-slate-200",
};

function getLetterBadgeClasses(letter) {
  const tones = {
    AA: "green", BA: "green",
    BB: "teal",
    CB: "yellow",
    CC: "orange",
    DC: "rose", DD: "rose",
    FD: "red", FF: "red", FZ: "red", DZ: "red", YZ: "red",
  };
  return LETTER_TONES[tones[(letter || "").toUpperCase()] || "neutral"];
}

function getStatusPillClasses(resultStatus, passStatus) {
  const passLower = (passStatus || "").toLowerCase();
  if (passLower.includes("geçti")) {
    return "bg-emerald-50 text-emerald-700";
  }
  if (passLower.includes("kaldı") || passLower.includes("devamsız")) {
    return "bg-red-50 text-red-700";
  }
  if ((resultStatus || "").toLowerCase().includes("sonuçlandırılmadı")) {
    return "bg-amber-50 text-amber-700";
  }
  return "bg-slate-100 text-slate-600";
}

function createEmptyBox(message) {
  const box = document.createElement("div");
  box.className = "flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center";

  const icon = document.createElement("span");
  icon.className = "flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-500";
  icon.setAttribute("aria-hidden", "true");
  icon.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="h-6 w-6"><path stroke-linecap="round" stroke-linejoin="round" d="M4 13.5V18a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4.5M4 13.5 6.5 5.8A2 2 0 0 1 8.4 4.5h7.2a2 2 0 0 1 1.9 1.3L20 13.5M4 13.5h4.5l1 2h5l1-2H20"/></svg>';

  const text = document.createElement("p");
  text.className = "max-w-sm text-sm text-slate-600";
  text.textContent = message;

  box.append(icon, text);
  return box;
}

const STAT_ICONS = {
  courses: { color: "text-blue-600", path: '<path stroke-linecap="round" stroke-linejoin="round" d="M5 4.5A2.5 2.5 0 0 1 7.5 2H19v17H7.5A2.5 2.5 0 0 0 5 21.5V4.5Z"/><path stroke-linecap="round" d="M5 19.5A2.5 2.5 0 0 1 7.5 17H19"/>' },
  credits: { color: "text-teal-600", path: '<circle cx="12" cy="12" r="8.5"/><path stroke-linecap="round" d="M15 9.2c-.5-.9-1.6-1.4-3-1.4-1.7 0-3 .8-3 2.1 0 3 6 1.5 6 4.4 0 1.2-1.4 2-3 2-1.5 0-2.6-.6-3.1-1.6M12 6.5v1.2M12 16.3v1.2"/>' },
  akts: { color: "text-violet-600", path: '<circle cx="12" cy="9" r="5.5"/><path stroke-linejoin="round" d="M8.5 13.5 7 21l5-2.5 5 2.5-1.5-7.5"/>' },
  graded: { color: "text-emerald-600", path: '<circle cx="12" cy="12" r="8.5"/><path stroke-linecap="round" stroke-linejoin="round" d="M8.5 12.2l2.4 2.4 4.6-4.8"/>' },
};

function createStatBox(label, value, iconKey) {
  const box = document.createElement("div");
  box.className = "rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200";

  const valueEl = document.createElement("div");
  valueEl.className = "text-2xl font-bold tracking-tight text-slate-900";
  valueEl.textContent = String(value);

  const labelEl = document.createElement("div");
  labelEl.className = "mt-1 flex items-center gap-1.5 text-sm text-slate-500";
  const icon = STAT_ICONS[iconKey];
  if (icon) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("class", `h-4 w-4 shrink-0 ${icon.color}`);
    svg.innerHTML = icon.path;
    labelEl.appendChild(svg);
  }
  const text = document.createElement("span");
  text.textContent = label;
  labelEl.appendChild(text);

  box.append(valueEl, labelEl);
  return box;
}

function createChip(label, value, { strong = false } = {}) {
  const chip = document.createElement("span");
  chip.className = "inline-flex items-center gap-1.5 rounded-lg bg-slate-50 px-2.5 py-1 text-xs ring-1 ring-inset ring-slate-200";

  const labelEl = document.createElement("span");
  labelEl.className = "text-slate-500";
  labelEl.textContent = `${label}:`;

  const valueEl = document.createElement("span");
  valueEl.className = strong ? "font-semibold text-slate-900" : "font-medium text-slate-800";
  valueEl.textContent = value;

  chip.append(labelEl, valueEl);
  return chip;
}

function createLetterBadge(letter, { small = false } = {}) {
  const badge = document.createElement("div");
  badge.className = `flex ${small ? "h-9 w-9 text-sm" : "h-12 w-12 text-base"} shrink-0 items-center justify-center rounded-xl font-bold ring-1 ring-inset ${getLetterBadgeClasses(letter)}`;
  badge.textContent = letter || "--";
  return badge;
}

// Not değeri: küçük etiket, altında büyük rakam. Girilmemiş not soluk görünür.
function createScore(label, value, { quiet = false, classAverage = "" } = {}) {
  const score = document.createElement("div");
  const labelEl = document.createElement("span");
  labelEl.className = "block text-xs text-slate-500";
  labelEl.textContent = label;
  const valueEl = document.createElement("span");
  const missing = !value || value === "--";
  const tone = missing ? "font-semibold text-slate-400" : "font-bold text-slate-900";
  valueEl.className = `block tabular-nums leading-tight ${quiet ? "text-lg" : "text-3xl"} ${tone}`;
  valueEl.textContent = value || "--";
  score.append(labelEl, valueEl);
  if (classAverage) {
    const averageEl = document.createElement("span");
    averageEl.className = "mt-0.5 block whitespace-nowrap text-xs tabular-nums text-slate-500";
    averageEl.textContent = `${t("Sınıf ort.")} ${classAverage}`;
    score.appendChild(averageEl);
  }
  return score;
}

// ---------------------------------------------------------------------------
// Modül görünümleri
// ---------------------------------------------------------------------------

// Sınıf ortalamaları OBS'de her dersin ayrı "İstatistik" sayfasındadır. Notlar gösterildikten sonra
// sırayla okunur: OBS seçilen dersi oturumda tuttuğu için iki paralel istek bile yanlış dersi döndürür
// ve oturumu kapatır. Dönem hızlıca değişirse yeni yükleme de öncekinin bitmesini bekler.
function loadClassAverages(parsed) {
  classAverageQueue = classAverageQueue.then(() => readClassAverages(parsed)).catch(() => {});
  return classAverageQueue;
}

async function readClassAverages(parsed) {
  const isCurrent = () => currentView?.parsed === parsed && activeCategoryKey === "grades";
  const { path } = CATEGORIES.grades;
  let failed = false;

  for (const course of parsed.courses) {
    if (!isCurrent()) return;
    const hasGrade = [course.average, ...course.exams.map((exam) => exam.score)].some((value) => value && value !== "--");
    if (!course.statsTarget || !hasGrade) continue;
    const cacheKey = [parsed.selectedSemester, course.code, course.branch, ...course.exams.map((exam) => exam.score), course.average].join("|");
    let stats = classAverageCache.get(cacheKey);
    if (!stats) {
      try {
        const popup = await obsFetch(path, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            ...parsed.formState,
            cmbDonemler: parsed.selectedSemester,
            __EVENTTARGET: course.statsTarget,
            __EVENTARGUMENT: "",
          }).toString(),
          refererPath: path,
        });
        const popupHtml = await popup.response.text();
        if (!isCurrent()) return;
        const link = parseGradeStatsLink(popupHtml);
        if (!link) {
          // Not listesi dönmediyse oturum kapanmıştır; kalan dersler için istek atılmaz.
          if (!popup.response.ok || !parseHtml(popupHtml).querySelector("#grd_not_listesi")) {
            failed = true;
            break;
          }
          continue;
        }
        const target = new URL(link, `${OBS_ORIGIN}${path}`);
        if (target.origin !== OBS_ORIGIN) continue;
        const page = await obsFetch(`${target.pathname}${target.search}`, { method: "GET", refererPath: path });
        stats = parseGradeStatsHtml(await page.response.text());
      } catch {
        failed = true;
        break;
      }
      if (!isCurrent()) return;
      // Başka bir dersin sayfası geldiyse yanlış ortalama göstermektense hiç gösterilmez.
      if (stats.code !== course.code) {
        failed = true;
        continue;
      }
      classAverageCache.set(cacheKey, stats);
    }
    course.classAverages = stats;
    const card = createGradeCard(course);
    gradeCards.get(course)?.replaceWith(card);
    gradeCards.set(course, card);
  }
  if (failed && isCurrent()) showStatus(t("Sınıf ortalamalarının bir kısmı alınamadı."));
}

function renderGradesContent(parsed) {
  els.moduleCount.textContent = t("{n} ders", { n: parsed.courses.length });
  if (parsed.courses.length === 0) {
    els.moduleContent.appendChild(createEmptyBox(t("Bu dönem için not kaydı bulunamadı.")));
    return;
  }

  const list = document.createElement("div");
  list.className = "grid gap-3 lg:grid-cols-2";

  gradeCards = new Map(parsed.courses.map((course) => [course, createGradeCard(course)]));
  list.append(...gradeCards.values());
  els.moduleContent.appendChild(list);
}

function createGradeCard(course) {
  const card = document.createElement("article");
  card.className = "flex min-w-0 flex-col rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200";

  const header = document.createElement("div");
  header.className = "flex items-start justify-between gap-3";

  const identity = document.createElement("div");
  identity.className = "min-w-0";
  const courseName = document.createElement("h3");
  courseName.className = "text-base font-semibold leading-snug text-slate-900";
  courseName.textContent = course.name;
  const meta = document.createElement("p");
  meta.className = "mt-0.5 text-xs text-slate-500";
  meta.textContent = `${course.code}, ${t("Şube")} ${course.branch}`;
  identity.append(courseName, meta);

  const statusPill = document.createElement("span");
  statusPill.className = `shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${getStatusPillClasses(course.resultStatus, course.passStatus)}`;
  statusPill.textContent = course.passStatus && course.passStatus !== "--"
    ? `${course.resultStatus} · ${course.passStatus}`
    : course.resultStatus;
  header.append(identity, statusPill);

  // Notlar kartın altında aynı hizada durur; solda sınavlar, sağda ortalama ve harf notu.
  const scores = document.createElement("div");
  scores.className = "mt-auto pt-3";
  const row = document.createElement("div");
  row.className = "flex items-end justify-between gap-3 border-t border-slate-100 pt-3";

  const exams = document.createElement("div");
  exams.className = "flex min-w-0 flex-wrap items-start gap-x-4 gap-y-2";
  for (const exam of course.exams) {
    exams.appendChild(createScore(t(exam.label), exam.score, { classAverage: course.classAverages?.exams[examKey(exam.label)] }));
  }
  if (course.exams.length === 0) {
    const empty = document.createElement("p");
    empty.className = "text-xs text-slate-500";
    empty.textContent = t("Henüz sınav notu girilmedi");
    exams.appendChild(empty);
  }

  const result = document.createElement("div");
  result.className = "flex shrink-0 items-end gap-3";
  result.append(
    createScore(t("Ortalama"), course.average || "--", { quiet: true, classAverage: course.classAverages?.overall }),
    createLetterBadge(course.letterGrade, { small: true }),
  );

  row.append(exams, result);
  scores.appendChild(row);
  card.append(header, scores);
  return card;
}

function renderEnrolledContent(parsed) {
  els.moduleCount.textContent = t("{n} ders", { n: parsed.summary.totalCourses });

  const statsGrid = document.createElement("div");
  statsGrid.className = "grid grid-cols-2 gap-3 sm:grid-cols-4";
  statsGrid.append(
    createStatBox(t("Toplam Ders"), parsed.summary.totalCourses, "courses"),
    createStatBox(t("Toplam Kredi"), parsed.summary.totalCredits, "credits"),
    createStatBox(t("Toplam AKTS"), parsed.summary.totalAkts, "akts"),
    createStatBox(t("Sonuçlanan"), parsed.summary.gradedCourses, "graded")
  );
  els.moduleContent.appendChild(statsGrid);

  if (parsed.courses.length === 0) {
    els.moduleContent.appendChild(createEmptyBox(t("Bu dönem için alınan ders bulunamadı.")));
    return;
  }

  const list = document.createElement("div");
  list.className = "grid gap-3 sm:grid-cols-2 lg:grid-cols-3";

  for (const course of parsed.courses) {
    const card = document.createElement("article");
    card.className = "flex min-w-0 flex-col rounded-xl bg-white p-3 shadow-sm ring-1 ring-slate-200";

    const topRow = document.createElement("div");
    topRow.className = "flex items-center justify-between gap-3";

    const codeBadge = document.createElement("span");
    codeBadge.className = "min-w-0 break-words rounded-md bg-white px-2 py-0.5 font-mono text-xs font-semibold text-slate-700 ring-1 ring-inset ring-slate-200";
    codeBadge.textContent = course.code;

    topRow.append(codeBadge, createLetterBadge(course.grade, { small: true }));

    const title = document.createElement("h3");
    title.className = "mt-1.5 text-sm font-semibold leading-snug text-slate-900";
    title.textContent = course.name;
    card.append(topRow, title);

    const owner = document.createElement("p");
    owner.className = "mt-0.5 text-xs leading-snug text-slate-600";
    owner.textContent = [course.instructor, course.program].filter(Boolean).join(" · ");
    card.appendChild(owner);

    // Alt bilgiler kart yüksekliği farklı olsa da aynı hizada durur.
    const details = document.createElement("div");
    details.className = "mt-auto flex flex-wrap gap-1.5 pt-2";
    details.append(
      createChip(t("Şube"), course.branch || "--"),
      createChip(t("Kredi"), course.credit),
      createChip(t("AKTS"), course.akts),
      createChip("T+U", course.tu)
    );

    card.appendChild(details);
    list.appendChild(card);
  }

  els.moduleContent.appendChild(list);
}

// Sınav takvimi OBS'den değil, öğrencinin kendi bölümünün sitesindeki duyurulardan okunur.
// Duyurudaki Excel tablosu indirilir ve yalnızca öğrencinin sınıfının (satır rengi) sınavları gösterilir.
function isExamScheduleTitle(title) {
  const text = title.toLocaleLowerCase("tr-TR");
  if (/yüksek lisans|doktora|lisansüstü|mazeret|sonuç/.test(text)) return false;
  return text.includes("sınav") && (text.includes("takvim") || text.includes("program"));
}

async function fetchSiteText(path, url) {
  const response = await fetch(`${WORKER_BASE_URL}${path}?url=${encodeURIComponent(url)}`, { cache: "no-store" });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response;
}

async function loadExamSchedule() {
  const placement = await (studentPlacementPending || loadStudentPlacement(dashboardHomeHtml));
  const { classYear, department } = placement;
  if (!department) return { hasData: true, state: "noDepartment" };
  const site = findDepartmentSite(department);
  if (!site) return { hasData: true, state: "noSite", department };
  if (!classYear) return { hasData: true, state: "noClass", department };
  const student = { classYear, department: site.name };

  const listResponse = await fetchSiteText(SITE_ANNOUNCEMENT_PATH, `${site.origin}/k/duyurular/`);
  const matches = parseDepartmentAnnouncementsHtml(await listResponse.text())
    .filter((item) => isExamScheduleTitle(item.title));
  if (!matches.length) return { hasData: true, state: "none", student };

  // Liste yeniden eskiye gelir. En yeni duyurunun dönemine ait takvimlerin hepsi, eskiden yeniye gösterilir.
  const term = examTerm(matches[0].title);
  const announcements = matches.filter((item) => examTerm(item.title) === term).reverse();

  // Tek bir duyurunun alınamaması diğer takvimleri gizlemesin; hiçbiri alınamazsa hata gösterilir.
  const results = await Promise.allSettled(announcements.map((item) => loadExamAnnouncement(item, classYear)));
  if (results.every((result) => result.status === "rejected")) throw results[0].reason;
  const schedules = results.map((result, i) => result.status === "fulfilled" ? result.value : { announcement: announcements[i], failed: true });
  return { hasData: true, state: "found", student, schedules };
}

// Başlıktaki "2026-2027 ... Güz" bilgisinden dönemi çıkarır; yazılmamışsa boş döner.
function examTerm(title) {
  const text = title.toLocaleLowerCase("tr-TR");
  return [text.match(/\d{4}\s*-\s*\d{4}/)?.[0].replace(/\s/g, ""), text.match(/güz|bahar|yaz/)?.[0]].filter(Boolean).join(" ");
}

async function loadExamAnnouncement(announcement, classYear) {
  const pageResponse = await fetchSiteText(SITE_ANNOUNCEMENT_PATH, announcement.url);
  const { links } = parseSiteAnnouncementHtml(await pageResponse.text());
  const file = links.find((link) => /\.xlsx(?:$|\?)/i.test(link.url));
  if (!file) return { announcement };

  const fileResponse = await fetchSiteText(SITE_FILE_PATH, file.url);
  const table = parseExamTableRows(await readXlsxRows(await fileResponse.arrayBuffer()), classYear);
  return { announcement, file, table };
}

function createAnnouncementBlock(block) {
  if (block.type === "table") {
    const scroll = document.createElement("div");
    scroll.className = "overflow-x-auto rounded-xl ring-1 ring-slate-200";
    const table = document.createElement("table");
    table.className = "min-w-full text-left text-sm";
    if (block.headers.length) {
      const thead = document.createElement("thead");
      thead.className = "bg-slate-50 text-xs font-semibold text-slate-600";
      const headRow = document.createElement("tr");
      for (const header of block.headers) {
        const th = document.createElement("th");
        th.className = "whitespace-nowrap px-4 py-2.5";
        th.textContent = header;
        headRow.appendChild(th);
      }
      thead.appendChild(headRow);
      table.appendChild(thead);
    }
    const tbody = document.createElement("tbody");
    tbody.className = "divide-y divide-slate-100 text-slate-700";
    for (const cells of block.rows) {
      const tr = document.createElement("tr");
      for (const cell of cells) {
        const td = document.createElement("td");
        td.className = "px-4 py-2.5 align-top";
        td.textContent = cell;
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    scroll.appendChild(table);
    return scroll;
  }
  if (block.type === "list") {
    const list = document.createElement("ul");
    list.className = "list-disc space-y-1 pl-5 text-sm text-slate-700";
    for (const item of block.items) {
      const li = document.createElement("li");
      li.textContent = item;
      list.appendChild(li);
    }
    return list;
  }
  const paragraph = document.createElement(block.heading ? "h3" : "p");
  paragraph.className = block.heading ? "text-base font-semibold text-slate-900" : "text-sm leading-relaxed text-slate-700";
  paragraph.textContent = block.text;
  return paragraph;
}

// Sınıfın tablodaki rengiyle uyumlu hafif tonlar: sarı 1., turuncu 2., yeşil 3., mavi 4. sınıf.
const EXAM_TINTS = {
  1: { row: "bg-yellow-50/70", time: "bg-yellow-100 text-yellow-900", head: "bg-yellow-50 text-yellow-900" },
  2: { row: "bg-orange-50/70", time: "bg-orange-100 text-orange-900", head: "bg-orange-50 text-orange-900" },
  3: { row: "bg-emerald-50/70", time: "bg-emerald-100 text-emerald-900", head: "bg-emerald-50 text-emerald-900" },
  4: { row: "bg-sky-50/70", time: "bg-sky-100 text-sky-900", head: "bg-sky-50 text-sky-900" },
};

function createExamRow(exam, tint, isPast) {
  const row = document.createElement("li");
  row.className = `flex items-stretch gap-3 p-3 ${tint.row}${isPast ? " opacity-55" : ""}`;

  const time = document.createElement("div");
  time.className = `flex w-16 shrink-0 flex-col items-center justify-center rounded-lg px-1 py-2 text-center ${tint.time}`;
  const clock = document.createElement("span");
  clock.className = "text-base font-bold leading-none";
  clock.textContent = exam.time || "--:--";
  time.appendChild(clock);
  if (exam.duration) {
    const duration = document.createElement("span");
    duration.className = "mt-1 text-[11px] leading-none opacity-80";
    duration.textContent = t("{n} dk", { n: exam.duration });
    time.appendChild(duration);
  }

  const body = document.createElement("div");
  body.className = "min-w-0 flex-1";
  const title = document.createElement("h4");
  title.className = "text-base font-semibold leading-snug text-slate-900";
  title.textContent = exam.name;
  const isHomework = (exam.type || "").toLocaleLowerCase("tr-TR").includes("ödev");
  const kindBadge = document.createElement("span");
  kindBadge.className = `mb-1 inline-block rounded-md px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide ${isHomework ? "bg-violet-100 text-violet-800" : tint.time}`;
  kindBadge.textContent = isHomework ? t("Ödev/Proje") : t("Sınav");
  const sub = document.createElement("p");
  sub.className = "mt-0.5 text-xs leading-snug text-slate-600";
  sub.textContent = [exam.code, exam.instructor].filter(Boolean).join(" · ");
  const chips = document.createElement("div");
  chips.className = "mt-1.5 flex flex-wrap gap-1.5";
  if (exam.room && !isHomework) chips.appendChild(createChip(t("Derslik"), exam.room, { strong: true }));
  if (exam.proctors) chips.appendChild(createChip(t("Gözetmen"), exam.proctors));
  body.append(kindBadge, title, sub, chips);

  row.append(time, body);
  return row;
}

// Aynı güne düşen sınavlar tek başlık altında toplanır; başlıkta gün adı ve kalan süre yazar.
function createExamDay(date, exams, tint, todayKey) {
  const section = document.createElement("section");
  section.className = "overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200";
  const isPast = Boolean(date) && date < todayKey;

  const head = document.createElement("header");
  head.className = `flex items-center justify-between gap-3 px-4 py-2.5 ${tint.head}`;
  const day = date ? new Date(`${date}T00:00:00`) : null;
  const locale = getLang() === "en" ? "en-GB" : "tr-TR";
  const label = document.createElement("h3");
  label.className = "text-sm font-semibold";
  label.textContent = day ? day.toLocaleDateString(locale, { day: "numeric", month: "long", weekday: "long" }) : t("Tarih belirtilmemiş");

  const diff = day ? Math.round((day - new Date(`${todayKey}T00:00:00`)) / 86400000) : null;
  const badge = document.createElement("span");
  badge.className = "shrink-0 rounded-full bg-white/70 px-2.5 py-0.5 text-xs font-semibold";
  badge.textContent = diff === null ? "" : diff === 0 ? t("Bugün") : diff === 1 ? t("Yarın") : diff > 1 ? t("{n} gün sonra", { n: diff }) : t("Geçti");
  head.append(label, badge);

  const list = document.createElement("ul");
  list.className = "divide-y divide-slate-100";
  list.append(...exams.map((exam) => createExamRow(exam, tint, isPast)));
  section.append(head, list);
  return section;
}

function renderExamContent(parsed) {
  const messages = {
    noDepartment: "Bölümün OBS'den okunamadığı için sınav takvimi bulunamadı.",
    noSite: "Bölümün ({department}) internet sitesi tanımlı olmadığı için sınav takvimi bulunamadı.",
    noClass: "Sınıfın OBS'den okunamadığı için sınav takvimi bulunamadı.",
    none: "Bölümün sitesinde henüz sınav takvimi duyurulmadı.",
  };
  if (messages[parsed.state]) {
    els.moduleContent.appendChild(createEmptyBox(t(messages[parsed.state], { department: parsed.department })));
    return;
  }

  // Takvimler kapalı başlıklar olarak listelenir; öğrenci yalnızca istediğini açar.
  const wrap = document.createElement("div");
  wrap.className = "space-y-3";
  wrap.append(...parsed.schedules.map((schedule) => createExamSchedule(schedule, parsed.student)));
  els.moduleContent.appendChild(wrap);
}

function createChevron() {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "h-5 w-5 shrink-0 text-slate-500 transition-transform group-open:rotate-180");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", "M6 9l6 6 6-6");
  svg.appendChild(path);
  return svg;
}

function createExamSchedule(schedule, student) {
  const { announcement, file, table, failed } = schedule;
  const details = document.createElement("details");
  details.className = "group";
  // Açık takvim, dil değişince yeniden çizimde de açık kalır.
  details.open = Boolean(schedule.open);
  details.addEventListener("toggle", () => { schedule.open = details.open; });
  const card = document.createElement("summary");
  card.className = "flex cursor-pointer list-none items-center justify-between gap-3 rounded-2xl border-l-4 border-blue-700 bg-white p-4 shadow-sm ring-1 ring-slate-200 transition hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 [&::-webkit-details-marker]:hidden";
  const heading = document.createElement("div");
  heading.className = "min-w-0";
  const section = document.createElement("div");
  section.className = "space-y-3 pt-3";
  details.append(card, section);
  const title = document.createElement("h3");
  title.className = "text-lg font-bold leading-snug text-slate-900";
  title.textContent = announcement.title;
  const meta = document.createElement("p");
  meta.className = "mt-0.5 text-xs text-slate-600";
  meta.textContent = `${student.department} · ${t("{n}. sınıf", { n: student.classYear })}`;
  const links = document.createElement("div");
  links.className = "flex flex-wrap gap-x-4 gap-y-1 px-1";
  for (const [label, url] of [[t("Duyuruyu bölüm sitesinde aç"), announcement.url], file && [t("Sınav takvimini indir"), file.url]].filter(Boolean)) {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";
    anchor.className = "text-sm font-semibold text-blue-700 hover:underline";
    anchor.textContent = label;
    links.appendChild(anchor);
  }
  heading.append(title, meta);
  card.append(heading, createChevron());
  section.appendChild(links);

  if (failed) {
    section.appendChild(createEmptyBox(t("Bu sınav takvimi alınamadı. Duyuruyu bölüm sitesinden açabilirsin.")));
    return details;
  }
  if (!table?.found) {
    section.appendChild(createEmptyBox(t("Duyuruda okunabilir bir sınav tablosu (Excel) bulunamadı. Duyuruyu bölüm sitesinden açabilirsin.")));
    return details;
  }
  if (table.exams.length === 0) {
    section.appendChild(createEmptyBox(t("Bu tabloda {n}. sınıf için sınav bulunamadı.", { n: student.classYear })));
    return details;
  }
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const days = new Map();
  for (const exam of table.exams) days.set(exam.date, [...(days.get(exam.date) || []), exam]);
  const tint = EXAM_TINTS[student.classYear] || EXAM_TINTS[1];
  for (const [date, exams] of days) section.appendChild(createExamDay(date, exams, tint, today));
  return details;
}

function renderPortalContent(parsed) {
  const count = parsed.profile.length || parsed.count;
  els.moduleCount.textContent = parsed.profile.length ? t("{n} bilgi", { n: count }) : t("{n} kayıt", { n: count });

  if (parsed.profile.length) {
    // Tek kutu, her satırda solda etiket ve sağda değer.
    const profile = document.createElement("dl");
    profile.className = "divide-y divide-slate-200 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200";
    for (const item of parsed.profile) {
      const row = document.createElement("div");
      row.className = "flex flex-col gap-1 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-6";
      const label = document.createElement("dt");
      label.className = "text-sm text-slate-500";
      label.textContent = t(item.label);
      const value = document.createElement("dd");
      value.className = "break-words text-base font-medium text-slate-900 sm:text-right";
      value.textContent = item.value;
      row.append(label, value);
      profile.appendChild(row);
    }
    els.moduleContent.appendChild(profile);
  }

  if (parsed.tables.length === 0 && parsed.profile.length === 0) {
    els.moduleContent.appendChild(createEmptyBox(t("Bu sayfada gösterilecek kayıt bulunamadı.")));
    return;
  }

  for (const tableData of parsed.tables) {
    const section = document.createElement("section");
    section.className = "overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200";
    if (tableData.title) {
      const heading = document.createElement("h3");
      heading.className = "border-b border-slate-100 px-5 py-4 text-base font-semibold text-slate-900";
      heading.textContent = t(tableData.title);
      section.appendChild(heading);
    }

    const scroll = document.createElement("div");
    scroll.className = "overflow-x-auto";
    const table = document.createElement("table");
    table.className = "min-w-full text-left text-sm";
    if (tableData.headers.length) {
      const thead = document.createElement("thead");
      thead.className = "bg-slate-50 text-xs font-semibold text-slate-600";
      const tr = document.createElement("tr");
      for (const header of tableData.headers) {
        const th = document.createElement("th");
        th.className = "whitespace-nowrap px-5 py-3";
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
      tr.className = "transition hover:bg-slate-50";
      for (const cell of row) {
        const td = document.createElement("td");
        td.className = "min-w-24 px-5 py-3 align-top";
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
  els.moduleCount.textContent = t("Staj kaydı");
  els.moduleContent.appendChild(createEmptyBox(t("OBS sayfasında görüntülenecek staj kaydı bulunmuyor.")));
}

// Ders Programım: yalnızca metinler çevrilir, düzen ve sınıflar değişmedi.
function renderWeeklySchedule(parsed) {
  const lessonCount = parsed.scheduleDays.reduce((total, day) => total + day.lessons.length, 0);
  const activeDays = parsed.scheduleDays.filter((day) => day.lessons.length).length;
  els.moduleCount.textContent = t("{n} ders · {m} gün", { n: lessonCount, m: activeDays });

  if (!lessonCount) {
    els.moduleContent.appendChild(createEmptyBox(t("Bu dönem için haftalık ders programı bulunamadı.")));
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
    dayName.textContent = t(day.name);
    const dayCount = document.createElement("span");
    dayCount.className = `rounded bg-white/80 px-1.5 py-0.5 text-[11px] ${colors.count}`;
    dayCount.textContent = t("{n} ders", { n: day.lessons.length });
    heading.append(dayName, dayCount);

    const lessonList = document.createElement("div");
    lessonList.className = "grid content-start gap-1.5 p-1.5";
    if (!day.lessons.length) {
      const empty = document.createElement("p");
      empty.className = "px-2 py-3 text-xs text-slate-400";
      empty.textContent = t("Ders yok");
      lessonList.appendChild(empty);
    }

    for (const lesson of day.lessons) {
      const card = document.createElement("article");
      card.className = `rounded border border-l-[3px] bg-white/90 p-2.5 ${colors.card}`;

      const timeRange = document.createElement("div");
      timeRange.className = "grid grid-cols-2 gap-2 border-b border-slate-100 pb-1.5";
      for (const [label, value] of [[t("Başlangıç"), lesson.startTime], [t("Bitiş"), lesson.endTime]]) {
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
          branch.textContent = `${t("Şube")} ${lesson.branch}`;
          codeLine.appendChild(branch);
        }
        card.appendChild(codeLine);
      }

      const name = document.createElement("h4");
      name.className = "mt-1 text-sm font-semibold leading-snug text-slate-900";
      name.textContent = lesson.name || t("Ders adı belirtilmemiş");
      card.appendChild(name);

      for (const [label, value] of [[t("Derslik"), lesson.room], [t("Öğretim elemanı"), lesson.instructor]]) {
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
    afterRender: loadClassAverages,
  },
  enrolled: {
    title: "Alınan Dersler",
    path: "/oibs/std/ogr_alinan_dersler.aspx",
    parse: parseEnrolledCoursesHtml,
    render: renderEnrolledContent,
  },
  transcript: {
    title: "Transkript",
    load: loadTranscript,
    render: renderTranscriptContent,
    hideCount: true,
  },
  calendar: {
    title: "Akademik Takvim",
    path: "/oibs/std/st_akademik_takvim.aspx",
    parse: (html) => parsePortalPage(html, "calendar"),
    render: renderPortalContent,
    hideCount: true,
  },
  advisor: {
    title: "Danışman Bilgileri",
    path: "/oibs/std/ogr_danisman.aspx",
    parse: (html) => parsePortalPage(html, "advisor"),
    render: renderPortalContent,
    hideCount: true,
  },
  exams: {
    title: "Sınav Takvimi",
    load: loadExamSchedule,
    render: renderExamContent,
    hideCount: true,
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
    // Doğrudan istek OBS'de 500 hatası verir; ilk açılış menü bağlantısından yapılır.
    menuLabel: "Bölüm Ders Programı",
    parse: (html) => parsePortalPage(html, "departmentSchedule"),
    render: renderWeeklySchedule,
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
    label.textContent = `${t(filter.label)}:`;
    const select = document.createElement("select");
    select.dataset.filterName = filter.name;
    select.className = "rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800 focus:border-blue-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700/20";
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

// Ayrıştırılmış sonucu ekrana basar. Hem ilk açılışta hem dil değişince kullanılır.
function renderParsedView(category, parsed) {
  renderSemesterSelect(parsed.semesters, parsed.selectedSemester);
  renderModuleFilters(parsed.selectOptions);

  els.moduleContent.innerHTML = "";
  if (!parsed.hasData && !parsed.isEmpty) {
    showStatus(t("{title} içeriği sayfada bulunamadı.", { title: t(category.title) }));
  } else {
    clearStatus();
  }
  category.render(parsed);
  // Bazı sayfalarda kayıt sayısı başlıkta gösterilmez.
  if (category.hideCount) els.moduleCount.textContent = "";
}

async function expireSession() {
  clearSession();
  await initLoginPage();
  showError(t("Oturum süresi doldu, lütfen tekrar giriş yapın."));
}

async function openCategory(categoryKey, { semesterValue = null, filterValues = null, filterName = null, retried = false, reopenMenu = false } = {}) {
  const category = CATEGORIES[categoryKey];
  if (!category) return;

  const requestId = ++categoryRequest;
  const isStale = () => requestId !== categoryRequest;
  if (activeCategoryKey !== categoryKey) {
    activeFilterValues = {};
    activeFormState = null;
    // Önceki sayfanın içeriği yeni başlığın altında görünmesin. Dönem değişiminde içerik yerinde kalır.
    currentView = null;
    els.moduleContent.replaceChildren();
    els.moduleCount.textContent = "";
    renderSemesterSelect();
    renderModuleFilters();
  }
  if (filterValues) activeFilterValues = { ...filterValues };
  activeCategoryKey = categoryKey;
  clearStatus();
  showModuleView(t(category.title));
  setModuleLoading(true);

  try {
    // Kendi yükleyicisi olan modüller (ör. PDF belgesi) HTML ayrıştırma akışını kullanmaz.
    if (category.load) {
      els.moduleContent.replaceChildren();
      renderSemesterSelect();
      renderModuleFilters();
      els.moduleCount.textContent = "";
      const loaded = await category.load();
      if (isStale()) return;
      if (loaded.expired) {
        await expireSession();
        return;
      }
      activeFormState = null;
      currentView = { category, parsed: loaded };
      renderParsedView(category, loaded);
      return;
    }
    let result;
    const isPostback = Boolean((semesterValue || Object.keys(activeFilterValues).length) && activeFormState);
    let menuPath = "";
    if (category.menuLabel && (!isPostback || reopenMenu)) {
      // Menü bağlantısı hedef sayfayı oturumda tutar; paralel istekler araya girerse OBS hata sayfası döndürür.
      await Promise.all([overviewPending, classAverageQueue]);
      if (isStale()) return;
      const menu = await findMenuLink(category.menuLabel);
      if (isStale()) return;
      if (menu.expired) {
        await expireSession();
        return;
      }
      menuPath = menu.link?.path || "";
    }
    if (isPostback) {
      // Hata sonrası sayfa menüden yeniden açılır, ardından aynı seçim aynı form durumuyla tekrar gönderilir.
      if (menuPath) {
        const reopened = await obsFetch(menuPath, { method: "GET", refererPath: INDEX_PATH });
        await reopened.response.text();
        if (isStale()) return;
      }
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
      result = await obsFetch(menuPath || category.path, {
        method: "GET",
        refererPath: INDEX_PATH,
      });
    }

    const html = await result.response.text();
    const doc = parseHtml(html);
    if (isStale()) return;

    if (isLoginPage(doc, result.finalUrl)) {
      await expireSession();
      return;
    }

    const parsed = category.parse(html);
    // Program/sınıf seçimi de ders de yoksa gelen sayfa ders programı değil, OBS'nin hata sayfasıdır.
    if (categoryKey === "departmentSchedule" && !parsed.hasData && !parsed.selectOptions.length) {
      if (retried) {
        // Eski seçimin programı yeni seçimin altında kalıp yanıltmasın.
        currentView = null;
        els.moduleContent.replaceChildren();
        els.moduleCount.textContent = "";
        throw new Error(t("OBS bölüm ders programını döndürmedi. Lütfen tekrar dene."));
      }
      // Kullanıcının seçtiği dönem, program ve sınıf yeniden denemede korunur.
      return openCategory(categoryKey, { semesterValue, filterValues: { ...activeFilterValues }, filterName, retried: true, reopenMenu: true });
    }
    activeFormState = parsed.formState || null;
    for (const filter of parsed.selectOptions || []) {
      // Sunucunun döndürdüğü seçim her zaman geçerlidir (ör. program değişince sınıf sıfırlanır).
      const selected = filter.options.find((option) => option.selected);
      if (selected) activeFilterValues[filter.name] = selected.value;
    }
    // Bölüm programı ilk GET'te tablo göstermeyebilir; seçili program/sınıfla bir kez daha istenir.
    if (categoryKey === "departmentSchedule" && !parsed.hasData && !isPostback && !retried && parsed.selectOptions?.length) {
      const first = parsed.selectOptions.find((filter) => filter.name === "cmbProgram") || parsed.selectOptions[0];
      return openCategory(categoryKey, { filterValues: { ...activeFilterValues }, filterName: first.name, retried: true });
    }
    currentView = { category, parsed };
    renderParsedView(category, parsed);
    void category.afterRender?.(parsed);
  } catch (err) {
    if (isStale()) return;
    showStatus(t("{title} yüklenirken hata oluştu: {msg}", { title: t(category.title), msg: err.message }));
  } finally {
    if (!isStale()) setModuleLoading(false);
  }
}

// Dil değiştiğinde açık modülü, mevcut veriyle yeniden çizer (ağ isteği yapmaz).
function rerenderCurrentView() {
  if (!currentView || els.moduleView.classList.contains("hidden")) return;
  const { category, parsed } = currentView;
  els.moduleTitle.textContent = t(category.title);
  renderParsedView(category, parsed);
}

function setLanguage(nextLang) {
  setLang(nextLang);
  updateLangButtons();
  applyStaticTranslations();
  applyTheme(getTheme());
  renderOverview();
  renderSiteFeed();
  rerenderCurrentView();
}

els.loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  clearError();

  const username = els.username.value.trim();
  const password = els.password.value;
  const secCode = els.captchaCode.value.trim();

  if (!username || !password || !secCode) {
    showError(t("Lütfen tüm alanları doldurun."));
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

    const landed = await followAutoPostForms(await response.text(), finalUrl);
    const html = landed.html;
    const doc = parseHtml(html);

    if (isLoginPage(doc, landed.finalUrl)) {
      // OBS'nin kendi hata metni yerine sade, kendi mesajımız gösterilir.
      loginHiddenTokens = extractHiddenTokens(doc);
      els.captchaCode.value = "";
      await loadCaptchaImage();
      showError(t(isSecurityQuestionError(doc)
        ? "Güvenlik sorusu hatalı."
        : "Öğrenci numarası veya şifre geçersiz."));
      return;
    }

    els.password.value = "";
    els.captchaCode.value = "";
    sessionStorage.setItem(STORAGE_KEYS.authenticated, "1");
    dashboardHomeHtml = html;
    updateDashboardOverview(html);
    showDashboardHub();
    void loadSiteFeed();
    overviewPending = loadDashboardOverview(html).catch(() => {});
  } catch (err) {
    showError(err.message || t("Giriş isteği sırasında hata oluştu."));
  } finally {
    setLoginLoading(false);
  }
});

for (const btn of document.querySelectorAll(".category-card")) {
  btn.addEventListener("click", () => {
    // Tarayıcının ve telefonun "geri" hareketi siteden çıkmak yerine ana sayfaya dönsün.
    history.pushState({ category: btn.dataset.category }, "");
    openCategory(btn.dataset.category);
  });
}

els.backToCategoriesBtn.addEventListener("click", () => {
  // Geçmişte biriken kayıt kalmaması için düğme de tarayıcının "geri"sini kullanır.
  if (history.state?.category) history.back();
  else showDashboardHub();
});

window.addEventListener("popstate", (event) => {
  // Giriş ekranındayken geçmiş hareketi görünümü değiştirmez.
  if (els.dashboardSection.classList.contains("hidden")) return;
  const category = event.state?.category;
  if (category && CATEGORIES[category]) openCategory(category);
  else showDashboardHub();
});

// Bir hizmet açıkken sayfa yenilenirse ana sayfa gösterilir; geçmiş de ana sayfaya alınır.
if (history.state?.category) history.back();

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

// Tema geçişinde tüm renkler aynı süre ve eğriyle, aynı anda değişir (CSS: html.theme-switching).
let themeSwitchTimer = 0;
els.themeToggle.addEventListener("click", () => {
  const nextTheme = getTheme() === "dark" ? "light" : "dark";
  setPref(PREF_KEYS.theme, nextTheme);
  document.documentElement.classList.add("theme-switching");
  clearTimeout(themeSwitchTimer);
  themeSwitchTimer = setTimeout(() => document.documentElement.classList.remove("theme-switching"), 1300);
  applyTheme(nextTheme);
});

for (const button of els.langButtons) {
  button.addEventListener("click", () => setLanguage(button.dataset.lang));
}

// Açılışta tercihler çerezden okunur; varsayılan açık tema ve Türkçe.
setLang(getLang());
applyStaticTranslations();
applyTheme(getPref(PREF_KEYS.theme, "light") === "dark" ? "dark" : "light");
updateLangButtons();
renderOverview();

async function bootstrap() {
  const existingCookies = getStoredCookies();
  const isAuth = sessionStorage.getItem(STORAGE_KEYS.authenticated) === "1";

  if (existingCookies && isAuth) {
    const { response, finalUrl } = await obsFetch(INDEX_PATH, {
      method: "GET",
      refererPath: LOGIN_PATH,
    });
    const landed = await followAutoPostForms(await response.text(), finalUrl);
    const html = landed.html;
    const doc = parseHtml(html);
    const alive = !isLoginPage(doc, landed.finalUrl);
    if (alive) {
      dashboardHomeHtml = html;
      updateDashboardOverview(html);
      showDashboardHub();
      void loadSiteFeed();
      overviewPending = loadDashboardOverview().catch(() => {});
    } else {
      clearSession();
      await initLoginPage();
      showError(t("Oturum süresi doldu, lütfen tekrar giriş yapın."));
    }
  } else {
    clearSession();
    await initLoginPage();
  }
}

bootstrap();
