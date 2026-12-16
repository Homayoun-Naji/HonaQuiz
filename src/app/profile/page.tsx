import type { Metadata } from "next";
import { Suspense } from "react";
import { StudentProfilePageClient } from "@/components/StudentProfilePageClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "پروفایل کاربری | هُنا کوئیز",
  robots: {
    index: false,
    follow: false,
  },
};

export default function StudentProfilePage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-2xl mx-auto card-surface p-8 text-center text-sm text-slate-500">
          در حال بارگذاری پروفایل...
        </div>
      }
    >
      <StudentProfilePageClient />
    </Suspense>
  );
}
