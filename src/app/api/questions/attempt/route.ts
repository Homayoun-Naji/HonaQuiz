import { NextResponse } from "next/server";
import {
  buildPublicErrorPayload,
  classifyUnexpectedError,
  createRequestId,
} from "@/lib/app-errors";
import { logError } from "@/lib/logger";
import { checkPublicQuestionAttempt } from "@/lib/question-search-service";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json(
        buildPublicErrorPayload({
          error: "درخواست نامعتبر است.",
          status: 400,
          code: "INVALID_JSON_BODY",
        }),
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    const questionId =
      typeof body.questionId === "string" ? body.questionId.trim() : "";
    if (!questionId || questionId.length > 128) {
      return NextResponse.json(
        buildPublicErrorPayload({
          error: "شناسه سؤال معتبر نیست.",
          status: 400,
        }),
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    const selectedIndexNum = Number(body.selectedIndex);
    if (
      !Number.isInteger(selectedIndexNum) ||
      selectedIndexNum < 0 ||
      selectedIndexNum > 3
    ) {
      return NextResponse.json(
        buildPublicErrorPayload({
          error: "گزینه انتخاب‌شده باید بین ۱ تا ۴ باشد.",
          status: 400,
        }),
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    let packageId: string | undefined;
    if (body.packageId !== undefined && body.packageId !== null) {
      if (typeof body.packageId !== "string") {
        return NextResponse.json(
          buildPublicErrorPayload({
            error: "شناسه بسته معتبر نیست.",
            status: 400,
          }),
          { status: 400, headers: { "Cache-Control": "no-store" } }
        );
      }
      const trimmedPkg = body.packageId.trim();
      if (trimmedPkg.length > 128) {
        return NextResponse.json(
          buildPublicErrorPayload({
            error: "شناسه بسته معتبر نیست.",
            status: 400,
          }),
          { status: 400, headers: { "Cache-Control": "no-store" } }
        );
      }
      if (trimmedPkg) {
        packageId = trimmedPkg;
      }
    }

    const { reveal, degraded } = await checkPublicQuestionAttempt({
      questionId,
      selectedIndex: selectedIndexNum as 0 | 1 | 2 | 3,
      packageId,
    });

    if (!reveal) {
      return NextResponse.json(
        buildPublicErrorPayload({
          error: "سؤال مورد نظر یافت نشد.",
          status: 404,
          code: "NOT_FOUND",
        }),
        { status: 404, headers: { "Cache-Control": "no-store" } }
      );
    }

    return NextResponse.json(
      {
        ok: true,
        ...reveal,
        degraded,
      },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  } catch (err) {
    const requestId = createRequestId();
    const classified = classifyUnexpectedError(err, {
      fallbackMessage: "خطا در بررسی پاسخ سؤال. لطفاً دوباره تلاش کنید.",
    });
    logError("search", "check_question_attempt", {
      requestId,
      errorCode: classified.code,
      category: classified.category,
      retryable: classified.retryable,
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
