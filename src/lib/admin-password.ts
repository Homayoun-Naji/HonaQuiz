import crypto from "node:crypto";
import { promisify } from "node:util";

const scryptAsync = promisify(
  (
    password: crypto.BinaryLike,
    salt: crypto.BinaryLike,
    keylen: number,
    options: crypto.ScryptOptions,
    callback: (err: Error | null, derivedKey: Buffer) => void
  ) => {
    crypto.scrypt(password, salt, keylen, options, callback);
  }
);

export const MIN_ADMIN_PASSWORD_LENGTH = 12;
export const MAX_ADMIN_PASSWORD_LENGTH = 128;

const SCRYPT_N = 32768;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;
const SCRYPT_SALT_BYTES = 16;
const SCRYPT_MAXMEM = 128 * 1024 * 1024;

/**
 * Valid scrypt hash used to run constant-work verification when an account does
 * not exist, is not SUPER_ADMIN, or has no configured password yet.
 */
export const DUMMY_ADMIN_PASSWORD_HASH =
  "scrypt$N=32768,r=8,p=1$BwcHBwcHBwcHBwcHBwcHBw$D1ZyGxT5DB6FzMcazuXlOFnOw1uIZHJpSd8PHy3Cd-OXwGX9mqDBx3go0WOmOKhiADy1GPKQjyk9G1adCxzqTA";

export type PasswordValidationResult =
  | { ok: true; password: string }
  | { ok: false; error: string };

export function validateAdminPasswordPolicy(
  rawPassword: unknown,
  emailForComparison?: string | null
): PasswordValidationResult {
  if (typeof rawPassword !== "string") {
    return { ok: false, error: "رمز عبور باید یک رشته معتبر باشد." };
  }

  if (rawPassword.includes("\u0000") || /[\r\n]/.test(rawPassword)) {
    return { ok: false, error: "رمز عبور شامل کاراکترهای غیرمجاز است." };
  }

  if (rawPassword.trim().length === 0) {
    return { ok: false, error: "لطفاً رمز عبور را وارد کنید." };
  }

  if (rawPassword.length < MIN_ADMIN_PASSWORD_LENGTH) {
    return {
      ok: false,
      error: `رمز عبور باید حداقل ${MIN_ADMIN_PASSWORD_LENGTH} کاراکتر باشد.`,
    };
  }

  if (rawPassword.length > MAX_ADMIN_PASSWORD_LENGTH) {
    return {
      ok: false,
      error: `رمز عبور نباید بیشتر از ${MAX_ADMIN_PASSWORD_LENGTH} کاراکتر باشد.`,
    };
  }

  const hasLower = /[a-z]/.test(rawPassword);
  const hasUpper = /[A-Z]/.test(rawPassword);
  const hasDigitOrSymbol = /[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?`~]/.test(
    rawPassword
  );

  if (!hasLower || !hasUpper || !hasDigitOrSymbol) {
    return {
      ok: false,
      error:
        "رمز عبور باید شامل حداقل یک حرف کوچک انگلیسی، یک حرف بزرگ انگلیسی و یک عدد یا علامت باشد.",
    };
  }

  if (typeof emailForComparison === "string" && emailForComparison.trim()) {
    const normalizedEmail = emailForComparison.trim().toLowerCase();
    const normalizedPass = rawPassword.trim().toLowerCase();
    const localPart = normalizedEmail.split("@")[0] ?? "";
    if (
      normalizedPass === normalizedEmail ||
      (localPart.length >= 4 && normalizedPass.includes(localPart))
    ) {
      return {
        ok: false,
        error: "رمز عبور نباید مشابه یا شامل نشانی ایمیل مدیر باشد.",
      };
    }
  }

  return { ok: true, password: rawPassword };
}

/**
 * Hashes an admin password using Node.js OpenSSL `scrypt` (memory-hard KDF).
 * Chosen over Argon2id for deterministic cross-runtime compatibility across
 * Vercel Node.js 20/22/24 serverless functions with zero native addon binaries.
 */
export async function hashAdminPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(SCRYPT_SALT_BYTES);
  const derived = await scryptAsync(password, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: SCRYPT_MAXMEM,
  });
  return `scrypt$N=${SCRYPT_N},r=${SCRYPT_R},p=${SCRYPT_P}$${salt.toString("base64url")}$${derived.toString("base64url")}`;
}

interface ParsedScryptHash {
  N: number;
  r: number;
  p: number;
  salt: Buffer;
  expected: Buffer;
}

function parseScryptHash(storedHash: string): ParsedScryptHash | null {
  if (typeof storedHash !== "string") return null;
  const parts = storedHash.split("$");
  if (parts.length !== 4 || parts[0] !== "scrypt") {
    return null;
  }

  const paramMatches = /^N=(\d+),r=(\d+),p=(\d+)$/.exec(parts[1]);
  if (!paramMatches) return null;

  const N = Number(paramMatches[1]);
  const r = Number(paramMatches[2]);
  const p = Number(paramMatches[3]);

  const isPowerOfTwo = N >= 16384 && N <= 131072 && (N & (N - 1)) === 0;
  if (!isPowerOfTwo || !Number.isInteger(r) || r < 1 || r > 16 || !Number.isInteger(p) || p < 1 || p > 4) {
    return null;
  }

  try {
    const salt = Buffer.from(parts[2], "base64url");
    const expected = Buffer.from(parts[3], "base64url");
    if (salt.length < 16 || expected.length < 32 || expected.length > 128) {
      return null;
    }
    return { N, r, p, salt, expected };
  } catch {
    return null;
  }
}

export async function verifyAdminPassword(
  password: string,
  storedHash: string
): Promise<boolean> {
  if (
    typeof password !== "string" ||
    password.length === 0 ||
    password.length > MAX_ADMIN_PASSWORD_LENGTH
  ) {
    return false;
  }

  const parsed = parseScryptHash(storedHash);
  if (!parsed) {
    return false;
  }

  try {
    const derived = await scryptAsync(password, parsed.salt, parsed.expected.length, {
      N: parsed.N,
      r: parsed.r,
      p: parsed.p,
      maxmem: SCRYPT_MAXMEM,
    });

    if (derived.length !== parsed.expected.length) {
      return false;
    }
    return crypto.timingSafeEqual(derived, parsed.expected);
  } catch {
    return false;
  }
}
