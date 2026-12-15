import { NextResponse } from "next/server";
import { requireStudentSession } from "@/lib/student-auth";
import {
  getStudentProgressMap,
  syncStudentProgress,
} from "@/lib/student-sync-repository";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const authResult = await requireStudentSession();
    if (!authResult.ok) {
      return NextResponse.json(
        { ok: false, error: authResult.error },
        { status: authResult.status }
      );
    }

    const resultsMap = await getStudentProgressMap(authResult.user.id);
    return NextResponse.json(
      {
        ok: true,
        resultsMap,
        syncedAt: new Date().toISOString(),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json(
      { ok: false, error: "خطا در دریافت وضعیت پیشرفت از سرور." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const authResult = await requireStudentSession();
    if (!authResult.ok) {
      return NextResponse.json(
        { ok: false, error: authResult.error },
        { status: authResult.status }
      );
    }

    const body = (await request.json().catch(() => null)) as unknown;
    const outcome = await syncStudentProgress(authResult.user.id, body);

    if (!outcome.ok) {
      return NextResponse.json(
        { ok: false, error: outcome.error },
        { status: outcome.status }
      );
    }

    return NextResponse.json(
      {
        ok: true,
        resultsMap: outcome.resultsMap,
        summary: outcome.summary,
        syncedAt: outcome.syncedAt,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json(
      { ok: false, error: "خطا در همگام‌سازی اطلاعات با سرور." },
      { status: 500 }
    );
  }
}
