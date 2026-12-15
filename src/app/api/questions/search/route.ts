import { NextResponse } from "next/server";
import { validateSearchQueryParams } from "@/lib/question-search";
import { searchPublicQuestionBank } from "@/lib/question-search-service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const validation = validateSearchQueryParams(searchParams);

    if (!validation.ok) {
      return NextResponse.json(
        { ok: false, error: validation.error },
        { status: 400 }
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
  } catch {
    return NextResponse.json(
      { ok: false, error: "خطا در جستجوی بانک سوالات." },
      { status: 500 }
    );
  }
}
