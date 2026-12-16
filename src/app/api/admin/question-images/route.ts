import { NextResponse } from "next/server";
import { handleAdminRouteError, jsonNoStore } from "@/lib/admin-api-handlers";
import { buildAdminErrorPayload } from "@/lib/app-errors";
import { requireAdminSession } from "@/lib/auth";
import { MAX_UPLOAD_IMAGE_BYTES } from "@/lib/image-assets";
import { saveQuestionImageAsset } from "@/lib/image-assets-server";
import { verifySameOriginMutationRequest } from "@/lib/request-security";

export const dynamic = "force-dynamic";

const IMAGE_MULTIPART_OVERHEAD_BYTES = 1024 * 1024;

export async function POST(request: Request) {
  const operation = "admin.question_images.upload";
  const originCheck = verifySameOriginMutationRequest(request);
  if (!originCheck.ok) {
    return jsonNoStore(
      buildAdminErrorPayload({
        error: originCheck.error,
        status: originCheck.status,
        operation,
        code: "ORIGIN_FORBIDDEN",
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

  const rawContentLength = request.headers.get("content-length");
  const contentLength = rawContentLength ? Number(rawContentLength) : 0;
  if (
    Number.isFinite(contentLength) &&
    contentLength > MAX_UPLOAD_IMAGE_BYTES + IMAGE_MULTIPART_OVERHEAD_BYTES
  ) {
    return jsonNoStore(
      buildAdminErrorPayload({
        error: "حجم تصویر نباید بیش از ۴ مگابایت باشد.",
        status: 413,
        operation,
        code: "PAYLOAD_TOO_LARGE",
      }),
      413
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return jsonNoStore(
      buildAdminErrorPayload({
        error: "فرمت درخواست بارگذاری تصویر معتبر نیست.",
        status: 400,
        operation,
        code: "VALIDATION_ERROR",
      }),
      400
    );
  }

  try {
    const file = formData.get("file");
    if (!file || typeof file === "string") {
      return jsonNoStore(
        buildAdminErrorPayload({
          error: "فایل تصویر ارسال نشده است.",
          status: 400,
          operation,
        }),
        400
      );
    }

    if (file.size === 0) {
      return jsonNoStore(
        buildAdminErrorPayload({
          error: "فایل تصویر خالی است.",
          status: 400,
          operation,
        }),
        400
      );
    }

    if (file.size > MAX_UPLOAD_IMAGE_BYTES) {
      return jsonNoStore(
        buildAdminErrorPayload({
          error: "حجم تصویر نباید بیش از ۴ مگابایت باشد.",
          status: 413,
          operation,
          code: "PAYLOAD_TOO_LARGE",
        }),
        413
      );
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const saved = await saveQuestionImageAsset(bytes);
    if (!saved.ok) {
      return jsonNoStore(
        buildAdminErrorPayload({
          error: saved.error,
          status: 400,
          operation,
        }),
        400
      );
    }

    return NextResponse.json(
      {
        ok: true,
        image: {
          src: saved.asset.src,
          width: saved.asset.width,
          height: saved.asset.height,
          mimeType: saved.asset.mimeType,
          sizeBytes: saved.asset.sizeBytes,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    return handleAdminRouteError(err, {
      operation,
      subsystem: "images",
      fallbackMessage: "خطا در بارگذاری فایل تصویر.",
    });
  }
}
