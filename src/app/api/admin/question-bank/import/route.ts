import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/auth";
import { importQuestionBankArchive } from "@/lib/question-bank";
import { MAX_COMPRESSED_ARCHIVE_BYTES } from "@/lib/question-bank-archive";

export const dynamic = "force-dynamic";

const MULTIPART_OVERHEAD_BYTES = 1024 * 1024;

async function readStreamWithLimit(
  stream: ReadableStream<Uint8Array>,
  maxBytes: number
): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new Error("FILE_TOO_LARGE");
    }
    chunks.push(value);
  }

  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

async function extractUploadBytes(request: Request): Promise<Uint8Array | null> {
  const contentType = (request.headers.get("content-type") || "").toLowerCase();
  const rawContentLength = request.headers.get("content-length");
  const contentLength = rawContentLength ? Number(rawContentLength) : 0;

  if (contentType.includes("multipart/form-data")) {
    if (
      Number.isFinite(contentLength) &&
      contentLength > MAX_COMPRESSED_ARCHIVE_BYTES + MULTIPART_OVERHEAD_BYTES
    ) {
      throw new Error("FILE_TOO_LARGE");
    }

    const formData = await request.formData();
    const file = formData.get("file");
    if (!file || typeof file === "string") {
      return null;
    }
    if (file.size > MAX_COMPRESSED_ARCHIVE_BYTES) {
      throw new Error("FILE_TOO_LARGE");
    }
    const ab = await file.arrayBuffer();
    if (ab.byteLength > MAX_COMPRESSED_ARCHIVE_BYTES) {
      throw new Error("FILE_TOO_LARGE");
    }
    return new Uint8Array(ab);
  }

  if (
    Number.isFinite(contentLength) &&
    contentLength > MAX_COMPRESSED_ARCHIVE_BYTES
  ) {
    throw new Error("FILE_TOO_LARGE");
  }

  if (request.body) {
    return readStreamWithLimit(request.body, MAX_COMPRESSED_ARCHIVE_BYTES);
  }

  const ab = await request.arrayBuffer();
  if (ab.byteLength > MAX_COMPRESSED_ARCHIVE_BYTES) {
    throw new Error("FILE_TOO_LARGE");
  }
  return new Uint8Array(ab);
}

export async function POST(request: Request) {
  const auth = await requireAdminSession();
  if (!auth.ok) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  }

  try {
    const bytes = await extractUploadBytes(request);
    if (!bytes || bytes.byteLength === 0) {
      return NextResponse.json(
        {
          ok: false,
          error: "فایل آرشیو ارسال نشده یا خالی است.",
          errors: ["فایل آرشیو ارسال نشده یا خالی است."],
        },
        { status: 400 }
      );
    }

    const result = await importQuestionBankArchive(bytes);
    if (!result.ok) {
      return NextResponse.json(
        {
          ok: false,
          error: result.error,
          errors: result.errors,
        },
        { status: result.status }
      );
    }

    return NextResponse.json({
      ok: true,
      importedPackages: result.importedPackages,
      importedQuestions: result.importedQuestions,
      overridesApplied: result.overridesApplied,
      backup: result.backup,
    });
  } catch (err) {
    if (err instanceof Error && err.message === "FILE_TOO_LARGE") {
      return NextResponse.json(
        {
          ok: false,
          error: "حجم فایل ارسالی بیش از حد مجاز (۲۵ مگابایت) است.",
          errors: ["حجم فایل ارسالی بیش از حد مجاز (۲۵ مگابایت) است."],
        },
        { status: 413 }
      );
    }
    return NextResponse.json(
      {
        ok: false,
        error: "خطا در پردازش فایل آرشیو بانک سوالات.",
        errors: ["خطا در پردازش فایل آرشیو بانک سوالات."],
      },
      { status: 500 }
    );
  }
}
