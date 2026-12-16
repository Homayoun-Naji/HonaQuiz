import { NextResponse } from "next/server";
import {
  buildPublicErrorPayload,
  classifyUnexpectedError,
  createRequestId,
} from "@/lib/app-errors";
import { getQuestionImageAssetByFilename } from "@/lib/image-assets-server";
import { logError } from "@/lib/logger";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ filename: string }> }
) {
  let filename: string | undefined;
  try {
    ({ filename } = await context.params);
    const asset = await getQuestionImageAssetByFilename(filename);
    if (!asset) {
      return NextResponse.json(
        buildPublicErrorPayload({
          error: "تصویر مورد نظر یافت نشد.",
          status: 404,
          code: "NOT_FOUND",
        }),
        { status: 404, headers: { "Cache-Control": "no-store" } }
      );
    }

    return new NextResponse(new Uint8Array(asset.data), {
      status: 200,
      headers: {
        "Content-Type": asset.mimeType,
        "Content-Length": String(asset.data.byteLength),
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
        ETag: `"${asset.sha256}"`,
      },
    });
  } catch (err) {
    const requestId = createRequestId();
    const classified = classifyUnexpectedError(err, {
      fallbackMessage: "خطا در بارگذاری تصویر سؤال.",
      resourceId: filename,
    });
    logError("images", "serve_question_image", {
      requestId,
      errorCode: classified.code,
      category: classified.category,
      retryable: classified.retryable,
      resourceId: filename,
      error: err,
    });
    return NextResponse.json(
      buildPublicErrorPayload({
        error: classified.userMessage,
        status: classified.status,
        code: classified.code,
        category: classified.category,
        retryable: classified.retryable,
        requestId,
      }),
      { status: classified.status, headers: { "Cache-Control": "no-store" } }
    );
  }
}
