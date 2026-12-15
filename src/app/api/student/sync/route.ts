import { auth } from "@/lib/student-auth";
import {
  handleStudentSyncGet,
  handleStudentSyncPost,
} from "@/lib/student-api-handlers";

export const dynamic = "force-dynamic";

async function getSessionUser() {
  const session = await auth();
  return session?.user ?? null;
}

export async function GET() {
  return handleStudentSyncGet({ getSessionUser });
}

export async function POST(request: Request) {
  return handleStudentSyncPost(request, { getSessionUser });
}
