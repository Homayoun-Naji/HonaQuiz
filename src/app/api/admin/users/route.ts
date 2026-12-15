import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/auth";
import { ensureSchema } from "@/lib/db";

export async function GET(request: Request) {
  const auth = await requireAdminSession();
  if (!auth.ok) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  }

  try {
    const { searchParams } = new URL(request.url);
    const search = (searchParams.get("search") || "").trim();
    const sort = searchParams.get("sort") || "newest";
    const page = Math.max(1, Number(searchParams.get("page")) || 1);
    const limit = Math.min(100, Math.max(1, Number(searchParams.get("limit")) || 25));
    const offset = (page - 1) * limit;

    const db = await ensureSchema();

    const whereClause = search ? "WHERE first_name LIKE ?" : "";
    const whereArgs = search ? [`%${search}%`] : [];

    let orderBy = "id DESC";
    if (sort === "oldest") orderBy = "id ASC";
    else if (sort === "activity") orderBy = "COALESCE(last_activity_at, created_at) DESC, id DESC";
    else if (sort === "name") orderBy = "first_name ASC, id DESC";

    const [countRes, rowsRes] = await Promise.all([
      db.execute({
        sql: `SELECT COUNT(*) AS cnt FROM visitor_names ${whereClause}`,
        args: whereArgs,
      }),
      db.execute({
        sql: `SELECT id, first_name, created_at, last_activity_at
              FROM visitor_names
              ${whereClause}
              ORDER BY ${orderBy}
              LIMIT ? OFFSET ?`,
        args: [...whereArgs, limit, offset],
      }),
    ]);

    const total = Number(countRes.rows[0]?.cnt ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / limit));

    const users = rowsRes.rows.map((r) => ({
      id: Number(r.id),
      firstName: String(r.first_name),
      firstVisitAt: String(r.created_at),
      lastActivityAt: r.last_activity_at ? String(r.last_activity_at) : null,
    }));

    return NextResponse.json({
      ok: true,
      users,
      total,
      page,
      totalPages,
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "خطا در دریافت فهرست کاربران." },
      { status: 500 }
    );
  }
}
