import type { Metadata } from "next";
import "./globals.css";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { VisitorGate } from "@/components/VisitorGate";
import { StudentAuthProvider } from "@/components/StudentAuthProvider";

export const metadata: Metadata = {
  title: "HonaQuiz | هُنا کوئیز — بانک تست تخصصی کنکور علوم انسانی",
  description:
    "پلتفرم تمرین تست‌های تخصصی کنکور سراسری علوم انسانی با طراحی استاندارد، پاسخنامه تشریحی و بدون نیاز به ثبت‌نام.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="fa" dir="rtl">
      <body className="min-h-screen flex flex-col font-sans bg-[#F8FAFC] text-[#0F172A] antialiased">
        <StudentAuthProvider>
          <VisitorGate />
          <Header />
          <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
            {children}
          </main>
          <Footer />
        </StudentAuthProvider>
      </body>
    </html>
  );
}
