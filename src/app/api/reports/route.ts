import { getQuestionById } from "@/lib/question-bank";
import { auth } from "@/lib/student-auth";
import { handleCreateReportPost } from "@/lib/student-api-handlers";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handleCreateReportPost(request, {
    getQuestionById,
    getSessionUser: async () => {
      const session = await auth();
      return session?.user ?? null;
    },
  });
}
