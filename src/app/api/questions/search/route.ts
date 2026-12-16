import { NextResponse } from "next/server";
import {
  buildPublicErrorPayload,
  classifyUnexpectedError,
  createRequestId,
} from "@/lib/app-errors";
import { logError } from "@/lib/logger";
import { validateSearchQueryParams } from "@/lib/question-search";
import { searchPublicQuestionBank } from "@/lib/question-search-service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const validation = validateSearchQueryParams(searchParams);

    if (!validation.ok) {
      return NextResponse.json(
        buildPublicErrorPayload({
          error: validation.error,
          status: 400,
        }),
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    const result = await searchPublicQuestionBank(validation.filters);

    return NextResponse.json(
      {
        ok: true,
        items: result.items,
        total: result.total,
        page: result.page,
        limit: result.limit,
        totalPages: result.totalPages,
        facets: result.facets,
        degraded: result.degraded,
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
      fallbackMessage: "خطا در جستجوی بانک سوالات. لطفاً دوباره تلاش کنید.",
    });
    logError("search", "search_question_bank", {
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
