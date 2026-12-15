import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/auth";
import { exportQuestionBankArchive } from "@/lib/question-bank";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireAdminSession();
  if (!auth.ok) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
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
  } catch {
    return NextResponse.json(
      { ok: false, error: "خطا در تهیه خروجی فشرده بانک سوالات." },
      { status: 500 }
    );
  }
}
