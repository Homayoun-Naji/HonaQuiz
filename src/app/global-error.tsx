"use client";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="fa" dir="rtl">
      <body className="min-h-screen flex items-center justify-center bg-[#F8FAFC] text-[#0F172A] p-4 antialiased">
        <div className="max-w-md w-full rounded-2xl bg-white border border-red-200 shadow-sm p-6 sm:p-8 text-center space-y-4">
          <h1 className="text-lg sm:text-xl font-extrabold text-[#0F172A]">
            خطای غیرمنتظره در اجرای برنامه
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
            متأسفانه در بارگذاری صفحه مشکلی پیش آمد. لطفاً دوباره تلاش کنید یا صفحه را بارگذاری مجدد نمایید.
          </p>
          {error?.digest && (
            <p className="text-[11px] text-slate-500">
              کد پیگیری:{" "}
              <code dir="ltr" className="bg-slate-100 px-2 py-0.5 rounded font-mono">
                {error.digest}
              </code>
            </p>
          )}
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => reset()}
              className="rounded-xl bg-[#2563EB] hover:bg-[#1E40AF] text-white font-semibold px-5 py-2.5 text-sm transition-colors"
            >
              تلاش مجدد
            </button>
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a
              href="/"
              className="rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-medium px-4 py-2.5 text-sm transition-colors"
            >
              بازگشت به صفحه اصلی
            </a>
          </div>
        </div>
      </body>
    </html>
  );
}
