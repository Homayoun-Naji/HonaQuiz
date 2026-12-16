import { NextResponse } from "next/server";
import { handleAdminRouteError, jsonNoStore } from "@/lib/admin-api-handlers";
import { buildAdminErrorPayload } from "@/lib/app-errors";
import { requireAdminSession } from "@/lib/auth";
import { exportQuestionBankArchive } from "@/lib/question-bank";

export const dynamic = "force-dynamic";

export async function GET() {
  const operation = "admin.question_bank.export";
  let auth;
  try {
    auth = await requireAdminSession();
  } catch (err) {
    return handleAdminRouteError(err, {
      operation: `${operation}.auth`,
      subsystem: "auth",
      fallbackMessage: "خطا در بررسی دسترسی مدیر.",
    });
  }
  if (!auth.ok) {
    return jsonNoStore(
      buildAdminErrorPayload({
        error: auth.error,
        status: auth.status,
        operation,
        code: auth.status === 401 ? "AUTH_REQUIRED" : "FORBIDDEN",
      }),
      auth.status
    );
  }

  try {
    const exported = await exportQuestionBankArchive();
    return new NextResponse(new Uint8Array(exported.buffer), {
      status: 200,
      headers: {
        "Content-Type": "application/gzip",
        "Content-Disposition": `attachment; filename="${exported.filename}"`,
        "Content-Length": String(exported.compressedBytes),
        "X-HonaQuiz-Archive-SHA256": exported.sha256,
        "X-HonaQuiz-Package-Count": String(exported.archive.summary.packageCount),
        "X-HonaQuiz-Question-Count": String(exported.archive.summary.questionCount),
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return handleAdminRouteError(err, {
      operation,
      subsystem: "question-bank",
      fallbackMessage: "خطا در تهیه خروجی فشرده بانک سوالات.",
    });
  }
}
