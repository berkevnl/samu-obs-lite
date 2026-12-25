function cleanText(raw) {
  return (raw || "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
}

function parseExamsCell(cell) {
  if (!cell) return [];

  // Her <span>, <div> veya <br> ile ayrılmış satır ayrı bir not girişidir.
  const clone = cell.cloneNode(true);
  for (const br of clone.querySelectorAll("br")) br.replaceWith("\n");
  const lines = [];
  const spans = Array.from(clone.querySelectorAll(":scope > span, :scope > div"));
  if (spans.length > 0) {
    for (const span of spans) lines.push(span.textContent);
  } else {
    lines.push(clone.textContent);
  }

  const entries = [];
  for (const line of lines.flatMap((text) => text.split(/\n|\r/))) {
    const text = cleanText(line);
    if (!text) continue;
    // Aynı satırda "Vize: 60 Final: 70" gibi birden çok not olabilir.
    const pairs = Array.from(text.matchAll(/([^:]+?)\s*:\s*(\S+)/g));
    if (pairs.length === 0) {
      entries.push({ label: "Not", score: text });
      continue;
    }
    for (const [, label, score] of pairs) {
      entries.push({ label: cleanText(label), score: cleanText(score) });
    }
  }
  return entries;
}

// "teorik:0 uygulama:0" → "Teorik: 0 | Uygulama: 0". Etiket yoksa metni olduğu gibi bırakır.
function formatLabelPairs(text) {
  const value = cleanText((text || "").replace(/[()]/g, " "));
  const pairs = Array.from(value.matchAll(/([A-Za-zÇĞİÖŞÜçğıöşü][A-Za-zÇĞİÖŞÜçğıöşü ]*?)\s*:\s*([^\s|]+)/g));
  if (pairs.length === 0) return value;
  return pairs
    .map(([, label, val]) => `${cleanText(label).replace(/^./, (c) => c.toLocaleUpperCase("tr-TR"))}: ${val}`)
    .join(" | ");
}

function parseSemesters(doc) {
  const options = Array.from(doc.querySelectorAll("#cmbDonemler option"));
  return options.map((opt) => ({
    value: opt.value,
    label: cleanText(opt.textContent),
    selected: opt.selected || opt.hasAttribute("selected"),
  }));
}

function parseFormState(doc) {
  const fields = {};
  for (const input of doc.querySelectorAll('form input[type="hidden"][name]')) {
    fields[input.name] = input.value || "";
  }
  return fields;
}

function parseBasePage(htmlText) {
  const doc = new DOMParser().parseFromString(htmlText, "text/html");
  const semesters = parseSemesters(doc);
  const selectedSemester =
    semesters.find((s) => s.selected)?.value || semesters[0]?.value || "";
  const formState = parseFormState(doc);
  return { doc, semesters, selectedSemester, formState };
}

// accept: verilirse yalnızca bu koşula uyan değer kabul edilir, uymayan aday atlanıp aramaya devam edilir.
// separated: değer etiketten ":" ya da ayrı bir öğeyle ayrılmış mı ("Bölüm Ders Programı" menü bağlantısında ayrılmamıştır).
function findLabeledValue(doc, labels, accept = Boolean) {
  const wanted = new Set(labels.map((label) => label.toLocaleLowerCase("tr-TR").replace(/[:：]$/, "")));
  const candidates = Array.from(doc.querySelectorAll("label, th, td, dt, dd, span, strong, b, p, div, li, small"));
  for (const node of candidates) {
    const nodeText = cleanText(node.textContent).toLocaleLowerCase("tr-TR").replace(/[:：]$/, "");
    const inlineLabel = Array.from(wanted).find((label) =>
      nodeText.startsWith(`${label}:`) || nodeText.startsWith(`${label}：`) || nodeText.startsWith(`${label} `)
    );
    if (inlineLabel) {
      const remainder = cleanText(node.textContent).slice(inlineLabel.length).replace(/^\s*[:：-]?\s*/, "");
      if (remainder && !wanted.has(remainder.toLocaleLowerCase("tr-TR")) && accept(remainder, /[:：]/.test(cleanText(node.textContent).charAt(inlineLabel.length)))) return remainder;
    }
    if (!wanted.has(nodeText)) continue;

    const row = node.closest("tr");
    if (row) {
      const cells = Array.from(row.querySelectorAll("th, td"));
      const index = cells.findIndex((cell) => cell === node || cell.contains(node));
      const value = cells.slice(index + 1).map((cell) => cleanText(cell.textContent)).find(Boolean);
      if (value && accept(value, true)) return value;
    }

    const next = node.nextElementSibling;
    const nextText = cleanText(next?.textContent);
    if (nextText && accept(nextText, true)) return nextText;
    if (node.tagName === "LABEL" && node.htmlFor) {
      const control = doc.getElementById(node.htmlFor);
      if (control?.value && accept(cleanText(control.value), true)) return cleanText(control.value);
    }
  }
  return "";
}

function findAgno(doc) {
  const fromLabel = findLabeledValue(doc, [
    "AGNO", "GANO", "AGNO (4'lük)", "GANO (4'lük)",
    "Genel Akademik Not Ortalaması", "Genel Not Ortalaması", "Başarı Not Ortalaması",
  ]);
  if (fromLabel) return fromLabel.match(/[0-4](?:[.,]\d{1,3})?/)?.[0] || fromLabel;

  const pageText = cleanText(doc.body?.textContent);
  const match = pageText.match(/(?:\bAGNO\b|\bGANO\b|Genel Akademik Not Ortalaması|Genel Not Ortalaması|Başarı Not Ortalaması)(?:\s*\([^)]*\))?\s*[:：-]?\s*([0-4](?:[.,]\d{1,3})?)/i);
  return match?.[1] || "";
}

