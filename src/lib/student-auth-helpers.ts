import { normalizeEmail } from "./student-profile.ts";

export interface StudentAuthEnvDiagnostic {
  ok: boolean;
  missing: string[];
}

export interface GoogleSignInProfileInput {
  email?: string | null;
  email_verified?: boolean | null;
}

export interface GoogleSignInAccountInput {
  provider?: string | null;
  providerAccountId?: string | null;
}

let runtimeConfigWarned = false;

const GMAIL_REGEX = /^[a-z0-9](?:[a-z0-9._%+-]{0,62}[a-z0-9])?@gmail\.com$/;

export function validateAndNormalizeAdminGmail(
  rawEmail: unknown
): { ok: true; email: string } | { ok: false; error: string } {
  if (typeof rawEmail !== "string") {
    return { ok: false, error: "نشانی ایمیل باید یک رشته معتبر باشد." };
  }
  const normalized = normalizeEmail(rawEmail);
  if (!normalized || normalized.length > 254 || /\s/.test(normalized)) {
    return { ok: false, error: "نشانی ایمیل گوگل معتبر نیست." };
  }
  const [localPart] = normalized.split("@");
  if (!localPart || localPart.includes("..") || !GMAIL_REGEX.test(normalized)) {
    return {
      ok: false,
      error: "فقط نشانی‌های معتبر جیمیل (@gmail.com) مجاز هستند.",
    };
  }
  return { ok: true, email: normalized };
}

export function checkStudentAuthEnv(
  env: Record<string, string | undefined> = process.env
): StudentAuthEnvDiagnostic {
  const missing: string[] = [];
  if (!env.AUTH_SECRET?.trim() && !env.NEXTAUTH_SECRET?.trim()) {
    missing.push("AUTH_SECRET");
  }
  if (!env.AUTH_GOOGLE_ID?.trim()) {
    missing.push("AUTH_GOOGLE_ID");
  }
  if (!env.AUTH_GOOGLE_SECRET?.trim()) {
    missing.push("AUTH_GOOGLE_SECRET");
  }
  return { ok: missing.length === 0, missing };
}

export function warnIfStudentAuthRuntimeMisconfigured(): void {
  if (runtimeConfigWarned) return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  if (process.env.NODE_ENV !== "production") return;

  const diag = checkStudentAuthEnv();
  if (!diag.ok) {
    runtimeConfigWarned = true;
    console.error(
      `[HonaQuiz Auth] Missing required production environment variable(s): ${diag.missing.join(", ")}`
    );
  }
}

export function evaluateGoogleSignInEligibility(params: {
  account?: GoogleSignInAccountInput | null;
  profile?: GoogleSignInProfileInput | null;
}): { allowed: true; email: string } | { allowed: false; reason: string } {
  const { account, profile } = params;
  if (!account || account.provider !== "google") {
    return { allowed: false, reason: "non_google_provider" };
  }
  if (!account.providerAccountId || account.providerAccountId.trim().length === 0) {
    return { allowed: false, reason: "missing_provider_account_id" };
  }
  if (!profile || profile.email_verified !== true) {
    return { allowed: false, reason: "unverified_email" };
  }
  const email = typeof profile.email === "string" ? normalizeEmail(profile.email) : "";
  if (!email || !email.includes("@")) {
    return { allowed: false, reason: "invalid_email" };
  }
  return { allowed: true, email };
}
