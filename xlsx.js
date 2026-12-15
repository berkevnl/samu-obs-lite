// Bağımlılıksız, küçük bir .xlsx okuyucu: ilk sayfanın hücre değerlerini ve satır dolgu rengini verir.
// Yalnızca sınav takvimi tablosu için yazıldı; formül, birleştirilmiş hücre vb. desteklenmez.

async function inflateRaw(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// ZIP merkezi dizininden dosya adı -> içerik (Uint8Array) çıkarır.
async function unzip(buffer, wantedPaths) {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("Not a zip file");
  const count = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder();
  const files = {};
  for (let n = 0; n < count; n += 1) {
    if (view.getUint32(offset, true) !== 0x02014b50) break;
    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
    offset += 46 + nameLength + extraLength + commentLength;
    if (!wantedPaths(name)) continue;
    const dataStart = localOffset + 30 + view.getUint16(localOffset + 26, true) + view.getUint16(localOffset + 28, true);
    const raw = bytes.subarray(dataStart, dataStart + compressedSize);
    files[name] = method === 0 ? raw : await inflateRaw(raw);
  }
  return files;
}

function columnIndex(ref) {
  let index = 0;
  for (const char of ref.replace(/[^A-Z]/g, "")) index = index * 26 + (char.charCodeAt(0) - 64);
  return index - 1;
}

function parseXml(bytes) {
  return new DOMParser().parseFromString(new TextDecoder().decode(bytes), "application/xml");
}

function readSharedStrings(bytes) {
  if (!bytes) return [];
  return Array.from(parseXml(bytes).getElementsByTagName("si"), (item) =>
    Array.from(item.getElementsByTagName("t"), (node) => node.textContent).join(""));
}

// Her hücre biçimi (cellXfs) için dolgu rengini (RRGGBB) ve tarih/saat biçimi olup olmadığını döndürür.
function readStyles(bytes) {
  if (!bytes) return [];
  const doc = parseXml(bytes);
  const fills = Array.from(doc.getElementsByTagName("fills")[0]?.children || [], (fill) => {
    const pattern = fill.getElementsByTagName("patternFill")[0];
    const color = pattern?.getElementsByTagName("fgColor")[0];
    const rgb = color?.getAttribute("rgb");
    return pattern?.getAttribute("patternType") === "solid" && rgb ? rgb.slice(-6).toUpperCase() : "";
  });
  const customDates = new Set();
  for (const format of doc.getElementsByTagName("numFmt")) {
    if (/[dmyhs]/i.test(format.getAttribute("formatCode").replace(/"[^"]*"|\[[^\]]*\]/g, ""))) {
      customDates.add(Number(format.getAttribute("numFmtId")));
    }
  }
  const builtinDates = (id) => (id >= 14 && id <= 22) || (id >= 45 && id <= 47);
  return Array.from(doc.getElementsByTagName("cellXfs")[0]?.children || [], (xf) => {
    const numFmtId = Number(xf.getAttribute("numFmtId") || 0);
    return { fill: fills[Number(xf.getAttribute("fillId") || 0)] || "", isDate: builtinDates(numFmtId) || customDates.has(numFmtId) };
  });
}

function firstSheetPath(files, workbookBytes, relsBytes) {
  try {
    const sheetId = parseXml(workbookBytes).getElementsByTagName("sheet")[0]
      ?.getAttribute("r:id") || parseXml(workbookBytes).getElementsByTagName("sheet")[0]?.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
    const rel = Array.from(parseXml(relsBytes).getElementsByTagName("Relationship")).find((item) => item.getAttribute("Id") === sheetId);
    const target = rel?.getAttribute("Target");
    if (target) return target.startsWith("/") ? target.slice(1) : `xl/${target}`;
  } catch {
    // Aşağıdaki varsayılan yol kullanılır.
  }
  return Object.keys(files).filter((name) => /^xl\/worksheets\/[^/]+\.xml$/.test(name)).sort()[0];
}

// Dönüş: [{ fill: "FFFF00", cells: [değer, ...] }]. Tarihler "yyyy-mm-dd", saatler "ss:dd" metni olur.
export async function readXlsxRows(buffer) {
  const files = await unzip(buffer, (name) => /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|styles\.xml|worksheets\/[^/]+\.xml)$/.test(name));
  const sheetPath = firstSheetPath(files, files["xl/workbook.xml"], files["xl/_rels/workbook.xml.rels"]);
  if (!sheetPath || !files[sheetPath]) throw new Error("Worksheet not found");
  const strings = readSharedStrings(files["xl/sharedStrings.xml"]);
  const styles = readStyles(files["xl/styles.xml"]);
  const sheet = parseXml(files[sheetPath]);
  const pad = (value) => String(value).padStart(2, "0");

  const rows = [];
  for (const rowNode of sheet.getElementsByTagName("row")) {
    const cells = [];
    let fill = "";
    for (const cell of rowNode.getElementsByTagName("c")) {
      const index = columnIndex(cell.getAttribute("r") || "");
      const style = styles[Number(cell.getAttribute("s") || 0)] || { fill: "", isDate: false };
      const type = cell.getAttribute("t");
      const rawValue = cell.getElementsByTagName("v")[0]?.textContent ?? "";
      let value = rawValue;
      if (type === "s") value = strings[Number(rawValue)] ?? "";
      else if (type === "inlineStr") value = Array.from(cell.getElementsByTagName("t"), (node) => node.textContent).join("");
      else if (type !== "str" && type !== "b" && type !== "e" && rawValue !== "" && style.isDate && Number.isFinite(Number(rawValue))) {
        const serial = Number(rawValue);
        const day = Math.floor(serial);
        const minutes = Math.round((serial - day) * 1440);
        if (day > 0) {
          const date = new Date(Date.UTC(1899, 11, 30) + day * 86400000);
          value = `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
        } else {
          value = `${pad(Math.floor(minutes / 60) % 24)}:${pad(minutes % 60)}`;
        }
      }
      cells[index] = String(value).trim();
      if (!fill && style.fill && style.fill !== "FFFFFF") fill = style.fill;
    }
    if (cells.some(Boolean)) rows.push({ fill, cells: Array.from(cells, (cell) => cell ?? "") });
  }
  return rows;
}