// "Dönem Ortalamaları" gibi başlıklar dönem sanılmasın: değerde yıl aralığı ya da yarıyıl adı aranır.
function isTermName(value) {
  return value.length <= 60 && /\d{4}\s*[-/]\s*\d{4}|(?:^|[^\p{L}])(?:güz|bahar|yaz)(?![\p{L}])/u.test(value.toLocaleLowerCase("tr-TR"));
}

export function parseStudentOverviewHtml(htmlText) {
  const { doc, selectedSemester, semesters } = parseBasePage(htmlText);
  const nameIds = ["lblOgrenciAdSoyad", "lblOgrAdSoyad", "lblOgrAd", "lblAdSoyad", "studentName"];
  let name = "";
  for (const id of nameIds) {
    name = cleanText(doc.getElementById(id)?.textContent);
    if (name) break;
  }
  if (!name) name = findLabeledValue(doc, ["Öğrenci Adı Soyadı", "Ad Soyad", "Adı Soyadı"]);
  if (!name) {
    const greeting = cleanText(doc.body?.textContent).match(/(?:Hoş\s*geldiniz|Hoş\s*geldin|Sayın)\s*[:,]?\s*([^.!|]{3,60})/i);
    if (greeting) name = cleanText(greeting[1]);
  }

  const photo = Array.from(doc.querySelectorAll("img"))
    .map((image) => ({
      image,
      score: (/photo|profil|profile|avatar/i.test(`${image.id} ${image.className}`) ? 2 : 0)
        + (/student|ogrenci|öğrenci|user/i.test(`${image.id} ${image.alt} ${image.className}`) ? 3 : 0),
    }))
    .filter(({ image, score }) => score && image.getAttribute("src")
      && !/logo|captcha/i.test(`${image.id} ${image.alt} ${image.getAttribute("src")}`))
    .sort((a, b) => b.score - a.score)[0]?.image;
  const studentNumberIds = ["lblOgrenciNo", "lblOgrNo", "lblOgrenciNumarasi", "studentNumber"];
  let studentNumber = "";
  for (const id of studentNumberIds) {
    studentNumber = cleanText(doc.getElementById(id)?.textContent);
    if (studentNumber) break;
  }
  if (!studentNumber) studentNumber = findLabeledValue(doc, ["Öğrenci No", "Öğrenci Numarası", "Öğrenci Numarası"]);
  if (!studentNumber) {
    studentNumber = cleanText(doc.body?.textContent).match(/Öğrenci\s*(?:No|Numarası)\s*[:：#-]?\s*(\d{5,12})/i)?.[1] || "";
  }
  const numberBeforeName = name.match(/^\s*(\d{5,12})\s*[-–—|]\s*(.+)$/);
  const numberAfterName = name.match(/^(.+?)\s*[-–—|]\s*(\d{5,12})\s*$/);
  if (numberBeforeName) {
    studentNumber ||= numberBeforeName[1];
    name = cleanText(numberBeforeName[2]);
  } else if (numberAfterName) {
    studentNumber ||= numberAfterName[2];
    name = cleanText(numberAfterName[1]);
  }
  name = cleanText(name).replace(/^(?:Hoş\s*geldiniz?|Sayın)\s*[:,]?\s*/i, "");
  const registrationText = findLabeledValue(doc, ["Kayıt Tarihi", "İlk Kayıt Tarihi", "Üniversiteye Kayıt Tarihi"]);
  const registrationDate = registrationText.match(/\b(?:\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{4}-\d{2}-\d{2})\b/)?.[0] || "";
  const selectedOption = semesters.find((semester) => semester.value === selectedSemester);

  return {
    name,
    photoSrc: photo?.getAttribute("src") || "",
    studentNumber,
    agno: findAgno(doc),
    registrationDate,
    activeTerm: selectedOption?.label || findLabeledValue(doc, ["Aktif Dönem", "Dönem"], isTermName),
    learningInfo: findLabeledValue(doc, ["Öğrenim Bilgisi", "Öğrenim Türü", "Program", "Bölüm"], (value, separated) => separated),
  };
}

// Ana sayfadaki "Fakülte/BÖLÜM" etiketinden fakülte kısmını alır (kısaltılmış olabilir).
export function parseStudentFaculty(htmlText) {
  const doc = new DOMParser().parseFromString(htmlText, "text/html");
  return cleanText(doc.getElementById("lblOgrenciFakulte")?.textContent.split("/")[0]);
}

// Genel Bilgiler sayfasındaki "Kayıt Tarihi / Sınıf" alanından sınıfı alır.
export function parseStudentClassYear(htmlText) {
  const doc = new DOMParser().parseFromString(htmlText, "text/html");
  const field = doc.getElementById("txtOgrenciSinif");
  const text = cleanText(field?.getAttribute("value") || field?.textContent);
  return text.match(/\/\s*([1-9])\s*$/)?.[1] || "";
}

// "Bil. Ve Bil. F." gibi kısaltmayı, yalnızca her kelimesi uyuşuyorsa tam adla değiştirir.
export function expandFacultyName(shortName, fullName) {
  const words = (value) => cleanText(value).toLocaleLowerCase("tr-TR").split(/[\s.]+/).filter(Boolean);
  const short = words(shortName);
  const full = words(fullName);
  const matches = short.length === full.length && short.every((part, index) => full[index].startsWith(part));
  return matches && short.length ? cleanText(fullName) : cleanText(shortName);
}

export function parseGradesHtml(htmlText) {
  const { doc, semesters, selectedSemester, formState } = parseBasePage(htmlText);
  const table = doc.querySelector("#grd_not_listesi");

  if (!table) {
    return {
      hasData: false,
      semesters,
      selectedSemester,
      formState,
      courses: [],
    };
  }

  const courses = [];
  for (const row of table.querySelectorAll("tr")) {
    if (row.querySelector("th")) continue;
    const cells = row.querySelectorAll("td");
    if (cells.length < 8) continue;

    courses.push({
      branch: cleanText(cells[0].textContent),
      code: cleanText(cells[1].textContent),
      name: cleanText(cells[2].textContent),
      resultStatus: cleanText(cells[3].textContent),
      exams: parseExamsCell(cells[4]),
      average: cleanText(cells[5].textContent),
      letterGrade: cleanText(cells[6].textContent),
      passStatus: cleanText(cells[7].textContent),
      // Satırdaki "İstatistik" düğmesinin postback hedefi; sınıf ortalamaları buradan açılır.
      statsTarget: row.querySelector('a[id*="btnIstatistik"]')?.getAttribute("href")?.match(/__doPostBack\('([^']+)'/)?.[1] || "",
    });
  }

  return {
    hasData: true,
    semesters,
    selectedSemester,
    formState,
    courses,
  };
}

// "İstatistik" düğmesinin yanıtındaki açılır pencere adresi.
export function parseGradeStatsLink(htmlText) {
  return htmlText.match(/prolizPopup[\s\S]{0,200}?['"]([^'"]*start\.aspx[^'"]*)['"]/)?.[1].replace(/&amp;/g, "&") || "";
}

// Not listesi "Vize" / "Final" yazar, istatistik sayfası "Ara Sınav(%40) İlan Edildi:…" / "Yarıyıl Sonu Sınavı(%60)…".
// İkisi de aynı ada indirgenir. "Ara Sınav Mazeret" gibi ayrı sınavlar ayrı kalır.
export function examKey(label) {
  return cleanText((label || "").replace(/\(%[\s\S]*$|İlan Edildi[\s\S]*$/, ""))
    .toLocaleLowerCase("tr-TR")
    .replace(/^ara sınavı?(?=\s*\d*$)/, "vize")
    .replace(/^(?:yarıyıl sonu|dönem sonu|final)(?: sınavı)?(?=\s*\d*$)/, "final")
    .replace(/^bütünleme sınavı$/, "bütünleme")
    .replace(/\s+(?=\d+$)/, "");
}

// Sınav İstatistikleri sayfası: sınav başına ve ders geneli sınıf ortalaması. Yayımlanmamış değer boş kalır.
export function parseGradeStatsHtml(htmlText) {
  const doc = new DOMParser().parseFromString(htmlText, "text/html");
  const readRows = (id) => Array.from(doc.querySelectorAll(`#${id} tr`), (row) =>
    Array.from(row.querySelectorAll("th, td"), (cell) => cleanText(cell.textContent)));
  const toAverage = (value) => (/^\d+(?:[.,]\d+)?$/.test(value || "") && parseFloat(value.replace(",", ".")) > 0 ? value : "");

  const exams = {};
  let current = "";
  for (const [label = "", value = ""] of readRows("grdIstSnv")) {
    if (/\(%\d|İlan Edildi/.test(label)) {
      current = examKey(label);
    } else if (current && /not ortalaması$/i.test(label) && toAverage(value)) {
      exams[current] ??= value;
    }
  }
  const course = readRows("grdDers").flat();
  const codeIndex = course.indexOf("Ders Kodu");
  return {
    code: codeIndex >= 0 ? course[codeIndex + 1] || "" : "",
    exams,
    overall: toAverage(readRows("grdIst").find(([label]) => label === "Sınıf Ortalaması")?.[1]),
  };
}

export function parseEnrolledCoursesHtml(htmlText) {
  const { doc, semesters, selectedSemester, formState } = parseBasePage(htmlText);
  const container = doc.querySelector("#coursesContainer");

  if (!container) {
    return {
      hasData: false,
      semesters,
      selectedSemester,
      formState,
      summary: { totalCourses: 0, totalCredits: 0, totalAkts: 0, gradedCourses: 0 },
      courses: [],
    };
  }

  const courses = [];
  let totalCredits = 0;
  let totalAkts = 0;
  let gradedCourses = 0;

  for (const card of container.querySelectorAll(".course-card-item")) {
    const details = {};
    for (const item of card.querySelectorAll(".course-details .detail-item")) {
      const label = cleanText(item.querySelector(".detail-label")?.textContent)
        .replace(":", "")
        .toLowerCase();
      const value = cleanText(item.querySelector(".detail-value")?.textContent);
      if (label) details[label] = value;
    }

    const creditNum = parseInt(details["kredi"], 10) || 0;
    const aktsNum = parseInt(details["akts"], 10) || 0;
    const grade = cleanText(card.querySelector(".grade-badge")?.textContent) || "--";

    totalCredits += creditNum;
    totalAkts += aktsNum;
    if (grade && grade !== "--") {
      gradedCourses += 1;
    }

    courses.push({
      code: cleanText(card.querySelector(".course-code")?.textContent),
      name: cleanText(card.querySelector(".course-name")?.textContent),
      branch: details["şube"] || "",
      credit: details["kredi"] || "--",
      akts: details["akts"] || "--",
      tu: details["t+u"] || "--",
      instructor: cleanText(card.querySelector(".instructor-name")?.textContent),
      program: cleanText(card.querySelector(".program-name")?.textContent),
      grade,
    });
  }

  return {
    hasData: true,
    semesters,
    selectedSemester,
    formState,
    summary: {
      totalCourses: courses.length,
      totalCredits,
      totalAkts,
      gradedCourses,
    },
    courses,
  };
}

function parseTable(table) {
  const rows = Array.from(table.querySelectorAll(":scope > tbody > tr, :scope > tr"));
  const knownHeaders = [
    "takvim adı", "ders kodu", "sınav adı", "toplam devamsızlık saati", "saat",
    "staj durumu", "başlangıç tarihi", "bitiş tarihi",
  ];
  const headerRow = rows.find((row) => row.querySelector("th")) || rows.find((row) => {
    const firstRowText = cleanText(row.textContent).toLocaleLowerCase("tr-TR");
    return knownHeaders.some((header) => firstRowText.includes(header));
  });
  const headers = headerRow
    ? Array.from(headerRow.querySelectorAll("th, td"), (cell) => cleanText(cell.textContent))
    : [];
  const dataRows = rows
    .filter((row) => row !== headerRow && row.querySelectorAll("td").length)
    .map((row) => Array.from(row.querySelectorAll(":scope > td"), (cell) => cleanText(cell.textContent)))
    .filter((cells) => cells.some(Boolean));
  return { headers, rows: dataRows };
}

function titleCaseTurkish(value) {
  return cleanText(value)
    .toLocaleLowerCase("tr-TR")
    .replace(/(^|[\s'-])([a-zçğıöşü])/gu, (_, boundary, letter) => boundary + letter.toLocaleUpperCase("tr-TR"));
}

function formatInstructor(value) {
  return titleCaseTurkish(cleanText(value).replace(/\s*\.\s*/g, ". "));
}

function parseCourseCode(value) {
  const match = cleanText(value).match(/^(.*?)\s*\(([^)]+)\)$/);
  return match ? { code: match[1].trim(), branch: match[2].trim() } : { code: cleanText(value), branch: "" };
}

function formatRoom(value) {
  const match = cleanText(value).match(/^(.*?)\((.*?)\)(?:\[(.*?)\])?$/);
  if (!match) return cleanText(value);
  const room = cleanText(match[1]);
  const building = titleCaseTurkish(match[2]);
  const parts = [room, building].filter((part, index, all) => part && all.findIndex((item) => item.toLocaleLowerCase("tr-TR") === part.toLocaleLowerCase("tr-TR")) === index);
  return parts.join(" · ");
}

function parseTimeRange(value) {
  const match = cleanText(value).match(/^(\d{1,2}:\d{2})\s*[-–—]\s*(\d{1,2}:\d{2})$/);
  return match ? { startTime: match[1], endTime: match[2] } : { startTime: cleanText(value), endTime: "" };
}

function parseWeeklySchedule(table) {
  const headers = Array.from(table.querySelectorAll("thead th"), (cell) => cleanText(cell.textContent));
  const days = headers.slice(1).map((name) => ({ name, lessons: [] }));
  for (const row of table.querySelectorAll("tbody tr")) {
    const cells = Array.from(row.querySelectorAll(":scope > td"));
    const time = cleanText(cells[0]?.textContent);
    if (!time) continue;
    const timeRange = parseTimeRange(time);
    for (let index = 0; index < days.length; index += 1) {
      const cell = cells[index + 1];
      if (!cell) continue;
      const cards = Array.from(cell.querySelectorAll(".course-info"));
      if (cards.length) {
        for (const card of cards) {
          const parsedCode = parseCourseCode(card.querySelector(".course-code")?.textContent);
          days[index].lessons.push({
            ...timeRange,
            code: parsedCode.code,
            branch: parsedCode.branch,
            name: cleanText(card.querySelector(".course-name")?.textContent),
            room: formatRoom(card.querySelector(".course-room")?.textContent),
            instructor: formatInstructor(card.querySelector(".course-instructor")?.textContent),
          });
        }
      } else {
        const fallback = cleanText(cell.textContent);
        if (fallback) days[index].lessons.push({ ...timeRange, code: "", branch: "", name: fallback, room: "", instructor: "" });
      }
    }
  }
  return days;
}

// Bölüm programı her gün için ayrı tablo verir (grd0 = Pazartesi). Sütunlar:
// Saat, Ders Kodu, Ders Adı, Derslik, Öğretim Elemanı. Çıktı haftalık programla aynı yapıdadır.
function parseDepartmentSchedule(doc) {
  const weekdays = ["Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi", "Pazar"];
  const days = weekdays.map((name, index) => {
    const table = doc.getElementById(`grd${index}`);
    const rows = table ? parseTable(table).rows : [];
    const lessons = rows
      .filter((cells) => cells.length >= 5)
      .map(([time, code, name, room, instructor]) => ({
        ...parseTimeRange(time),
        ...parseCourseCode(code),
        name,
        room: formatRoom(room),
        instructor: formatInstructor(instructor),
      }));
    return { name, lessons };
  });
  // Hafta sonu yalnızca ders varsa gösterilir.
  return days.filter((day, index) => index < 5 || day.lessons.length);
}

// Program ve sınıf seçicileri dolu gelmiş ama ders yoksa sayfa geçerlidir, yalnızca boştur (OBS boş gün tablosunu basmayabilir).
// Okunamayan ders satırı varsa sayfa yapısı değişmiş olabilir; o zaman boş sayılmaz.
function isEmptyDepartmentSchedule(doc) {
  if (!doc.querySelector("select#cmbProgram option") || !doc.querySelector("select#cmbSinif option")) return false;
  const tables = Array.from(doc.querySelectorAll('table[id^="grd"]')).filter((table) => /^grd\d$/.test(table.id));
  return tables.every((table) => parseTable(table).rows.every((cells) => cells.length < 2));
}

// Yalnızca üniversitenin kendi alan adındaki https adresleri kabul edilir.
function toSiteUrl(value) {
  if (!value) return "";
  try {
    const url = new URL(value, "https://samsun.edu.tr/");
    const trusted = url.hostname === "samsun.edu.tr" || url.hostname.endsWith(".samsun.edu.tr");
    return url.protocol === "https:" && trusted ? url.href : "";
  } catch {
    return "";
  }
}

// samsun.edu.tr ana sayfasındaki "Haberler" ve "Duyurular" bloklarını ayrıştırır.
export function parseSiteHomeHtml(htmlText) {
  const doc = new DOMParser().parseFromString(htmlText, "text/html");
  const readItems = (selector, read) => Array.from(doc.querySelectorAll(selector), (box) => {
    const link = box.querySelector("a[href]");
    return {
      title: cleanText(box.querySelector(".title")?.textContent),
      url: toSiteUrl(link?.getAttribute("href")),
      ...read(box),
    };
  }).filter((item) => item.title && item.url);

  return {
    news: readItems(".haberler .boxs .box", (box) => ({
      time: cleanText(box.querySelector(".time")?.textContent),
      image: toSiteUrl(box.querySelector("img[data-src]")?.getAttribute("data-src")),
    })),
    announcements: readItems(".duyurular .boxs .box", (box) => ({
      day: cleanText(box.querySelector(".date .day")?.textContent),
      month: cleanText(box.querySelector(".date .month")?.textContent),
    })),
  };
}

// Duyuru sayfasının içerik alanını (metin, liste, tablo, bağlantılar) düz veri olarak çıkarır.
// Sonuç DOM'a metin olarak basılır; sayfanın HTML'i doğrudan eklenmez.
const ANNOUNCEMENT_BLOCK_TAGS = new Set(["P", "H1", "H2", "H3", "H4", "H5", "H6", "BLOCKQUOTE"]);
const ANNOUNCEMENT_CONTAINER_TAGS = new Set(["DIV", "SECTION", "ARTICLE", "HEADER", "FOOTER", "FIGURE", "CENTER"]);
const ANNOUNCEMENT_SKIP_CLASSES = ["breadcrumb", "news-title"];

function readAnnouncementTable(table) {
  const rows = Array.from(table.querySelectorAll("tr"), (tr) => ({
    isHeader: Boolean(tr.querySelector("th")),
    cells: Array.from(tr.children)
      .filter((cell) => cell.tagName === "TD" || cell.tagName === "TH")
      .map((cell) => cleanText(cell.textContent)),
  })).filter((row) => row.cells.some(Boolean));
  const hasHeader = rows.length > 0 && rows[0].isHeader;
  return {
    type: "table",
    headers: hasHeader ? rows[0].cells : [],
    rows: (hasHeader ? rows.slice(1) : rows).map((row) => row.cells),
  };
}

function collectAnnouncementBlocks(node, blocks) {
  let inline = "";
  const flushInline = () => {
    const text = cleanText(inline);
    if (text) blocks.push({ type: "text", text, heading: false });
    inline = "";
  };

  for (const child of node.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) {
      inline += child.textContent;
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const tag = child.tagName;
    if (tag === "SCRIPT" || tag === "STYLE") continue;
    if (ANNOUNCEMENT_SKIP_CLASSES.some((name) => child.classList.contains(name))) continue;

    if (tag === "TABLE") {
      flushInline();
      blocks.push(readAnnouncementTable(child));
    } else if (tag === "UL" || tag === "OL") {
      flushInline();
      const items = Array.from(child.children, (item) => cleanText(item.textContent)).filter(Boolean);
      if (items.length) blocks.push({ type: "list", items });
    } else if (ANNOUNCEMENT_BLOCK_TAGS.has(tag)) {
      flushInline();
      const text = cleanText(child.textContent);
      if (text) blocks.push({ type: "text", text, heading: tag.startsWith("H") });
    } else if (ANNOUNCEMENT_CONTAINER_TAGS.has(tag)) {
      flushInline();
      collectAnnouncementBlocks(child, blocks);
    } else {
      inline += child.textContent;
    }
  }
  flushInline();
}

export function parseSiteAnnouncementHtml(htmlText) {
  const doc = new DOMParser().parseFromString(htmlText, "text/html");
  const root = doc.querySelector(".duyuru-section .section") || doc.querySelector(".duyuru-section");
  if (!root) return { blocks: [], links: [] };

  const blocks = [];
  collectAnnouncementBlocks(root, blocks);

  const links = [];
  const seen = new Set();
  for (const anchor of root.querySelectorAll("a[href]")) {
    if (anchor.closest(ANNOUNCEMENT_SKIP_CLASSES.map((name) => `.${name}`).join(", "))) continue;
    const url = toSiteUrl(anchor.getAttribute("href"));
    if (!url || seen.has(url)) continue;
    seen.add(url);
    links.push({ label: cleanText(anchor.textContent) || url, url });
  }
  return { blocks, links: links.slice(0, 10) };
}

// Sınav takvimi her bölümün kendi sitesindeki duyurulardan okunur. Adres, bölüm adından seçilir.
// Liste https://samsun.edu.tr/fakulteler/ sayfasındaki bölüm bağlantılarından hazırlandı.
const DEPARTMENT_SITES = [
  ["Yapay Zeka ve Veri Mühendisliği", "yapayzekamuhendisligi"],
  ["Yazılım Mühendisliği", "yazilimmuhendisligi"],
  ["Coğrafya", "cografya"],
  ["Felsefe", "felsefe"],
  ["İletişim Tasarımı ve Yönetimi", "iletisimtasarim"],
  ["Mütercim ve Tercümanlık", "mutercim-tercumanlik"],
  ["Psikoloji", "psikoloji"],
  ["Sağlık Yönetimi", "saglikyonetimi"],
  ["Sosyoloji", "sosyoloji"],
  ["Tarih", "tarih"],
  ["Türk Dili ve Edebiyatı", "tde"],
  ["Mimarlık", "mimarlik"],
  ["Biyomedikal Mühendisliği", "biyomedikalmuhendisligi"],
  ["Elektrik Elektronik Mühendisliği", "elektrikelektronikmuhendisligi"],
  ["Endüstri Mühendisliği", "endustrimuhendisligi"],
  ["Makine Mühendisliği", "makinemuhendisligi"],
  ["Temel Bilimler", "temelbilimler"],
  ["İklim Bilimi ve Meteoroloji Mühendisliği", "meteoroloji"],
  ["Uçak Bakım ve Onarım", "ucakbakimveonarim"],
  ["Havacılık ve Uzay Mühendisliği", "hum"],
  ["Denizcilik İşletmeleri Yönetimi", "denizcilikisletmeleri"],
  ["Ekonomi ve Finans", "ekonomivefinans"],
  ["Uluslararası Ticaret ve İşletmecilik", "uti"],
  ["Siyaset Bilimi ve Kamu Yönetimi", "siyasetbilimi"],
  ["Elektrik ve Enerji", "elektrikveenerji"],
  ["İnşaat", "insaat"],
  ["Mimarlık ve Şehir Planlama", "mimarlikvesehirplanlama"],
  ["Motorlu Araçlar ve Ulaştırma Teknolojileri", "motorluaraclarveulustirmateknolojileri"],
  ["Hava Trafik Kontrolü", "havatrafikkontrol"],
  ["Havacılık Yönetimi", "havacilikyonetimi"],
  ["Pilotaj", "pilotaj"],
];

// Harf büyüklüğü, Türkçe karakter ve noktalama farkını yok sayan karşılaştırma anahtarı.
function foldText(value) {
  return cleanText(value).toLocaleLowerCase("tr-TR").normalize("NFD").replace(/\p{M}/gu, "").replace(/ı/g, "i").replace(/[^a-z0-9]+/g, " ").trim();
}

// Bölüm adını (ör. "YAZILIM MÜHENDİSLİĞİ" ya da "Yazılım Mühendisliği (İngilizce)") bölüm sitesine eşler.
// Birden fazla ad uyarsa en uzun olan seçilir ("Mimarlık ve Şehir Planlama", "Mimarlık"tan önce gelir).
export function findDepartmentSite(departmentName) {
  const folded = ` ${foldText(departmentName)} `;
  let best = null;
  for (const [name, host] of DEPARTMENT_SITES) {
    const key = foldText(name);
    if (folded.includes(` ${key} `) && (!best || key.length > best.length)) best = { name, host, length: key.length };
  }
  return best ? { name: best.name, origin: `https://${best.host}.samsun.edu.tr` } : null;
}

// Ana sayfadaki "Fakülte/BÖLÜM" etiketinden bölüm kısmını alır.
export function parseStudentDepartment(htmlText) {
  const doc = new DOMParser().parseFromString(htmlText, "text/html");
  return cleanText(doc.getElementById("lblOgrenciFakulte")?.textContent.split("/").slice(1).join("/"));
}

// Bölüm sitesinin /k/duyurular/ sayfasındaki duyuruları (yeniden eskiye) okur.
export function parseDepartmentAnnouncementsHtml(htmlText) {
  const doc = new DOMParser().parseFromString(htmlText, "text/html");
  return Array.from(doc.querySelectorAll(".duyuru .boxs .box"), (box) => ({
    title: cleanText(box.querySelector(".title")?.textContent),
    url: toSiteUrl(box.querySelector("a[href]")?.getAttribute("href")),
    time: cleanText(box.querySelector(".time")?.textContent),
  })).filter((item) => item.title && item.url);
}

// Tabloda sınıflar renkle ayrılır: sarı 1., turuncu 2., yeşil 3., mavi 4. sınıf.
// Renk tam eşleşmek yerine ton açısına göre sınıflanır; böylece aynı rengin tonları da tanınır.
function classYearFromFill(hex) {
  if (!/^[0-9A-F]{6}$/.test(hex || "")) return 0;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max - min < 0.25) return 0;
  let hue;
  if (max === r) hue = ((g - b) / (max - min)) * 60;
  else if (max === g) hue = (2 + (b - r) / (max - min)) * 60;
  else hue = (4 + (r - g) / (max - min)) * 60;
  hue = (hue + 360) % 360;
  if (hue >= 52 && hue < 70) return 1;
  if (hue >= 30 && hue < 52) return 2;
  if (hue >= 80 && hue < 160) return 3;
  if (hue >= 170 && hue < 220) return 4;
  return 0;
}

// readXlsxRows çıktısından, verilen sınıfın sınavlarını tarih sırasıyla çıkarır.
export function parseExamTableRows(rows, classYear) {
  const headerIndex = rows.findIndex((row) => row.cells.some((cell) => foldText(cell) === "dersin kodu"));
  if (headerIndex < 0) return { found: false, exams: [], title: "" };
  const column = (...names) => rows[headerIndex].cells.findIndex((cell) => names.some((name) => foldText(cell).startsWith(name)));
  const index = {
    code: column("dersin kodu"), name: column("dersin adi"), room: column("derslik"), instructor: column("ogretim uyesi"),
    type: column("sinav tipi"), date: column("sinav tarihi"), time: column("saati"), duration: column("suresi"), proctors: column("gozetmen"),
  };
  const title = rows.slice(0, headerIndex).map((row) => row.cells.find(Boolean)).find(Boolean) || "";
  const read = (cells, key) => (index[key] >= 0 ? cleanText(cells[index[key]]) : "");

  const exams = rows.slice(headerIndex + 1)
    .filter((row) => classYearFromFill(row.fill) === Number(classYear) && read(row.cells, "name"))
    .map((row) => ({
      code: read(row.cells, "code"),
      name: read(row.cells, "name"),
      room: read(row.cells, "room"),
      instructor: read(row.cells, "instructor"),
      type: read(row.cells, "type"),
      date: /^\d{4}-\d{2}-\d{2}$/.test(read(row.cells, "date")) ? read(row.cells, "date") : "",
      time: read(row.cells, "time"),
      duration: read(row.cells, "duration"),
      proctors: read(row.cells, "proctors"),
    }));
  exams.sort((a, b) => `${a.date || "9"} ${a.time}`.localeCompare(`${b.date || "9"} ${b.time}`));
  return { found: true, exams, title: cleanText(title) };
}

// Ders satırlarını sayar; toplam ve tek hücreli açıklama satırları ders değildir.
// Ders sütunu yoksa tablo yapısı bilinmiyordur ve null döner (0 ders ile karışmaz).
function countCourseRows({ headers, rows }) {
  const column = headers.findIndex((header) => /^ders/.test(header.toLocaleLowerCase("tr-TR")));
  if (column < 0) return null;
  return rows.filter((row) => {
    const filled = row.filter(Boolean);
    if (filled.length < 2 || /^(?:genel )?toplam/.test(filled[0].toLocaleLowerCase("tr-TR"))) return false;
    // Satır genişliği başlıkla uyuşmuyorsa ders sütununun yeri bilinemez.
    return row.length !== headers.length || Boolean(row[column]);
  }).length;
}

export function parsePortalPage(htmlText, kind) {
  const { doc, semesters, selectedSemester, formState } = parseBasePage(htmlText);
  let tables = [];
  let profile = [];
  let scheduleDays = [];
  let courseCount = null;

  if (kind === "advisor") {
    for (const [label, id] of [
      ["Ad Soyad", "lblAdSoyad"], ["Fakülte", "lblFakAd"], ["Bölüm", "lblBolum"],
      ["Program", "lblProgram"], ["Telefon", "lblTel"], ["E-posta", "lblEposta"],
    ]) {
      const value = cleanText(doc.getElementById(id)?.textContent);
      if (value) profile.push({ label, value });
    }
  } else if (kind === "schedule") {
    const table = doc.querySelector(".pivot-grid");
    if (table) scheduleDays = parseWeeklySchedule(table);
  } else if (kind === "departmentSchedule") {
    scheduleDays = parseDepartmentSchedule(doc);
  } else if (kind === "internship") {
    tables = Array.from(doc.querySelectorAll("table"))
      .map((table) => ({ title: "", ...parseTable(table) }))
      .filter((table) => table.rows.length);
  } else {
    tables = Array.from(doc.querySelectorAll("table[id]"))
      .map((table) => ({ title: "", ...parseTable(table) }));
    // Ders tablosu boş olsa da sayılır; yoksa yandaki açıklama tablosu kayıt sanılır.
    if (kind === "attendance") {
      const counts = tables.map(countCourseRows).filter((count) => count !== null);
      if (counts.length) courseCount = counts.reduce((total, count) => total + count, 0);
    }
    tables = tables.filter((table) => table.rows.length);
  }

  if (kind === "attendance") {
    // "teorik:0 uygulama:0" gibi hücreleri "Teorik: 0 | Uygulama: 0" biçimine çevirir.
    tables = tables.map((table) => ({
      ...table,
      rows: table.rows
        // Sayfa seçici satırı (yalnızca sayfa numarası içeren tek hücre) kayıt değildir.
        .filter((row) => row.length > 1 || /\p{L}/u.test(row[0]))
        .map((row) => row.map(formatLabelPairs)),
    }));
    tables = tables.map((table) => {
      const lastColumn = table.headers.length - 1;
      // Birleştirilmiş hücreli kısa satırlarda son sütun yoktur; onlara bakılmaz ve kırpılmazlar.
      const fullRows = table.rows.filter((row) => row.length === table.headers.length);
      const isEmptyTrailingColumn = lastColumn >= 0 && (
        !table.headers[lastColumn] || (fullRows.length > 0 && fullRows.every((row) => !row[lastColumn]))
      );
      if (!isEmptyTrailingColumn) return table;
      return {
        ...table,
        headers: table.headers.slice(0, -1),
        rows: table.rows.map((row) => (row.length === table.headers.length ? row.slice(0, -1) : row)),
      };
    }).filter((table) => table.rows.length);
  }

  const rowCount = tables.reduce((total, table) => total + table.rows.length, 0);

  const selectOptions = Array.from(doc.querySelectorAll("select"))
    .filter((select) => select.id !== "grdGenel_cmb_PageSelector" && select.id !== "cmbDonemler")
    .map((select) => ({
      name: select.name || select.id,
      label: ({ cmbProgram: "Program", cmbSinif: "Sınıf", cmbSinavTipi: "Sınav Tipi" })[select.id]
        || cleanText(doc.querySelector(`label[for="${CSS.escape(select.id)}"]`)?.textContent)
        || select.id,
      options: Array.from(select.options, (option) => ({
        value: option.value,
        label: cleanText(option.textContent).replace(/^(\d+)\.\s*(?=\S)/, "$1. "),
        selected: option.selected,
      })),
    }));

  return {
    hasData: kind === "internship" || tables.length > 0 || profile.length > 0 || scheduleDays.some((day) => day.lessons.length > 0),
    // Bölüm programı sayfası program seçicisinden tanınır; başka bir seçim kutusu yeterli değildir.
    isDepartmentPage: kind === "departmentSchedule" && Boolean(doc.querySelector("select#cmbProgram")),
    // Geçerli ama derssiz sayfa; içerik bulunamadı uyarısı gösterilmez.
    isEmpty: kind === "departmentSchedule" && isEmptyDepartmentSchedule(doc),
    formState,
    semesters,
    selectedSemester,
    tables,
    profile,
    scheduleDays,
    selectOptions,
    count: scheduleDays.reduce((total, day) => total + day.lessons.length, 0) || (courseCount ?? rowCount),
  };
}
