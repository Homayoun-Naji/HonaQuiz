import crypto from "node:crypto";
import type { Client } from "@libsql/client";
import type { AuthConfig } from "@auth/core";
import { CredentialsSignin } from "@auth/core/errors";
import Credentials from "@auth/core/providers/credentials";
import Google from "@auth/core/providers/google";
import { encode as defaultJwtEncode } from "@auth/core/jwt";
import type { StudentSessionUser } from "../types/student.ts";
import {
  authenticateSuperAdminWithPassword,
  markAdminGoogleLogin,
  resolveAdminPasswordSessionEligibility,
} from "./admin-auth-repository.ts";
import { extractClientIpFromHeaders } from "./auth-rate-limit.ts";
import { classifyUnexpectedError } from "./app-errors.ts";
import { ensureSchema } from "./db.ts";
import { logError, logWarn } from "./logger.ts";
import {
  ADMIN_PASSWORD_SESSION_MAX_AGE_SECONDS,
  createDatabaseSessionWithMethod,
  createLibsqlStudentAdapter,
} from "./student-auth-adapter.ts";
import { normalizeEmail } from "./student-profile.ts";
import {
  getStudentAccountAndProfile,
  recordGoogleSignInMetadata,
} from "./student-profile-repository.ts";
import {
  evaluateGoogleSignInEligibility,
  warnIfStudentAuthRuntimeMisconfigured,
} from "./student-auth-helpers.ts";

export const STUDENT_SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days
export const STUDENT_SESSION_UPDATE_AGE_SECONDS = 60 * 60 * 24; // 24 hours

class AdminRateLimitedSignin extends CredentialsSignin {
  code = "rate_limited";
}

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

export function getSuperAdminCredentialsProviderConfig(
  getDb: () => Promise<Client> = ensureSchema
) {
  return Credentials({
    id: "admin-credentials",
    name: "Admin Credentials",
    credentials: {
      email: { label: "Email", type: "email" },
      password: { label: "Password", type: "password" },
    },
    async authorize(credentials, request) {
      const clientIp = extractClientIpFromHeaders(request?.headers);
      const authResult = await authenticateSuperAdminWithPassword(
        {
          email: credentials?.email,
          password: credentials?.password,
          clientIp,
        },
        getDb
      );

      if (!authResult.ok) {
        if (authResult.code === "RATE_LIMITED") {
          throw new AdminRateLimitedSignin();
        }
        return null;
      }

      return {
        id: authResult.user.id,
        email: authResult.user.email,
        name: authResult.user.name,
        image: authResult.user.image,
      };
    },
  });
}

export function createStudentAuthConfig(
  getDb: () => Promise<Client> = ensureSchema
): AuthConfig {
  const authSecret =
    process.env.AUTH_SECRET?.trim() ||
    process.env.NEXTAUTH_SECRET?.trim() ||
    undefined;
  const trustHost =
    process.env.AUTH_TRUST_HOST?.trim().toLowerCase() !== "false";

  return {
    adapter: createLibsqlStudentAdapter(getDb),
    providers: [
      getGoogleProviderConfig(),
      getSuperAdminCredentialsProviderConfig(getDb),
    ],
    secret: authSecret,
    trustHost,
    basePath: "/api/auth",
    session: {
      strategy: "database",
      maxAge: STUDENT_SESSION_MAX_AGE_SECONDS,
      updateAge: STUDENT_SESSION_UPDATE_AGE_SECONDS,
    },
    jwt: {
      // Auth.js v5 always calls callbacks.jwt + jwt.encode for Credentials logins even when
      // session.strategy is "database". Returning a newly persisted student_sessions token
      // keeps both Google OAuth and SUPER_ADMIN password logins on the same DB session layer.
      async encode(params) {
        if (
          params.token?.credentials === true &&
          typeof params.token.sub === "string"
        ) {
          const sessionToken = crypto.randomUUID();
          const expires = new Date(
            Date.now() + ADMIN_PASSWORD_SESSION_MAX_AGE_SECONDS * 1000
          );
          await createDatabaseSessionWithMethod(
            {
              sessionToken,
              userId: params.token.sub,
              expires,
              authMethod: "credentials",
            },
            getDb
          );
          return sessionToken;
        }
        return defaultJwtEncode(params);
      },
    },
    pages: {
      signIn: "/profile",
      error: "/profile",
    },
    callbacks: {
      async signIn({ user, account, profile }) {
        warnIfStudentAuthRuntimeMisconfigured();

        if (account?.provider === "admin-credentials") {
          if (!user?.id) {
            return false;
          }
          return resolveAdminPasswordSessionEligibility(user.id, getDb);
        }

        if (!profile || profile.email_verified !== true) {
          return false;
        }
        const check = evaluateGoogleSignInEligibility({ account, profile });
        if (!check.allowed) {
          return false;
        }

        // For returning users (who already have a persistent student_accounts ID),
        // persist verified metadata synchronously during signIn rather than relying
        // solely on post-session events.signIn. New/unlinked accounts are marked in
        // events.signIn only after handleLoginOrRegister succeeds.
        if (user?.id && /^[0-9a-f-]{36}$/i.test(user.id)) {
          await markAdminGoogleLogin(check.email, getDb).catch((err) => {
            const classified = classifyUnexpectedError(err);
            logWarn("auth", "signin_mark_admin_google_login", {
              errorCode: classified.code,
              category: classified.category,
              retryable: classified.retryable,
              error: err,
            });
          });
          try {
            await recordGoogleSignInMetadata(
              {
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
              },
              getDb
            );
          } catch (err) {
            const classified = classifyUnexpectedError(err);
            logWarn("auth", "signin_record_google_metadata", {
              errorCode: classified.code,
              category: classified.category,
              retryable: classified.retryable,
              resourceId: user.id,
              error: err,
            });
          }
        }

        return true;
      },

      async redirect({ url, baseUrl }) {
        // Allow only single-leading-slash relative paths or exact same-origin URLs.
        if (url.startsWith("/") && !url.startsWith("//")) {
          return `${baseUrl}${url}`;
        }
        try {
          const parsed = new URL(url);
          if (parsed.origin === baseUrl) {
            return parsed.toString();
          }
        } catch {
          // Fall through to baseUrl
        }
        return baseUrl;
      },

      async jwt({ token, user, account }) {
        if (account?.provider === "admin-credentials" && user?.id) {
          token.credentials = true;
          token.sub = user.id;
        }
        return token;
      },

      async session({ session, user }) {
        const userId = user?.id;
        if (!userId) {
          return session;
        }

        let loaded: Awaited<ReturnType<typeof getStudentAccountAndProfile>>;
        try {
          loaded = await getStudentAccountAndProfile(userId, getDb);
        } catch (err) {
          const classified = classifyUnexpectedError(err, {
            resourceId: userId,
            fallbackMessage: "خطا در بازیابی اطلاعات نشست کاربری.",
          });
          logError("auth", "session_load_profile", {
            errorCode: classified.code,
            category: classified.category,
            retryable: classified.retryable,
            resourceId: userId,
            error: err,
          });
          throw classified;
        }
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

        return {
          ...session,
          user: cleanUser,
        };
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

        try {
          await recordGoogleSignInMetadata(
            {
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
            },
            getDb
          );
        } catch (err) {
          const classified = classifyUnexpectedError(err, { resourceId: user.id });
          logError("auth", "events_signin_metadata", {
            errorCode: classified.code,
            category: classified.category,
            retryable: classified.retryable,
            resourceId: user.id,
            error: err,
          });
        }
      },
    },
  };
}
