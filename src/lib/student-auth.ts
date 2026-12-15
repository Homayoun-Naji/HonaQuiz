import NextAuth, { type NextAuthConfig } from "next-auth";
import Google from "next-auth/providers/google";
import type { StudentSessionUser } from "@/types/student";
import { createLibsqlStudentAdapter } from "@/lib/student-auth-adapter";
import { normalizeEmail } from "@/lib/student-profile";
import {
  getStudentAccountAndProfile,
  recordGoogleSignInMetadata,
} from "@/lib/student-profile-repository";
import {
  checkStudentAuthEnv,
  evaluateGoogleSignInEligibility,
  warnIfStudentAuthRuntimeMisconfigured,
  type StudentAuthEnvDiagnostic,
} from "@/lib/student-auth-helpers";

export {
  checkStudentAuthEnv,
  evaluateGoogleSignInEligibility,
  warnIfStudentAuthRuntimeMisconfigured,
  type StudentAuthEnvDiagnostic,
};

declare module "next-auth" {
  interface Session {
    user: StudentSessionUser;
  }
}

export const STUDENT_SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days
export const STUDENT_SESSION_UPDATE_AGE_SECONDS = 60 * 60 * 24; // 24 hours

function getGoogleProviderConfig() {
  return Google({
    clientId: process.env.AUTH_GOOGLE_ID,
    clientSecret: process.env.AUTH_GOOGLE_SECRET,
    // Strict protection: never auto-link unrelated accounts by email alone.
    allowDangerousEmailAccountLinking: false,
    authorization: {
      params: {
        prompt: "select_account",
      },
    },
    profile(profile) {
      const emailNorm = normalizeEmail(profile.email || "");
      return {
        id: profile.sub,
        name: typeof profile.name === "string" ? profile.name.trim() : null,
        email: emailNorm,
        image: typeof profile.picture === "string" ? profile.picture : null,
        givenName:
          typeof profile.given_name === "string" ? profile.given_name.trim() : null,
        familyName:
          typeof profile.family_name === "string" ? profile.family_name.trim() : null,
        // Trusted server-to-server OIDC verification signal from Google.
        verifiedByGoogle: profile.email_verified === true,
      };
    },
  });
}

export function createStudentAuthConfig(): NextAuthConfig {
  return {
    adapter: createLibsqlStudentAdapter(),
    providers: [getGoogleProviderConfig()],
    session: {
      strategy: "database",
      maxAge: STUDENT_SESSION_MAX_AGE_SECONDS,
      updateAge: STUDENT_SESSION_UPDATE_AGE_SECONDS,
    },
    pages: {
      signIn: "/profile",
      error: "/profile",
    },
    callbacks: {
      async signIn({ user, account, profile }) {
        warnIfStudentAuthRuntimeMisconfigured();
        if (!profile || profile.email_verified !== true) {
          return false;
        }
        const check = evaluateGoogleSignInEligibility({ account, profile });
        if (!check.allowed) {
          return false;
        }

        // For returning users (who already have a persistent student_accounts ID),
        // persist verified metadata synchronously during signIn rather than relying
        // solely on post-session events.signIn.
        if (user?.id && /^[0-9a-f-]{36}$/i.test(user.id)) {
          try {
            await recordGoogleSignInMetadata({
              userId: user.id,
              email: check.email,
              emailVerified: profile?.email_verified === true,
              googleName:
                typeof profile?.name === "string" ? profile.name : user.name ?? null,
              googleGivenName:
                typeof profile?.given_name === "string" ? profile.given_name : null,
              googleFamilyName:
                typeof profile?.family_name === "string" ? profile.family_name : null,
              avatarUrl:
                typeof profile?.picture === "string"
                  ? profile.picture
                  : user.image ?? null,
            });
          } catch {
            // Returning user may not exist in student_accounts yet if ID matches UUID format;
            // events.signIn still runs after createUser/linkAccount.
          }
        }

        return true;
      },

      async session({ session, user }) {
        const userId = user?.id;
        if (!userId) {
          return session;
        }

        const loaded = await getStudentAccountAndProfile(userId);
        if (!loaded) {
          return session;
        }

        const { account, profile } = loaded;
        const cleanUser: StudentSessionUser = {
          id: account.id,
          email: account.email,
          emailVerified: account.emailVerified ? new Date(account.emailVerified) : null,
          name: profile
            ? `${profile.firstName} ${profile.lastName}`.trim()
            : account.googleName,
          image: account.avatarUrl,
          googleGivenName: account.googleGivenName,
          googleFamilyName: account.googleFamilyName,
          profileCompleted: Boolean(profile),
          profile: profile
            ? {
                firstName: profile.firstName,
                lastName: profile.lastName,
                gender: profile.gender,
                grade: profile.grade,
                birthYear: profile.birthYear,
              }
            : null,
        };

        session.user = cleanUser;
        return session;
      },
    },
    events: {
      async signIn({ user, account, profile }) {
        if (!user?.id || account?.provider !== "google") return;
        const email =
          typeof profile?.email === "string"
            ? profile.email
            : typeof user.email === "string"
              ? user.email
              : "";
        if (!email) return;

        await recordGoogleSignInMetadata({
          userId: user.id,
          email,
          emailVerified: profile?.email_verified === true,
          googleName:
            typeof profile?.name === "string" ? profile.name : user.name ?? null,
          googleGivenName:
            typeof profile?.given_name === "string" ? profile.given_name : null,
          googleFamilyName:
            typeof profile?.family_name === "string" ? profile.family_name : null,
          avatarUrl:
            typeof profile?.picture === "string" ? profile.picture : user.image ?? null,
        });
      },
    },
  };
}

export const { handlers, auth, signIn, signOut } = NextAuth(createStudentAuthConfig());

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
