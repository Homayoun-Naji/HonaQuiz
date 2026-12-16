"use client";

import { User, UserCheck, UserRound } from "lucide-react";
import type { StudentGender } from "@/types/student";

interface StudentGenderIconProps {
  gender?: StudentGender | null;
  className?: string;
}

/**
 * Selects a distinct profile icon style based on explicit student gender.
 */
export function StudentGenderIcon({
  gender,
  className = "w-5 h-5",
}: StudentGenderIconProps) {
  if (gender === "female") {
    return <UserRound className={className} aria-hidden="true" />;
  }
  if (gender === "male") {
    return <UserCheck className={className} aria-hidden="true" />;
  }
  return <User className={className} aria-hidden="true" />;
}

export function getGenderAvatarBadgeClass(gender?: StudentGender | null): string {
  if (gender === "female") {
    return "bg-rose-50 text-rose-700 border-rose-200";
  }
  if (gender === "male") {
    return "bg-[#EFF6FF] text-[#1E40AF] border-blue-200";
  }
  return "bg-slate-100 text-slate-700 border-slate-200";
}
