import { auth } from "@/lib/student-auth";
import { handleStudentProgressResetPost } from "@/lib/student-api-handlers";

export const dynamic = "force-dynamic";

async function getSessionUser() {
  const session = await auth();
  return session?.user ?? null;
}

export async function POST(request: Request) {
  return handleStudentProgressResetPost(request, { getSessionUser });
}
