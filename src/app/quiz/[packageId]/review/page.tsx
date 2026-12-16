import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { resolveQuizPackageMetadata } from "@/data/curriculum";
import { getPackageQuestionsWithOverrides } from "@/lib/question-bank";
import { QuizReviewClient } from "@/components/QuizReviewClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "مرور پاسخنامه آزمون | هُنا کوئیز",
  robots: {
    index: false,
    follow: false,
  },
};

export default async function QuizReviewPage({
  params,
}: {
  params: Promise<{ packageId: string }>;
}) {
  const { packageId } = await params;
  const questions = await getPackageQuestionsWithOverrides(packageId);

  if (!questions || questions.length === 0) {
    notFound();
  }

  const { packageTitle, categoryTitle, backHref } =
    resolveQuizPackageMetadata(packageId);

  return (
    <QuizReviewClient
      packageId={packageId}
      packageTitle={packageTitle}
      categoryTitle={categoryTitle}
      backHref={backHref}
      questions={questions}
    />
  );
}
