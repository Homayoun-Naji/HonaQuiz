import { NextResponse } from "next/server";
import { requireStudentSession } from "@/lib/student-auth";
import {
  getStudentAccountAndProfile,
  upsertStudentProfile,
} from "@/lib/student-profile-repository";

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

    const loaded = await getStudentAccountAndProfile(authResult.user.id);
    if (!loaded) {
      return NextResponse.json(
        { ok: false, error: "حساب کاربری یافت نشد." },
        { status: 404 }
      );
    }

    return NextResponse.json(
      {
        ok: true,
        account: {
          id: loaded.account.id,
          email: loaded.account.email,
          googleName: loaded.account.googleName,
          googleGivenName: loaded.account.googleGivenName,
          googleFamilyName: loaded.account.googleFamilyName,
        },
        profile: loaded.profile,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json(
      { ok: false, error: "خطا در دریافت اطلاعات پروفایل." },
      { status: 500 }
    );
  }
}

export async function PUT(request: Request) {
  try {
    const authResult = await requireStudentSession();
    if (!authResult.ok) {
      return NextResponse.json(
        { ok: false, error: authResult.error },
        { status: authResult.status }
      );
    }

    const rawBody = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
      return NextResponse.json(
        { ok: false, error: "درخواست نامعتبر است." },
        { status: 400 }
      );
    }

    // Never trust client-supplied email or userId; strip them before validation.
    const {
      email: _ignoredEmail,
      userId: _ignoredUserId,
      id: _ignoredId,
      ...sanitizedInput
    } = rawBody;
    void _ignoredEmail;
    void _ignoredUserId;
    void _ignoredId;

    const result = await upsertStudentProfile(authResult.user.id, sanitizedInput);
    if (!result.ok) {
      return NextResponse.json(
        {
          ok: false,
          error: result.error,
          ...(result.fieldErrors ? { fieldErrors: result.fieldErrors } : {}),
        },
        { status: result.status }
      );
    }

    return NextResponse.json(
      {
        ok: true,
        profile: result.profile,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json(
      { ok: false, error: "خطا در ذخیره اطلاعات پروفایل." },
      { status: 500 }
    );
  }
}
