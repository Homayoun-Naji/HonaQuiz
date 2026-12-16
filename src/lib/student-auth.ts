import NextAuth from "next-auth";
import type { StudentSessionUser } from "@/types/student";
import {
  createStudentAuthConfig,
  getSuperAdminCredentialsProviderConfig,
  STUDENT_SESSION_MAX_AGE_SECONDS,
  STUDENT_SESSION_UPDATE_AGE_SECONDS,
} from "@/lib/student-auth-config";
import {
  checkStudentAuthEnv,
  evaluateGoogleSignInEligibility,
  warnIfStudentAuthRuntimeMisconfigured,
  type StudentAuthEnvDiagnostic,
} from "@/lib/student-auth-helpers";

export {
  checkStudentAuthEnv,
  createStudentAuthConfig,
  evaluateGoogleSignInEligibility,
  getSuperAdminCredentialsProviderConfig,
  STUDENT_SESSION_MAX_AGE_SECONDS,
  STUDENT_SESSION_UPDATE_AGE_SECONDS,
  warnIfStudentAuthRuntimeMisconfigured,
  type StudentAuthEnvDiagnostic,
};

declare module "next-auth" {
  interface Session {
    user: StudentSessionUser;
  }
}

export const { handlers, auth, signIn, signOut } = NextAuth(() =>
  createStudentAuthConfig()
);

export async function requireStudentSession(): Promise<
  | { ok: true; user: StudentSessionUser }
  | { ok: false; status: 401; error: string }
> {
  warnIfStudentAuthRuntimeMisconfigured();
  const session = await auth();
  const user = session?.user;
  if (!user || !user.id || !user.email) {
    return {
      ok: false,
      status: 401,
      error: "برای انجام این عملیات ابتدا باید با حساب گوگل وارد شوید.",
    };
  }
  return { ok: true, user };
}
