import { NextResponse } from "next/server";
import { requireStudentSession } from "@/lib/student-auth";
import { resetStudentPackageProgress } from "@/lib/student-sync-repository";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const authResult = await requireStudentSession();
    if (!authResult.ok) {
      return NextResponse.json(
        { ok: false, error: authResult.error },
        { status: authResult.status }
      );
    }

    const body = (await request.json().catch(() => null)) as {
      packageId?: unknown;
      resetAt?: unknown;
    } | null;

    const packageId = typeof body?.packageId === "string" ? body.packageId : "";
    const resetAt =
      typeof body?.resetAt === "string" ? body.resetAt : new Date().toISOString();

    const outcome = await resetStudentPackageProgress(
      authResult.user.id,
      packageId,
      resetAt
    );

    if (!outcome.ok) {
      return NextResponse.json(
        { ok: false, error: outcome.error },
        { status: outcome.status }
      );
    }

    return NextResponse.json(
      {
        ok: true,
        resetAt: outcome.resetAt,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json(
      { ok: false, error: "خطا در بازنشانی وضعیت بسته آموزشی." },
      { status: 500 }
    );
  }
}
