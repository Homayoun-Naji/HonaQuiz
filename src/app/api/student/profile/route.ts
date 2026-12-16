import { auth } from "@/lib/student-auth";
import {
  handleStudentProfileGet,
  handleStudentProfilePut,
} from "@/lib/student-api-handlers";

export const dynamic = "force-dynamic";

async function getSessionUser() {
  const session = await auth();
  return session?.user ?? null;
}

export async function GET() {
  return handleStudentProfileGet({ getSessionUser });
}

export async function PUT(request: Request) {
  return handleStudentProfilePut(request, { getSessionUser });
}
