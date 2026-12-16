import { SaxesParser } from "saxes";
import { broadcastLogoUploadSpec } from "@newscg/shared";
import type { BroadcastLogoMimeType, ValidatedLogoImage } from "@newscg/shared";

export class LogoUploadError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
    this.name = "LogoUploadError";
  }
}

function validateSvgCss(value: string) {
  const css = value.replace(/\/\*[\s\S]*?\*\//g, "");
  if (/\\|@import\b|@font-face\b/i.test(css)) {
    throw new LogoUploadError("SVG memakai referensi luar atau gaya yang tidak didukung. Ekspor logo SVG mandiri atau PNG transparan.");
  }
  for (const match of css.matchAll(/url\s*\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi)) {
    const reference = (match[1] ?? match[2] ?? match[3] ?? "").trim();
    if (!reference.startsWith("#")) {
      throw new LogoUploadError("SVG tidak boleh mengambil gambar, font, atau berkas dari luar. Gunakan logo SVG mandiri atau PNG transparan.");
    }
  }
}

function parseSvgLength(value: string | undefined): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  const match = /^([0-9]+(?:\.[0-9]+)?)(?:px)?$/i.exec(trimmed);
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isFinite(num) && num > 0 ? Math.round(num) : null;
}

function validateStandaloneSvg(input: Uint8Array): { width: number; height: number } {
  let source: string;
  try {
    source = new TextDecoder("utf-8", { fatal: true }).decode(input);
  } catch {
    throw new LogoUploadError("Berkas SVG tidak valid. Ekspor ulang logo dengan encoding UTF-8.");
  }
  const parser = new SaxesParser({ xmlns: true });
  const stack: string[] = [];
  const styleText: string[] = [];
  let rootSeen = false;
  let widthAttr: string | undefined;
  let heightAttr: string | undefined;
  let viewBoxAttr: string | undefined;

  parser.on("error", () => {
    throw new LogoUploadError("Struktur berkas SVG tidak valid. Ekspor ulang logo sebagai SVG atau PNG transparan.");
  });
  parser.on("doctype", () => {
    throw new LogoUploadError("SVG dengan deklarasi DOCTYPE tidak didukung. Ekspor logo SVG mandiri atau PNG transparan.");
  });
  parser.on("processinginstruction", () => {
    throw new LogoUploadError("SVG tidak boleh memakai instruksi pemrosesan atau stylesheet luar.");
  });
  parser.on("opentag", (tag) => {
    const name = tag.local.toLowerCase();
    if (!rootSeen) {
      if (name !== "svg" || (tag.uri && tag.uri !== "http://www.w3.org/2000/svg")) {
        throw new LogoUploadError("Isi berkas bukan gambar SVG yang valid.");
      }
      rootSeen = true;
      for (const attribute of Object.values(tag.attributes)) {
        const localName = attribute.local.toLowerCase();
        if (localName === "width") widthAttr = attribute.value;
        if (localName === "height") heightAttr = attribute.value;
        if (localName === "viewbox") viewBoxAttr = attribute.value;
      }
    }
    if (["script", "foreignobject", "animate", "animatemotion", "animatetransform", "set"].includes(name)) {
      throw new LogoUploadError("Logo SVG harus statis tanpa script, animasi, atau konten HTML. Ekspor logo SVG mandiri atau PNG transparan.");
    }
    for (const attribute of Object.values(tag.attributes)) {
      const localName = attribute.local.toLowerCase();
      if (localName.startsWith("on") || (localName === "base" && attribute.uri === "http://www.w3.org/XML/1998/namespace")) {
        throw new LogoUploadError("Logo SVG tidak boleh memuat aksi otomatis atau alamat dasar berkas luar.");
      }
      if ((localName === "href" || localName === "src") && attribute.value && !attribute.value.startsWith("#")) {
        throw new LogoUploadError("SVG tidak boleh mengambil gambar atau berkas dari luar. Gunakan logo SVG mandiri atau PNG transparan.");
      }
      validateSvgCss(attribute.value);
    }
    stack.push(name);
  });
  parser.on("closetag", () => { stack.pop(); });
  parser.on("text", (text) => { if (stack.at(-1) === "style") styleText.push(text); });
  parser.on("cdata", (text) => { if (stack.at(-1) === "style") styleText.push(text); });
  parser.write(source).close();
  if (!rootSeen) throw new LogoUploadError("Berkas SVG kosong atau tidak valid.");
  validateSvgCss(styleText.join(""));

  let width = parseSvgLength(widthAttr);
  let height = parseSvgLength(heightAttr);
  if ((!width || !height) && viewBoxAttr) {
    const parts = viewBoxAttr.trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && Number.isFinite(parts[2]) && Number.isFinite(parts[3]) && parts[2]! > 0 && parts[3]! > 0) {
      width = width ?? Math.round(parts[2]!);
      height = height ?? Math.round(parts[3]!);
    }
  }
  return {
    width: width ?? broadcastLogoUploadSpec.width,
    height: height ?? broadcastLogoUploadSpec.height
  };
}

function parsePngDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 24) return null;
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < sig.length; i++) {
    if (bytes[i] !== sig[i]) return null;
  }
  // Verify IHDR chunk type at offset 12..15
  if (bytes[12] !== 0x49 || bytes[13] !== 0x48 || bytes[14] !== 0x44 || bytes[15] !== 0x52) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16, false), height: view.getUint32(20, false) };
}

function parseJpegDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 3 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset++;
      continue;
    }
    while (offset < bytes.length && bytes[offset] === 0xff) offset++;
    if (offset >= bytes.length) break;
    const marker = bytes[offset]!;
    offset++;
    if (marker === 0xd9 || marker === 0xda) break; // EOI or SOS
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 1 >= bytes.length) break;
    const segmentLength = (bytes[offset]! << 8) | bytes[offset + 1]!;
    if (segmentLength < 2 || offset + segmentLength > bytes.length) break;
    const isSof = (marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf);
    if (isSof && offset + 6 < bytes.length) {
      const height = (bytes[offset + 3]! << 8) | bytes[offset + 4]!;
      const width = (bytes[offset + 5]! << 8) | bytes[offset + 6]!;
      return { width, height };
    }
    offset += segmentLength;
  }
  return null;
}

function parseWebpDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 30) return null;
  const ascii = (start: number, len: number) => String.fromCharCode(...bytes.subarray(start, start + len));
  if (ascii(0, 4) !== "RIFF" || ascii(8, 4) !== "WEBP") return null;
  const chunk = ascii(12, 4);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (chunk === "VP8 " && bytes.length >= 30) {
    if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) return null;
    const width = view.getUint16(26, true) & 0x3fff;
    const height = view.getUint16(28, true) & 0x3fff;
    return { width, height };
  }
  if (chunk === "VP8L" && bytes.length >= 25) {
    if (bytes[20] !== 0x2f) return null;
    const bits = view.getUint32(21, true);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return { width, height };
  }
  if (chunk === "VP8X" && bytes.length >= 30) {
    const flags = bytes[20]!;
    if ((flags & 0x02) !== 0) {
      throw new LogoUploadError("Logo animasi tidak didukung. Gunakan gambar logo statis.");
    }
    const width = 1 + (bytes[24]! | (bytes[25]! << 8) | (bytes[26]! << 16));
    const height = 1 + (bytes[27]! | (bytes[28]! << 8) | (bytes[29]! << 16));
    return { width, height };
  }
  return null;
}

export function validateLogoImageBytes(input: Uint8Array, mimeType: BroadcastLogoMimeType): ValidatedLogoImage {
  if (input.length === 0) {
    throw new LogoUploadError("File gambar logo kosong. Pilih gambar PNG, JPEG, WebP, atau SVG.");
  }
  if (input.length > broadcastLogoUploadSpec.maxBytes) {
    throw new LogoUploadError("Ukuran logo melebihi batas 2 MB.", 413);
  }

  let dimensions: { width: number; height: number } | null = null;
  let extension: ValidatedLogoImage["extension"];

  if (mimeType === "image/svg+xml") {
    dimensions = validateStandaloneSvg(input);
    extension = "svg";
  } else if (mimeType === "image/png") {
    dimensions = parsePngDimensions(input);
    extension = "png";
  } else if (mimeType === "image/jpeg") {
    dimensions = parseJpegDimensions(input);
    extension = "jpg";
  } else {
    dimensions = parseWebpDimensions(input);
    extension = "webp";
  }

  if (!dimensions) {
    throw new LogoUploadError("Isi gambar tidak sesuai dengan format file. Pilih ulang logo PNG, JPEG, WebP, atau SVG yang valid.");
  }

  if (
    !dimensions.width ||
    !dimensions.height ||
    dimensions.width > broadcastLogoUploadSpec.maxDimension ||
    dimensions.height > broadcastLogoUploadSpec.maxDimension
  ) {
    throw new LogoUploadError(
      `Dimensi logo tidak valid atau terlalu besar. Batas ${broadcastLogoUploadSpec.maxDimension} × ${broadcastLogoUploadSpec.maxDimension} px; disarankan ${broadcastLogoUploadSpec.width} × ${broadcastLogoUploadSpec.height} px.`
    );
  }
  if (dimensions.width * dimensions.height > broadcastLogoUploadSpec.maxPixels) {
    throw new LogoUploadError("Resolusi gambar logo melebihi batas piksel yang diizinkan.");
  }

  return { extension, width: dimensions.width, height: dimensions.height };
}
