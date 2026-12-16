import crypto from "node:crypto";
import type { Client } from "@libsql/client";
import { ensureSchema, withDbWriteLock } from "./db.ts";
import {
  parseImageBinary,
  parseUploadedImageFilename,
  UPLOADED_QUESTION_IMAGE_PREFIX,
  type SupportedImageExtension,
  type SupportedImageMime,
} from "./image-assets.ts";

export interface StoredQuestionImageAsset {
  id: string;
  src: string;
  mimeType: SupportedImageMime;
  extension: SupportedImageExtension;
  width: number;
  height: number;
  sizeBytes: number;
  sha256: string;
}

export interface LoadedQuestionImageAsset {
  id: string;
  mimeType: string;
  extension: string;
  width: number;
  height: number;
  sha256: string;
  data: Uint8Array;
}

function toUint8Array(raw: unknown): Uint8Array {
  if (raw instanceof Uint8Array) return raw;
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
  if (ArrayBuffer.isView(raw)) {
    return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
  }
  return Buffer.from(String(raw ?? ""), "binary");
}

export async function saveQuestionImageAsset(
  bytes: Uint8Array,
  getDb: () => Promise<Client> = ensureSchema
): Promise<
  | { ok: true; asset: StoredQuestionImageAsset }
  | { ok: false; error: string }
> {
  const parsed = parseImageBinary(bytes);
  if (!parsed.ok) {
    return parsed;
  }

  const sha256 = crypto.createHash("sha256").update(bytes).digest("hex");
  const db = await getDb();

  return withDbWriteLock(db, async () => {
    // Deduplicate identical uploads by content hash + mime type
    const existing = await db.execute({
      sql: `SELECT id, mime_type, extension, width, height, size_bytes, sha256
            FROM question_image_assets
            WHERE sha256 = ? AND mime_type = ?
            LIMIT 1`,
      args: [sha256, parsed.mimeType],
    });

    if (existing.rows.length > 0) {
      const row = existing.rows[0];
      const id = String(row.id);
      const ext = String(row.extension) as SupportedImageExtension;
      return {
        ok: true,
        asset: {
          id,
          src: `${UPLOADED_QUESTION_IMAGE_PREFIX}${id}.${ext}`,
          mimeType: String(row.mime_type) as SupportedImageMime,
          extension: ext,
          width: Number(row.width),
          height: Number(row.height),
          sizeBytes: Number(row.size_bytes),
          sha256: String(row.sha256),
        },
      };
    }

    const id = `hq-img-${sha256.slice(0, 16)}-${crypto.randomBytes(3).toString("hex")}`;
    const createdAt = new Date().toISOString();

    await db.execute({
      sql: `INSERT INTO question_image_assets
            (id, mime_type, extension, width, height, size_bytes, sha256, data, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        id,
        parsed.mimeType,
        parsed.extension,
        parsed.width,
        parsed.height,
        bytes.byteLength,
        sha256,
        Buffer.from(bytes),
        createdAt,
      ],
    });

    return {
      ok: true,
      asset: {
        id,
        src: `${UPLOADED_QUESTION_IMAGE_PREFIX}${id}.${parsed.extension}`,
        mimeType: parsed.mimeType,
        extension: parsed.extension,
        width: parsed.width,
        height: parsed.height,
        sizeBytes: bytes.byteLength,
        sha256,
      },
    };
  });
}

export async function getQuestionImageAssetByFilename(
  filename: string,
  getDb: () => Promise<Client> = ensureSchema
): Promise<LoadedQuestionImageAsset | null> {
  const parsedName = parseUploadedImageFilename(filename);
  if (!parsedName) return null;

  const db = await getDb();
  const res = await db.execute({
    sql: `SELECT id, mime_type, extension, width, height, sha256, data
          FROM question_image_assets
          WHERE id = ?
          LIMIT 1`,
    args: [parsedName.id],
  });

  if (res.rows.length === 0) return null;
  const row = res.rows[0];
  return {
    id: String(row.id),
    mimeType: String(row.mime_type),
    extension: String(row.extension),
    width: Number(row.width),
    height: Number(row.height),
    sha256: String(row.sha256),
    data: toUint8Array(row.data),
  };
}
