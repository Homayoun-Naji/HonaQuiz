import crypto from "node:crypto";
import { cookies } from "next/headers";
import { ensureSchema } from "@/lib/db";

const SESSION_COOKIE_NAME = "hq_admin_session";
const SESSION_TTL_SECONDS = 60 * 60 * 12; // 12 hours

function getSessionSecret(): string {
  return (
    process.env.ADMIN_SESSION_SECRET ||
    "dev-only-honaquiz-secret-please-set-ADMIN_SESSION_SECRET-in-production"
  );
}

export function getBootstrapAdminPhone(): string {
  return process.env.ADMIN_PHONE || "09010644801";
}

export function getBootstrapAdminPassword(): string {
  return process.env.ADMIN_INITIAL_PASSWORD || "1234";
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, expectedHex] = storedHash.split(":");
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export async function ensureBootstrapAdmin() {
  const db = await ensureSchema();
  const phone = getBootstrapAdminPhone();
  const res = await db.execute({
    sql: "SELECT phone, password_hash, must_change_password FROM admin_config WHERE phone = ?",
    args: [phone],
  });
  if (res.rows.length === 0) {
    const initialHash = hashPassword(getBootstrapAdminPassword());
    await db.execute({
      sql: "INSERT INTO admin_config (phone, password_hash, must_change_password, updated_at) VALUES (?, ?, 1, ?)",
      args: [phone, initialHash, new Date().toISOString()],
    });
    return { phone, passwordHash: initialHash, mustChangePassword: true };
  }
  const row = res.rows[0];
  return {
    phone: String(row.phone),
    passwordHash: String(row.password_hash),
    mustChangePassword: Number(row.must_change_password) === 1,
  };
}

export interface AdminSessionPayload {
  phone: string;
  mustChangePassword: boolean;
  exp: number;
}

export function signSessionToken(payload: AdminSessionPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): AdminSessionPayload | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(encoded)
    .digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const payload = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf-8")
    ) as AdminSessionPayload;
    if (Date.now() / 1000 > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

export async function getAdminSession(): Promise<AdminSessionPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  return verifySessionToken(token);
}

export async function setAdminSessionCookie(payload: Omit<AdminSessionPayload, "exp">) {
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const token = signSessionToken({ ...payload, exp });
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

export async function clearAdminSessionCookie() {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);
}

export async function requireAdminSession(): Promise<
  | { ok: true; session: AdminSessionPayload }
  | { ok: false; status: 401 | 403; error: string }
> {
  const session = await getAdminSession();
  if (!session) {
    return { ok: false, status: 401, error: "Unauthorized" };
  }
  if (session.mustChangePassword) {
    return { ok: false, status: 403, error: "Password change required" };
  }
  return { ok: true, session };
}
