function cleanText(raw) {
  return (raw || "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
}

function parseExamsCell(cell) {
  if (!cell) return [];

  const spans = Array.from(cell.querySelectorAll(":scope > span"));
  const rawEntries =
    spans.length > 0
      ? spans.map((span) => cleanText(span.textContent)).filter(Boolean)
      : [cleanText(cell.textContent)].filter(Boolean);

  return rawEntries.map((entry) => {
    const colonIdx = entry.indexOf(":");
    if (colonIdx === -1) {
      return { label: "Not", score: entry };
    }
    return {
      label: entry.slice(0, colonIdx).trim(),
      score: entry.slice(colonIdx + 1).trim(),
    };
  });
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
