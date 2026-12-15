import { NextResponse } from "next/server";
import {
  ensureBootstrapAdmin,
  setAdminSessionCookie,
  verifyPassword,
} from "@/lib/auth";

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      phone?: string;
      password?: string;
    };

    const phone = typeof body.phone === "string" ? body.phone.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (!phone || !password) {
      return NextResponse.json(
        { ok: false, error: "شماره موبایل و رمز عبور الزامی است." },
        { status: 400 }
      );
    }

    const admin = await ensureBootstrapAdmin();
    if (phone !== admin.phone || !verifyPassword(password, admin.passwordHash)) {
      return NextResponse.json(
        { ok: false, error: "شماره موبایل یا رمز عبور نادرست است." },
        { status: 401 }
      );
    }

    await setAdminSessionCookie({
      phone: admin.phone,
      mustChangePassword: admin.mustChangePassword,
    });

    return NextResponse.json({
      ok: true,
      mustChangePassword: admin.mustChangePassword,
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "خطا در ورود به پنل مدیریت." },
      { status: 500 }
    );
  }
}
