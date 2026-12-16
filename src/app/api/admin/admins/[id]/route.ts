import { requireSuperAdminSession } from "@/lib/auth";
import {
  handleAdminAdminDelete,
  handleAdminAdminPatch,
} from "@/lib/admin-api-handlers";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return handleAdminAdminPatch(request, id, {
    requireAdmin: requireSuperAdminSession,
    requireSuperAdmin: requireSuperAdminSession,
  });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return handleAdminAdminDelete(
    id,
    {
      requireAdmin: requireSuperAdminSession,
      requireSuperAdmin: requireSuperAdminSession,
    },
    request
  );
}
