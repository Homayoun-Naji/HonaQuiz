"use client";

import { useEffect, useState } from "react";
import { useStudentAccount } from "@/components/StudentAuthProvider";
import { StudentGenderIcon } from "@/components/StudentGenderIcon";
import { NAME_UPDATED_EVENT, getStoredFirstName } from "@/lib/storage";
import { getStudentGenderCopy } from "@/lib/student-profile";

export function GreetingBanner() {
  const { user } = useStudentAccount();
  const [storedFirstName, setStoredFirstName] = useState<string | null>(null);

  useEffect(() => {
    setStoredFirstName(getStoredFirstName());
    function handleUpdate(e: Event) {
      const custom = e as CustomEvent<string>;
      setStoredFirstName(custom.detail || getStoredFirstName());
    }
    window.addEventListener(NAME_UPDATED_EVENT, handleUpdate);
    return () => window.removeEventListener(NAME_UPDATED_EVENT, handleUpdate);
  }, []);

  const firstName = user?.profile?.firstName || storedFirstName;
  const genderCopy = getStudentGenderCopy(user?.profile?.gender);

  return (
    <div className="space-y-3">
      <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/15 text-white text-xs sm:text-sm font-medium backdrop-blur-sm border border-white/20">
        {user?.profile?.gender ? (
          <StudentGenderIcon gender={user.profile.gender} className="w-4 h-4 shrink-0" />
        ) : (
          <span>✨</span>
        )}
        <span>
          {firstName
            ? `سلام ${firstName} ${user?.profile ? `${genderCopy.welcomeSuffix}!` : "!"} آماده‌ای امروز چند تست چالشی بزنیم؟`
            : "سلام! آماده‌ای امروز چند تست چالشی بزنیم؟"}
        </span>
      </div>
    </div>
  );
}
