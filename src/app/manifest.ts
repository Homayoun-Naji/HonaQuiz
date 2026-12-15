import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "HonaQuiz | هُنا کوئیز — بانک تست کنکور انسانی",
    short_name: "هُنا کوئیز",
    description:
      "پلتفرم تمرین هوشمند تست‌های تخصصی کنکور سراسری علوم انسانی با قابلیت مطالعه آفلاین بسته‌های آموزشی.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    dir: "rtl",
    lang: "fa",
    background_color: "#F8FAFC",
    theme_color: "#2563EB",
    categories: ["education"],
    icons: [
      {
        src: "/icon.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/logo.png",
        sizes: "256x256",
        type: "image/png",
        purpose: "any",
      },
    ],
  };
}
