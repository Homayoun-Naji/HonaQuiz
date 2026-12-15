import { NextResponse } from "next/server";
import {
  ensureBootstrapAdmin,
  getAdminSession,
  getBootstrapAdminPassword,
  hashPassword,
  setAdminSessionCookie,
  verifyPassword,
} from "@/lib/auth";
import { ensureSchema } from "@/lib/db";

export async function POST(request: Request) {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "احراز هویت نشده است." },
      { status: 401 }
    );
  }

  try {
    const body = (await request.json().catch(() => ({}))) as {
      currentPassword?: string;
      newPassword?: string;
    };

    const currentPassword =
      typeof body.currentPassword === "string" ? body.currentPassword : "";
    const newPassword =
      typeof body.newPassword === "string" ? body.newPassword : "";

    if (newPassword.length < 6) {
      return NextResponse.json(
        { ok: false, error: "رمز عبور جدید باید حداقل ۶ کاراکتر باشد." },
        { status: 400 }
      );
    }

    if (newPassword === getBootstrapAdminPassword()) {
      return NextResponse.json(
        { ok: false, error: "امکان انتخاب رمز عبور پیش‌فرض وجود ندارد." },
        { status: 400 }
      );
    }

    const admin = await ensureBootstrapAdmin();
    if (
      session.phone !== admin.phone ||
      !verifyPassword(currentPassword, admin.passwordHash)
    ) {
      return NextResponse.json(
        { ok: false, error: "رمز عبور فعلی نادرست است." },
        { status: 400 }
      );
    }

    const db = await ensureSchema();
    const newHash = hashPassword(newPassword);
    await db.execute({
      sql: "UPDATE admin_config SET password_hash = ?, must_change_password = 0, updated_at = ? WHERE phone = ?",
      args: [newHash, new Date().toISOString(), admin.phone],
    });

    await setAdminSessionCookie({
      phone: admin.phone,
      mustChangePassword: false,
    });

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json(
      { ok: false, error: "خطا در تغییر رمز عبور." },
      { status: 500 }
    );
  }
}
