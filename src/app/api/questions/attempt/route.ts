import { NextResponse } from "next/server";
import { checkPublicQuestionAttempt } from "@/lib/question-search-service";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;

    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { ok: false, error: "درخواست نامعتبر است." },
        { status: 400 }
      );
    }

    const questionId =
      typeof body.questionId === "string" ? body.questionId.trim() : "";
    if (!questionId || questionId.length > 128) {
      return NextResponse.json(
        { ok: false, error: "شناسه سؤال معتبر نیست." },
        { status: 400 }
      );
    }

    const selectedIndexNum = Number(body.selectedIndex);
    if (
      !Number.isInteger(selectedIndexNum) ||
      selectedIndexNum < 0 ||
      selectedIndexNum > 3
    ) {
      return NextResponse.json(
        { ok: false, error: "گزینه انتخاب‌شده باید بین ۱ تا ۴ باشد." },
        { status: 400 }
      );
    }

    let packageId: string | undefined;
    if (body.packageId !== undefined && body.packageId !== null) {
      if (typeof body.packageId !== "string") {
        return NextResponse.json(
          { ok: false, error: "شناسه بسته معتبر نیست." },
          { status: 400 }
        );
      }
      const trimmedPkg = body.packageId.trim();
      if (trimmedPkg.length > 128) {
        return NextResponse.json(
          { ok: false, error: "شناسه بسته معتبر نیست." },
          { status: 400 }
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
        { ok: false, error: "سؤال مورد نظر یافت نشد." },
        { status: 404 }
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
  } catch {
    return NextResponse.json(
      { ok: false, error: "خطا در بررسی پاسخ سؤال." },
      { status: 500 }
    );
  }
}
