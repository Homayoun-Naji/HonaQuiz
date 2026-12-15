import { NextResponse } from "next/server";
import { resolveQuizPackageMetadata } from "@/data/curriculum";
import { hasPackageQuestions } from "@/data/registry";
import { getPackageQuestionsWithOverrides } from "@/lib/question-bank";
import {
  collectPackageImageUrls,
  computePackageContentVersion,
  estimatePackagePayloadBytes,
} from "@/lib/offline-package-helpers";
import type { OfflinePackageMeta, OfflinePackagePayload } from "@/lib/offline-types";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ packageId: string }> }
) {
  try {
    const { packageId } = await context.params;
    const cleanId = typeof packageId === "string" ? packageId.trim() : "";

    if (!cleanId || !hasPackageQuestions(cleanId)) {
      return NextResponse.json(
        { ok: false, error: "بسته آموزشی مورد نظر یافت نشد." },
        { status: 404, headers: { "Cache-Control": "no-store" } }
      );
    }

    const questions = await getPackageQuestionsWithOverrides(cleanId);
    if (!questions || questions.length === 0) {
      return NextResponse.json(
        { ok: false, error: "سؤال‌های این بسته هنوز آماده نیست." },
        { status: 404, headers: { "Cache-Control": "no-store" } }
      );
    }

    const { packageTitle, categoryTitle, backHref } =
      resolveQuizPackageMetadata(cleanId);
    const requiredImageUrls = collectPackageImageUrls(questions);
    const version = computePackageContentVersion(cleanId, questions);
    const estimatedBytes = estimatePackagePayloadBytes(questions, requiredImageUrls);
    const kind = cleanId.startsWith("konkur-") ? "konkur" : "practice";
    const updatedAt = new Date().toISOString();

    const url = new URL(request.url);
    const metaOnly = url.searchParams.get("metaOnly") === "1";

    if (metaOnly) {
      const meta: OfflinePackageMeta = {
        packageId: cleanId,
        version,
        updatedAt,
        packageTitle,
        categoryTitle,
        backHref,
        kind,
        questionCount: questions.length,
        estimatedBytes,
        requiredImageUrls,
      };
      return NextResponse.json(meta, {
        headers: { "Cache-Control": "no-store" },
      });
    }

    const payload: OfflinePackagePayload = {
      packageId: cleanId,
      version,
      updatedAt,
      packageTitle,
      categoryTitle,
      backHref,
      kind,
      questionCount: questions.length,
      estimatedBytes,
      requiredImageUrls,
      questions,
    };

    return NextResponse.json(payload, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "خطا در آماده‌سازی بسته آفلاین." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
