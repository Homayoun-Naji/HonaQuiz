import {
  getCurrentAdminAuthMethod,
  requireSuperAdminSession,
} from "@/lib/auth";
import {
  handleAdminPasswordGet,
  handleAdminPasswordPatch,
  handleAdminPasswordPost,
} from "@/lib/admin-api-handlers";

export const dynamic = "force-dynamic";

export async function GET() {
  return handleAdminPasswordGet({
    requireAdmin: requireSuperAdminSession,
    requireSuperAdmin: requireSuperAdminSession,
    getAuthMethod: getCurrentAdminAuthMethod,
  });
}

export async function POST(request: Request) {
  return handleAdminPasswordPost(request, {
    requireAdmin: requireSuperAdminSession,
    requireSuperAdmin: requireSuperAdminSession,
    getAuthMethod: getCurrentAdminAuthMethod,
  });
}

export async function PATCH(request: Request) {
  return handleAdminPasswordPatch(request, {
    requireAdmin: requireSuperAdminSession,
    requireSuperAdmin: requireSuperAdminSession,
    getAuthMethod: getCurrentAdminAuthMethod,
  });
}
