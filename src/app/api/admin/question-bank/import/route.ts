import { NextResponse } from "next/server";
import { handleAdminRouteError, jsonNoStore } from "@/lib/admin-api-handlers";
import { buildAdminErrorPayload } from "@/lib/app-errors";
import { requireAdminSession } from "@/lib/auth";
import { importQuestionBankArchive } from "@/lib/question-bank";
import { MAX_COMPRESSED_ARCHIVE_BYTES } from "@/lib/question-bank-archive";
import { verifySameOriginMutationRequest } from "@/lib/request-security";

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
  const operation = "admin.question_bank.import";
  const originCheck = verifySameOriginMutationRequest(request);
  if (!originCheck.ok) {
    return jsonNoStore(
      buildAdminErrorPayload({
        error: originCheck.error,
        status: originCheck.status,
        operation,
        code: "ORIGIN_FORBIDDEN",
        errors: [originCheck.error],
      }),
      originCheck.status
    );
  }

  let auth;
  try {
    auth = await requireAdminSession();
  } catch (err) {
    return handleAdminRouteError(err, {
      operation: `${operation}.auth`,
      subsystem: "auth",
      fallbackMessage: "خطا در بررسی دسترسی مدیر.",
    });
  }
  if (!auth.ok) {
    return jsonNoStore(
      buildAdminErrorPayload({
        error: auth.error,
        status: auth.status,
        operation,
        code: auth.status === 401 ? "AUTH_REQUIRED" : "FORBIDDEN",
      }),
      auth.status
    );
  }

  try {
    let bytes: Uint8Array | null;
    try {
      bytes = await extractUploadBytes(request);
    } catch (uploadErr) {
      if (uploadErr instanceof Error && uploadErr.message === "FILE_TOO_LARGE") {
        const msg = "حجم فایل ارسالی بیش از حد مجاز (۲۵ مگابایت) است.";
        return jsonNoStore(
          buildAdminErrorPayload({
            error: msg,
            status: 413,
            operation,
            code: "PAYLOAD_TOO_LARGE",
            errors: [msg],
          }),
          413
        );
      }
      const msg = "فرمت ارسال فایل آرشیو نامعتبر است.";
      return jsonNoStore(
        buildAdminErrorPayload({
          error: msg,
          status: 400,
          operation,
          code: "VALIDATION_ERROR",
          errors: [msg],
        }),
        400
      );
    }

    if (!bytes || bytes.byteLength === 0) {
      const msg = "فایل آرشیو ارسال نشده یا خالی است.";
      return jsonNoStore(
        buildAdminErrorPayload({
          error: msg,
          status: 400,
          operation,
          errors: [msg],
        }),
        400
      );
    }

    const result = await importQuestionBankArchive(bytes);
    if (!result.ok) {
      return jsonNoStore(
        buildAdminErrorPayload({
          error: result.error,
          status: result.status,
          operation,
          operationStatus: result.operationStatus ?? "failed",
          resourceId: result.backupId,
          errors: result.errors,
          recommendedAction:
            result.status === 400
              ? "ساختار و خطاهای فایل آرشیو را برطرف کرده و دوباره درون‌ریزی را اجرا کنید (هیچ تغییری در بانک اعمال نشد)."
              : "تغییرات بانک سوالات به‌صورت خودکار بازگشت داده شد؛ شناسه پیگیری و وضعیت سرویس پایگاه داده را بررسی کنید.",
        }),
        result.status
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
    return handleAdminRouteError(err, {
      operation,
      subsystem: "question-bank",
      fallbackMessage: "خطا در پردازش فایل آرشیو بانک سوالات.",
      operationStatus: "rolled_back",
    });
  }
}
