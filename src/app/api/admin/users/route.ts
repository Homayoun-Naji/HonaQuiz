import { requireAdminSession } from "@/lib/auth";
import { handleAdminUsersGet } from "@/lib/admin-api-handlers";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handleAdminUsersGet(request, {
    requireAdmin: requireAdminSession,
  });
}
