import type { Metadata } from "next";
import { OfflineQuizShellClient } from "@/components/OfflineQuizShellClient";

export const metadata: Metadata = {
  title: "آزمون آفلاین | هُنا کوئیز",
  robots: {
    index: false,
    follow: false,
  },
};

export default function OfflineQuizShellPage() {
  return <OfflineQuizShellClient />;
}
