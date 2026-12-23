import zlib from "zlib";
import fs from "fs";

export interface ZipEntry {
  name: string;
  data: Buffer;
}

/**
 * Minimal, dependency-free ZIP central-directory reader using Node's native `zlib`
 * so `.xlsx` workbooks (including sheets + `xl/media/image1.png`) parse reliably
 * regardless of `<oneCellAnchor>` drawings.
 */
export function readZipEntries(filePath: string): Map<string, Buffer> {
  const buf = fs.readFileSync(filePath);
  // Locate End of Central Directory (EOCD) signature 0x06054b50 from end
  let eocdOffset = -1;
  const minOffset = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error("Invalid XLSX/ZIP file: EOCD signature not found");
  }

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  const entries = new Map<string, Buffer>();

  let ptr = cdOffset;
  for (let n = 0; n < totalEntries; n++) {
    if (buf.readUInt32LE(ptr) !== 0x02014b50) {
      throw new Error("Invalid ZIP central directory header");
    }
    const compressionMethod = buf.readUInt16LE(ptr + 10);
    const compressedSize = buf.readUInt32LE(ptr + 20);
    const fileNameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    const localHeaderOffset = buf.readUInt32LE(ptr + 42);

    const name = buf.subarray(ptr + 46, ptr + 46 + fileNameLen).toString("utf8");
    ptr += 46 + fileNameLen + extraLen + commentLen;

    if (buf.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw new Error(`Invalid local file header for ${name}`);
    }
    const localNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const rawSlice = buf.subarray(dataStart, dataStart + compressedSize);

    let uncompressed: Buffer;
    if (compressionMethod === 0) {
      uncompressed = Buffer.from(rawSlice);
    } else if (compressionMethod === 8) {
      uncompressed = zlib.inflateRawSync(rawSlice);
    } else {
      throw new Error(`Unsupported ZIP compression method ${compressionMethod} for ${name}`);
    }
    entries.set(name, uncompressed);
  }

  return entries;
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)));
}

export interface ParsedWorkbook {
  sheets: Map<string, Map<string, { value: string; formula?: string }>>;
  media: Map<string, Buffer>;
}

export function parseXlsxWorkbook(filePath: string): ParsedWorkbook {
  const entries = readZipEntries(filePath);

  // Shared strings
  const sharedStrings: string[] = [];
  const ssXml = entries.get("xl/sharedStrings.xml")?.toString("utf8");
  if (ssXml) {
    const siMatches = ssXml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g);
    for (const si of siMatches) {
      const body = si[1] || "";
      const tMatches = body.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g);
      const parts: string[] = [];
      for (const tm of tMatches) {
        parts.push(decodeXmlEntities(tm[1] || ""));
      }
      sharedStrings.push(parts.join(""));
    }
  }

  // Workbook relationships (rId -> target)
  const relMap = new Map<string, string>();
  const relsXml = entries.get("xl/_rels/workbook.xml.rels")?.toString("utf8") || "";
  for (const m of relsXml.matchAll(/<Relationship\b([^>]+)\/>/g)) {
    const attrs = m[1] || "";
    const id = attrs.match(/\bId="([^"]+)"/)?.[1];
    const target = attrs.match(/\bTarget="([^"]+)"/)?.[1];
    if (id && target) {
      const cleaned = target.replace(/^\/+/, "");
      relMap.set(id, cleaned.startsWith("xl/") ? cleaned : `xl/${cleaned}`);
    }
  }

  // Sheets in workbook.xml
  const wbXml = entries.get("xl/workbook.xml")?.toString("utf8") || "";
  const sheets = new Map<string, Map<string, { value: string; formula?: string }>>();

  for (const m of wbXml.matchAll(/<sheet\b([^>]+)\/>/g)) {
    const attrs = m[1] || "";
    const name = decodeXmlEntities(attrs.match(/\bname="([^"]+)"/)?.[1] || "");
    const rId = attrs.match(/\br:id="([^"]+)"/)?.[1] || "";
    const sheetPath = relMap.get(rId);
    if (!name || !sheetPath) continue;

    const sheetXml = entries.get(sheetPath)?.toString("utf8") || "";
    const cells = new Map<string, { value: string; formula?: string }>();

    for (const cm of sheetXml.matchAll(/<c\b([^>]*)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const cAttrs = cm[1] || "";
      const cInner = cm[2] || "";
      const ref = cAttrs.match(/\br="([A-Z]+\d+)"/)?.[1];
      if (!ref) continue;
      const t = cAttrs.match(/\bt="([^"]+)"/)?.[1] || "";

      const fRaw = cInner.match(/<f(?:\s[^>]*)?>([\s\S]*?)<\/f>/)?.[1];
      const formula = fRaw !== undefined ? decodeXmlEntities(fRaw) : undefined;

      let value = "";
      if (t === "inlineStr") {
        const parts: string[] = [];
        for (const tm of cInner.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) {
          parts.push(decodeXmlEntities(tm[1] || ""));
        }
        value = parts.join("");
      } else {
        const vRaw = cInner.match(/<v>([\s\S]*?)<\/v>/)?.[1];
        if (vRaw !== undefined) {
          if (t === "s") {
            value = sharedStrings[Number(vRaw)] ?? "";
          } else {
            value = decodeXmlEntities(vRaw);
          }
        }
      }

      cells.set(ref, { value: value.trim(), ...(formula ? { formula } : {}) });
    }

    sheets.set(name, cells);
  }

  const media = new Map<string, Buffer>();
  for (const [entryName, data] of entries.entries()) {
    if (entryName.startsWith("xl/media/")) {
      media.set(entryName, data);
    }
  }

  return { sheets, media };
}
