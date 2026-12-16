"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { BookOpen, Cloud, DownloadCloud, GraduationCap, Heart, Home, LogIn, Menu, Search, X } from "lucide-react";
import { usePwa } from "@/components/PwaProvider";
import { useStudentAccount } from "@/components/StudentAuthProvider";
import {
  StudentGenderIcon,
  getGenderAvatarBadgeClass,
} from "@/components/StudentGenderIcon";

const NAV_ITEMS = [
  { href: "/", label: "صفحه اصلی", icon: Home },
  { href: "/subjects", label: "دروس تخصصی", icon: BookOpen },
  { href: "/konkur", label: "سراسری ۱۰ سال اخیر", icon: GraduationCap },
  { href: "/explore", label: "جستجوی سوالات", icon: Search },
  { href: "/offline", label: "مطالعه آفلاین", icon: DownloadCloud },
];

export function Header() {
  const pathname = usePathname();
  const [mobileMenuState, setMobileMenuState] = useState<{
    open: boolean;
    pathname: string | null;
  }>({ open: false, pathname });
  const mobileMenuOpen =
    mobileMenuState.open && mobileMenuState.pathname === pathname;
  const setMobileMenuOpen = (next: boolean | ((prev: boolean) => boolean)) => {
    setMobileMenuState((prev) => {
      const currentOpen = prev.open && prev.pathname === pathname;
      const resolved = typeof next === "function" ? next(currentOpen) : next;
      return { open: resolved, pathname };
    });
  };
  const { user, status, syncState, signInWithGoogle } = useStudentAccount();
  const { downloadedPackages, outboxItems } = usePwa();
  const offlineCount = Object.keys(downloadedPackages).length;
  const pendingOutboxCount = outboxItems.length;
  const isAdminRoute = pathname?.startsWith("/admin") ?? false;
  const displayName = user?.profile?.firstName || user?.name || "حساب من";
  const avatarClass = getGenderAvatarBadgeClass(user?.profile?.gender);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setMobileMenuState({ open: false, pathname });
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [mobileMenuOpen, pathname]);

  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200/80">
      <div className={`max-w-6xl mx-auto px-4 sm:px-6 h-16 grid ${isAdminRoute ? "grid-cols-[40px_1fr_40px]" : "grid-cols-[40px_1fr_auto]"} md:flex items-center md:justify-between gap-2 md:gap-3`}>
        {/* Mobile Menu Toggle (far right in RTL) */}
        <button
          type="button"
          onClick={() => setMobileMenuOpen((v) => !v)}
          aria-expanded={mobileMenuOpen}
          aria-controls="mobile-main-nav"
          aria-label={mobileMenuOpen ? "بستن منو" : "باز کردن منو"}
          className="md:hidden w-10 h-10 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 flex items-center justify-center shrink-0 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
        >
          {mobileMenuOpen ? (
            <X className="w-5 h-5" aria-hidden="true" />
          ) : (
            <Menu className="w-5 h-5" aria-hidden="true" />
          )}
        </button>

        <Link
          href="/"
          className="justify-self-center md:justify-self-auto flex items-center gap-2 sm:gap-2.5 min-w-0 max-w-full group focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded-lg px-1"
        >
          <Image
            src="/logo.png"
            alt="لوگوی هُنا کوئیز"
            width={36}
            height={36}
            priority
            className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl object-contain shrink-0 shadow-sm"
          />
          <span className="font-bold text-sm sm:text-lg text-[#0F172A] truncate">
            HonaQuiz <span className="text-slate-400 font-normal">|</span> هُنا کوئیز
          </span>
        </Link>

        {/* Symmetric mobile account shortcut + support heart (far left in RTL) */}
        {!isAdminRoute ? (
          <div className="md:hidden flex items-center gap-1.5 shrink-0">
            <a
              href="https://daramet.com/Homayoun"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="حمایت از هُنا کوئیز"
              title="حمایت از هُنا کوئیز"
              className="w-10 h-10 rounded-xl border border-slate-200 bg-white hover:bg-rose-50 hover:border-rose-200 text-rose-500 hover:text-rose-600 flex items-center justify-center shrink-0 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
            >
              <Heart className="w-4 h-4" aria-hidden="true" />
            </a>
            {user ? (
              <Link
                href="/profile"
                aria-label="پروفایل دانش‌آموز"
                className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${avatarClass}`}
              >
                <StudentGenderIcon gender={user.profile?.gender} className="w-4 h-4" />
              </Link>
            ) : (
              <Link
                href="/profile"
                aria-label="ورود با حساب گوگل"
                className="w-10 h-10 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-[#2563EB] flex items-center justify-center shrink-0 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              >
                <LogIn className="w-4 h-4" aria-hidden="true" />
              </Link>
            )}
          </div>
        ) : (
          <div className="w-10 md:hidden" aria-hidden="true" />
        )}

        {/* Desktop & Tablet Navigation */}
        <nav
          aria-label="منوی اصلی"
          className="hidden md:flex items-center gap-1.5 lg:gap-2 shrink-0"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === "/"
                ? pathname === "/"
                : pathname.startsWith(item.href);

            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-medium whitespace-nowrap transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                  active
                    ? "bg-[#EFF6FF] text-[#1E40AF]"
                    : "text-slate-600 hover:bg-slate-100 hover:text-[#0F172A]"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
                {item.href === "/offline" && (offlineCount > 0 || pendingOutboxCount > 0) && (
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-[#16A34A]">
                    {offlineCount}
                  </span>
                )}
              </Link>
            );
          })}

          {!isAdminRoute && status !== "loading" && (
            user ? (
              <Link
                href="/profile"
                className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs lg:text-sm font-semibold whitespace-nowrap transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                  pathname?.startsWith("/profile")
                    ? "border-[#2563EB] bg-[#EFF6FF] text-[#1E40AF]"
                    : avatarClass
                }`}
              >
                <StudentGenderIcon gender={user.profile?.gender} className="w-4 h-4 shrink-0" />
                <span className="max-w-[110px] truncate">{displayName}</span>
                {syncState === "syncing" && (
                  <Cloud className="w-3.5 h-3.5 animate-pulse" aria-hidden="true" />
                )}
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1E40AF] text-white text-xs lg:text-sm font-semibold whitespace-nowrap transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              >
                <LogIn className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>ورود با گوگل</span>
              </button>
            )
          )}

          {!isAdminRoute && (
            <a
              href="https://daramet.com/Homayoun"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="حمایت از هُنا کوئیز"
              title="حمایت از هُنا کوئیز"
              className="w-9 h-9 rounded-xl border border-slate-200 bg-white hover:bg-rose-50 hover:border-rose-200 text-rose-500 hover:text-rose-600 flex items-center justify-center shrink-0 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
            >
              <Heart className="w-4 h-4" aria-hidden="true" />
            </a>
          )}
        </nav>
      </div>

      {/* Mobile Navigation Drawer */}
      <div
        id="mobile-main-nav"
        aria-hidden={!mobileMenuOpen}
        className={`md:hidden grid transition-[grid-template-rows,opacity,visibility] duration-200 ease-out motion-reduce:transition-none ${
          mobileMenuOpen
            ? "grid-rows-[1fr] opacity-100 visible"
            : "grid-rows-[0fr] opacity-0 invisible pointer-events-none"
        }`}
      >
        <div className="overflow-hidden">
          <nav
            aria-label="منوی موبایل"
            className={`border-t border-slate-100 bg-white px-4 py-3 space-y-1.5 shadow-sm transition-transform duration-200 ease-out motion-reduce:transition-none ${
              mobileMenuOpen ? "translate-y-0" : "-translate-y-2"
            }`}
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active =
                item.href === "/"
                  ? pathname === "/"
                  : pathname.startsWith(item.href);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  tabIndex={mobileMenuOpen ? 0 : -1}
                  onClick={() => setMobileMenuOpen(false)}
                  className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors duration-150 motion-reduce:transition-none ${
                    active
                      ? "bg-[#EFF6FF] text-[#1E40AF] font-semibold"
                      : "text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </Link>
              );
            })}

            {!isAdminRoute && status !== "loading" && (
              <div className="pt-2 border-t border-slate-100">
                {user ? (
                  <Link
                    href="/profile"
                    tabIndex={mobileMenuOpen ? 0 : -1}
                    onClick={() => setMobileMenuOpen(false)}
                    className="flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl text-sm font-semibold bg-[#EFF6FF] text-[#1E40AF]"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <StudentGenderIcon
                        gender={user.profile?.gender}
                        className="w-4 h-4 shrink-0"
                      />
                      <span className="truncate">{displayName}</span>
                    </span>
                    <span className="text-[11px] font-medium">پروفایل و همگام‌سازی</span>
                  </Link>
                ) : (
                  <button
                    type="button"
                    tabIndex={mobileMenuOpen ? 0 : -1}
                    onClick={() => {
                      setMobileMenuOpen(false);
                      void signInWithGoogle();
                    }}
                    className="w-full flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl text-sm font-semibold bg-[#2563EB] hover:bg-[#1E40AF] text-white"
                  >
                    <LogIn className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>ورود با حساب گوگل</span>
                  </button>
                )}
              </div>
            )}
          </nav>
        </div>
      </div>
    </header>
  );
}
