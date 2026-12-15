export const MAX_UPLOAD_IMAGE_BYTES = 4 * 1024 * 1024; // 4 MiB (safe for serverless & libSQL)
export const MAX_IMAGE_DIMENSION = 10000;

export const STATIC_QUESTION_IMAGE_PREFIX = "/images/questions/";
export const UPLOADED_QUESTION_IMAGE_PREFIX = "/api/question-images/";

const UPLOADED_FILENAME_RE = /^([a-z0-9-]+)\.(png|jpg|jpeg|webp)$/;

export type SupportedImageMime = "image/png" | "image/jpeg" | "image/webp";
export type SupportedImageExtension = "png" | "jpg" | "webp";

export type ParsedImageBinary =
  | {
      ok: true;
      mimeType: SupportedImageMime;
      extension: SupportedImageExtension;
      width: number;
      height: number;
    }
  | { ok: false; error: string };

export function isSafeStaticImageSrc(src: string): boolean {
  if (!src.startsWith(STATIC_QUESTION_IMAGE_PREFIX)) return false;
  if (src.length <= STATIC_QUESTION_IMAGE_PREFIX.length) return false;
  if (
    src.includes("\\") ||
    src.includes("\0") ||
    src.includes("%") ||
    src.includes("?") ||
    src.includes("#") ||
    src.includes("..")
  ) {
    return false;
  }

  try {
    if (decodeURIComponent(src) !== src) {
      return false;
    }
  } catch {
    return false;
  }

  const rel = src.slice(STATIC_QUESTION_IMAGE_PREFIX.length);
  const segments = rel.split("/");
  return !segments.some((seg) => seg.length === 0 || seg === "." || seg === "..");
}

export function parseUploadedImageFilename(
  filename: string
): { id: string; extension: string } | null {
  const match = filename.match(UPLOADED_FILENAME_RE);
  if (!match) return null;
  return { id: match[1], extension: match[2] };
}

export function isSafeUploadedImageSrc(src: string): boolean {
  if (!src.startsWith(UPLOADED_QUESTION_IMAGE_PREFIX)) return false;
  const filename = src.slice(UPLOADED_QUESTION_IMAGE_PREFIX.length);
  return parseUploadedImageFilename(filename) !== null;
}

export function isSafeQuestionImageSrc(src: string): boolean {
  return isSafeStaticImageSrc(src) || isSafeUploadedImageSrc(src);
}

function readUint16BE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] << 8) | bytes[offset + 1];
}

function readUint24LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16);
}

function readUint16LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) >>> 0) |
    (bytes[offset + 1] << 16) |
    (bytes[offset + 2] << 8) |
    bytes[offset + 3]
  );
}

function parsePngDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.byteLength < 24) return null;
  // Verify PNG signature and IHDR chunk
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < sig.length; i++) {
    if (bytes[i] !== sig[i]) return null;
  }
  if (
    bytes[12] !== 0x49 ||
    bytes[13] !== 0x48 ||
    bytes[14] !== 0x44 ||
    bytes[15] !== 0x52
  ) {
    return null;
  }
  const width = readUint32BE(bytes, 16);
  const height = readUint32BE(bytes, 20);
  if (width <= 0 || height <= 0 || width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION) {
    return null;
  }
  return { width, height };
}

function parseJpegDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.byteLength < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return null;
  }

  let offset = 2;
  while (offset + 3 < bytes.byteLength) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    while (offset < bytes.byteLength && bytes[offset] === 0xff) {
      offset += 1;
    }
    if (offset >= bytes.byteLength) break;

    const marker = bytes[offset];
    offset += 1;

    // Standalone markers without length
    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      continue;
    }

    if (offset + 1 >= bytes.byteLength) break;
    const segmentLength = readUint16BE(bytes, offset);
    if (segmentLength < 2 || offset + segmentLength > bytes.byteLength) break;

    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);

    if (isSof && segmentLength >= 7) {
      const height = readUint16BE(bytes, offset + 3);
      const width = readUint16BE(bytes, offset + 5);
      if (
        width > 0 &&
        height > 0 &&
        width <= MAX_IMAGE_DIMENSION &&
        height <= MAX_IMAGE_DIMENSION
      ) {
        return { width, height };
      }
      return null;
    }

    offset += segmentLength;
  }

  return null;
}

function parseWebpDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.byteLength < 30) return null;
  // RIFF....WEBP
  if (
    bytes[0] !== 0x52 ||
    bytes[1] !== 0x49 ||
    bytes[2] !== 0x46 ||
    bytes[3] !== 0x46 ||
    bytes[8] !== 0x57 ||
    bytes[9] !== 0x45 ||
    bytes[10] !== 0x42 ||
    bytes[11] !== 0x50
  ) {
    return null;
  }

  const chunkType = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
  if (chunkType === "VP8 " && bytes.byteLength >= 30) {
    // Keyframe start code 9d 01 2a at offset 23..25
    if (bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) {
      const width = readUint16LE(bytes, 26) & 0x3fff;
      const height = readUint16LE(bytes, 28) & 0x3fff;
      if (width > 0 && height > 0 && width <= MAX_IMAGE_DIMENSION && height <= MAX_IMAGE_DIMENSION) {
        return { width, height };
      }
    }
    return null;
  }

  if (chunkType === "VP8L" && bytes.byteLength >= 25) {
    // Signature byte 0x2f at offset 20
    if (bytes[20] === 0x2f) {
      const b0 = bytes[21];
      const b1 = bytes[22];
      const b2 = bytes[23];
      const b3 = bytes[24];
      const width = 1 + (((b1 & 0x3f) << 8) | b0);
      const height = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
      if (width > 0 && height > 0 && width <= MAX_IMAGE_DIMENSION && height <= MAX_IMAGE_DIMENSION) {
        return { width, height };
      }
    }
    return null;
  }

  if (chunkType === "VP8X" && bytes.byteLength >= 30) {
    const width = 1 + readUint24LE(bytes, 24);
    const height = 1 + readUint24LE(bytes, 27);
    if (width > 0 && height > 0 && width <= MAX_IMAGE_DIMENSION && height <= MAX_IMAGE_DIMENSION) {
      return { width, height };
    }
    return null;
  }

  return null;
}

/**
 * Verifies magic bytes and extracts intrinsic pixel dimensions for PNG, JPEG,
 * and WebP payloads without trusting client-provided MIME types or filenames.
 */
export function parseImageBinary(bytes: Uint8Array): ParsedImageBinary {
  if (!bytes || bytes.byteLength === 0) {
    return { ok: false, error: "فایل تصویر خالی است." };
  }
  if (bytes.byteLength > MAX_UPLOAD_IMAGE_BYTES) {
    return { ok: false, error: "حجم تصویر نباید بیش از ۴ مگابایت باشد." };
  }

  const pngDims = parsePngDimensions(bytes);
  if (pngDims) {
    return {
      ok: true,
      mimeType: "image/png",
      extension: "png",
      width: pngDims.width,
      height: pngDims.height,
    };
  }

  const jpegDims = parseJpegDimensions(bytes);
  if (jpegDims) {
    return {
      ok: true,
      mimeType: "image/jpeg",
      extension: "jpg",
      width: jpegDims.width,
      height: jpegDims.height,
    };
  }

  const webpDims = parseWebpDimensions(bytes);
  if (webpDims) {
    return {
      ok: true,
      mimeType: "image/webp",
      extension: "webp",
      width: webpDims.width,
      height: webpDims.height,
    };
  }

  return {
    ok: false,
    error: "فرمت تصویر پشتیبانی نمی‌شود. فقط تصاویر معتبر PNG، JPG یا WebP مجاز هستند.",
  };
}
