import { requireSuperAdminSession } from "@/lib/auth";
import {
  handleAdminAdminsGet,
  handleAdminAdminsPost,
} from "@/lib/admin-api-handlers";

export const dynamic = "force-dynamic";

export async function GET() {
  return handleAdminAdminsGet({
    requireAdmin: requireSuperAdminSession,
    requireSuperAdmin: requireSuperAdminSession,
  });
}

export async function POST(request: Request) {
  return handleAdminAdminsPost(request, {
    requireAdmin: requireSuperAdminSession,
    requireSuperAdmin: requireSuperAdminSession,
  });
}
