import { toPersianNumber } from "@/data/curriculum";

function getCurrentPersianYear(): string {
  try {
    return new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
      year: "numeric",
    }).format(new Date());
  } catch {
    return toPersianNumber(new Date().getFullYear() - 621);
  }
}

export function Footer() {
  const currentYear = getCurrentPersianYear();

  return (
    <footer className="mt-4 sm:mt-6 border-t border-slate-200 bg-white">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-right">
        <p className="text-sm font-medium text-[#0F172A]">
          هُنا کوئیز، توسعه یافته با 🩵 برای دانش آموزان پر تلاش رشته انسانی
        </p>
        <p className="text-xs text-slate-500">
          © {currentYear} HonaQuiz | هُنا کوئیز — تمامی حقوق محفوظ است
        </p>
      </div>
    </footer>
  );
}
