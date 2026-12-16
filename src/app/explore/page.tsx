import type { Metadata } from "next";
import { ExploreSearchClient } from "@/components/ExploreSearchClient";
import {
  createDefaultSearchFilters,
  validateSearchQueryParams,
} from "@/lib/question-search";
import { searchPublicQuestionBank } from "@/lib/question-search-service";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "جستجو در بانک سوالات | HonaQuiz — هُنا کوئیز",
  description:
    "جستجوی پیشرفته و فیلتر ترکیبی میان تمامی تست‌های تخصصی کنکور علوم انسانی و سوالات تألیفی با پشتیبانی از نیم‌فاصله، اعراب و ارقام فارسی و عربی.",
};

export default async function ExplorePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const resolvedParams = await searchParams;
  const validation = validateSearchQueryParams(resolvedParams);

  const initialFilters = validation.ok
    ? validation.filters
    : createDefaultSearchFilters();
  const initialParamError = validation.ok ? null : validation.error;

  const initialData = await searchPublicQuestionBank(initialFilters);

  return (
    <ExploreSearchClient
      initialFilters={initialFilters}
      initialData={initialData}
      initialParamError={initialParamError}
    />
  );
}
