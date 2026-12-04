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
  const val = (selector) => doc.querySelector(selector)?.value || "";
  return {
    viewState: val('input[name="__VIEWSTATE"]'),
    viewStateGenerator: val('input[name="__VIEWSTATEGENERATOR"]'),
    viewStateEncrypted: val('input[name="__VIEWSTATEENCRYPTED"]'),
    tabState: val('input[name="tabTAB_ClientState"]'),
  };
}

export function parseGradesHtml(htmlText) {
  const doc = new DOMParser().parseFromString(htmlText, "text/html");
  const semesters = parseSemesters(doc);
  const selectedSemester =
    semesters.find((s) => s.selected)?.value || semesters[0]?.value || "";
  const formState = parseFormState(doc);

  const table = doc.querySelector("#grd_not_listesi");
  if (!table) {
    return {
      hasTable: false,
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
    hasTable: true,
    semesters,
    selectedSemester,
    formState,
    courses,
  };
}
