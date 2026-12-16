import { cookies } from "next/headers";
import {
  getSuperAdminSecurityStatus,
  resolveAdminAccessFromUser,
  type AdminAuthCheckResult,
  type AdminAuthMethod,
  type AdminPageAuthState,
  type AdminSessionContext,
  type SuperAdminSecurityStatus,
} from "./admin-auth-repository.ts";
import { classifyUnexpectedError, createRequestId } from "./app-errors.ts";
import { logError, logWarn } from "./logger.ts";
import { getSessionAuthMethod } from "./student-auth-adapter.ts";
import { auth } from "./student-auth";

export {
  resolveAdminAccessFromUser,
  type AdminAuthCheckResult,
  type AdminAuthMethod,
  type AdminPageAuthState,
  type AdminSessionContext,
  type SuperAdminSecurityStatus,
};

export async function getCurrentAdminAuthMethod(): Promise<AdminAuthMethod> {
  try {
    const cookieStore = await cookies();
    const token =
      cookieStore.get("__Secure-authjs.session-token")?.value ??
      cookieStore.get("authjs.session-token")?.value ??
      null;
    const method = await getSessionAuthMethod(token);
    return method === "credentials" ? "credentials" : "google";
  } catch (err) {
    const classified = classifyUnexpectedError(err);
    logWarn("auth", "get_current_admin_auth_method", {
      errorCode: classified.code,
      category: classified.category,
      retryable: classified.retryable,
      error: err,
    });
    return "google";
  }
}

export async function getAdminSession(): Promise<AdminSessionContext | null> {
  const session = await auth();
  const result = await resolveAdminAccessFromUser(session?.user);
  return result.ok ? result.session : null;
}

export async function getAdminPageAuthState(): Promise<AdminPageAuthState> {
  const requestId = createRequestId();
  try {
    const session = await auth();
    const user = session?.user;
    if (!user || !user.id || !user.email) {
      return { status: "unauthenticated" };
    }

    const result = await resolveAdminAccessFromUser(user);
    if (!result.ok) {
      return { status: "forbidden", email: user.email };
    }

    if (result.session.role === "SUPER_ADMIN") {
      const authMethod = await getCurrentAdminAuthMethod();
      const security = await getSuperAdminSecurityStatus({
        adminId: result.session.adminId,
        userId: result.session.userId,
        authMethod,
      });
      return {
        status: "authorized",
        admin: result.session,
        superAdminSecurity: security ?? {
          passwordConfigured: false,
          googleLoginCompleted: false,
          authMethod,
        },
      };
    }

    return { status: "authorized", admin: result.session };
  } catch (err) {
    const classified = classifyUnexpectedError(err, {
      fallbackMessage:
        "در بررسی وضعیت دسترسی مدیریت خطایی رخ داد. لطفاً چند لحظه دیگر دوباره تلاش کنید.",
    });
    logError("auth", "get_admin_page_auth_state", {
      requestId,
      errorCode: classified.code,
      category: classified.category,
      retryable: classified.retryable,
      error: err,
    });
    return {
      status: "error",
      error: classified.userMessage,
      requestId,
      retryable: classified.retryable,
    };
  }
}

export async function requireAdminSession(): Promise<AdminAuthCheckResult> {
  const session = await auth();
  return resolveAdminAccessFromUser(session?.user);
}

export async function requireSuperAdminSession(): Promise<AdminAuthCheckResult> {
  const authResult = await requireAdminSession();
  if (!authResult.ok) {
    return authResult;
  }
  if (authResult.session.role !== "SUPER_ADMIN") {
    return {
      ok: false,
      status: 403,
      error: "این عملیات فقط برای مدیر کل سیستم (SUPER_ADMIN) مجاز است.",
    };
  }
  return authResult;
}
