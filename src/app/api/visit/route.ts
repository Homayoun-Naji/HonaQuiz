import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { ensureSchema } from "@/lib/db";

interface VisitBody {
  visitorToken?: string;
  firstName?: string;
  countVisit?: boolean;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as VisitBody;
    const db = await ensureSchema();
    const now = new Date().toISOString();

    const rawToken = typeof body.visitorToken === "string" ? body.visitorToken.trim() : "";
    const countVisit = body.countVisit !== false;
    const tokenHash =
      rawToken.length >= 8
        ? crypto.createHash("sha256").update(rawToken).digest("hex")
        : null;

    if (countVisit) {
      await db.execute({
        sql: "UPDATE counters SET value = value + 1 WHERE key = 'total_visits'",
        args: [],
      });
    }

    if (tokenHash) {
      const existing = await db.execute({
        sql: "SELECT token_hash FROM visitor_tokens WHERE token_hash = ?",
        args: [tokenHash],
      });
      if (existing.rows.length === 0) {
        await db.batch([
          {
            sql: "INSERT OR IGNORE INTO visitor_tokens (token_hash, created_at, last_activity_at) VALUES (?, ?, ?)",
            args: [tokenHash, now, now],
          },
          {
            sql: "UPDATE counters SET value = value + 1 WHERE key = 'unique_visitors'",
            args: [],
          },
        ]);
      } else {
        await db.execute({
          sql: "UPDATE visitor_tokens SET last_activity_at = ? WHERE token_hash = ?",
          args: [now, tokenHash],
        });
      }
    }

    const cleanName =
      typeof body.firstName === "string" ? body.firstName.trim().slice(0, 60) : "";

    if (cleanName.length > 0) {
      if (tokenHash) {
        const existingUser = await db.execute({
          sql: "SELECT id FROM visitor_names WHERE token_hash = ? LIMIT 1",
          args: [tokenHash],
        });
        if (existingUser.rows.length > 0) {
          await db.execute({
            sql: "UPDATE visitor_names SET first_name = ?, last_activity_at = ? WHERE id = ?",
            args: [cleanName, now, Number(existingUser.rows[0].id)],
          });
        } else if (!countVisit) {
          await db.execute({
            sql: "INSERT INTO visitor_names (first_name, created_at, token_hash, last_activity_at) VALUES (?, ?, ?, ?)",
            args: [cleanName, now, tokenHash, now],
          });
        }
      } else if (!countVisit) {
        await db.execute({
          sql: "INSERT INTO visitor_names (first_name, created_at, last_activity_at) VALUES (?, ?, ?)",
          args: [cleanName, now, now],
        });
      }
    } else if (tokenHash) {
      await db.execute({
        sql: "UPDATE visitor_names SET last_activity_at = ? WHERE token_hash = ?",
        args: [now, tokenHash],
      });
    }

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
