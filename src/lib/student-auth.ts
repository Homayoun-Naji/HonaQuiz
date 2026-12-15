import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import type { StudentSessionUser } from "@/types/student";
import { createLibsqlStudentAdapter } from "@/lib/student-auth-adapter";
import { normalizeEmail } from "@/lib/student-profile";
import {
  getStudentAccountAndProfile,
  recordGoogleSignInMetadata,
} from "@/lib/student-profile-repository";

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
      };
    },
  });
}

export const { handlers, auth, signIn, signOut } = NextAuth({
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
    async signIn({ account, profile }) {
      if (!account || account.provider !== "google") {
        return false;
      }
      if (!account.providerAccountId || account.providerAccountId.trim().length === 0) {
        return false;
      }
      if (!profile || profile.email_verified !== true) {
        return false;
      }
      const email = typeof profile.email === "string" ? normalizeEmail(profile.email) : "";
      if (!email || !email.includes("@")) {
        return false;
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
});

export async function requireStudentSession(): Promise<
  | { ok: true; user: StudentSessionUser }
  | { ok: false; status: 401; error: string }
> {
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
