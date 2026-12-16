"use client";

import { useState } from "react";
import { AlertCircle, CheckCircle2, Mail, ShieldCheck } from "lucide-react";
import type { Grade } from "@/types/quiz";
import type { StudentGender, StudentProfile } from "@/types/student";
import { Dropdown, type DropdownOption } from "@/components/ui/Dropdown";
import {
  MAX_FIRST_NAME_LENGTH,
  MAX_LAST_NAME_LENGTH,
  getBirthYearBounds,
  splitGoogleDisplayName,
  validateStudentProfileInput,
} from "@/lib/student-profile";
import { toPersianNumber } from "@/data/curriculum";
import {
  describeClientFetchException,
  fetchWithTimeout,
  parseApiErrorResponse,
} from "@/lib/client-api";

interface StudentProfileFormProps {
  email: string;
  googleName?: string | null;
  googleGivenName?: string | null;
  googleFamilyName?: string | null;
  initialProfile?: Omit<
    StudentProfile,
    "userId" | "email" | "createdAt" | "updatedAt"
  > | null;
  submitLabel?: string;
  onSaved: (profile: StudentProfile) => Promise<void> | void;
  secondaryAction?: React.ReactNode;
}

const GRADE_OPTIONS: DropdownOption<string>[] = [
  { value: "", label: "انتخاب نشده (اختیاری)" },
  { value: "10", label: "پایه دهم" },
  { value: "11", label: "پایه یازدهم" },
  { value: "12", label: "پایه دوازدهم" },
];

export function StudentProfileForm({
  email,
  googleName,
  googleGivenName,
  googleFamilyName,
  initialProfile,
  submitLabel = "ذخیره و ادامه",
  onSaved,
  secondaryAction,
}: StudentProfileFormProps) {
  const { minYear: minBirthYear, maxYear: maxBirthYear } = getBirthYearBounds();

  const prefill = splitGoogleDisplayName(
    googleName,
    googleGivenName,
    googleFamilyName
  );

  const [firstName, setFirstName] = useState(
    initialProfile?.firstName ?? prefill.firstName
  );
  const [lastName, setLastName] = useState(
    initialProfile?.lastName ?? prefill.lastName
  );
  const [gender, setGender] = useState<StudentGender | "">(
    initialProfile?.gender ?? ""
  );
  const [grade, setGrade] = useState<string>(
    initialProfile?.grade ? String(initialProfile.grade) : ""
  );
  const [birthYear, setBirthYear] = useState<string>(
    initialProfile?.birthYear ? String(initialProfile.birthYear) : ""
  );
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const profileSig = initialProfile
    ? `${initialProfile.firstName}|${initialProfile.lastName}|${initialProfile.gender}|${initialProfile.grade ?? ""}|${initialProfile.birthYear ?? ""}`
    : "";
  const [trackedSig, setTrackedSig] = useState<string>(profileSig);

  if (profileSig !== trackedSig) {
    setTrackedSig(profileSig);
    if (initialProfile) {
      setFirstName(initialProfile.firstName);
      setLastName(initialProfile.lastName);
      setGender(initialProfile.gender);
      setGrade(initialProfile.grade ? String(initialProfile.grade) : "");
      setBirthYear(initialProfile.birthYear ? String(initialProfile.birthYear) : "");
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setFieldErrors({});

    const candidatePayload = {
      firstName,
      lastName,
      gender: gender || undefined,
      grade: grade ? (Number(grade) as Grade) : null,
      birthYear: birthYear.trim() ? birthYear.trim() : null,
    };

    const clientCheck = validateStudentProfileInput(candidatePayload);
    if (!clientCheck.ok) {
      setFieldErrors(clientCheck.fieldErrors as Record<string, string>);
      setFormError(clientCheck.error);
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetchWithTimeout("/api/student/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(clientCheck.data),
        timeoutMs: 15_000,
      });

      if (!res.ok) {
        const parsed = await parseApiErrorResponse(
          res,
          "ذخیره اطلاعات پروفایل با خطا مواجه شد."
        );
        if (parsed.fieldErrors) {
          setFieldErrors(parsed.fieldErrors);
        }
        setFormError(
          res.status === 401
            ? "نشست شما منقضی شده است. لطفاً دوباره با حساب گوگل وارد شوید."
            : parsed.message
        );
        return;
      }

      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        profile?: StudentProfile;
      } | null;

      if (!data?.ok || !data.profile) {
        setFormError("پاسخ سرور در ذخیره پروفایل کامل نبود. لطفاً دوباره تلاش کنید.");
        return;
      }

      await onSaved(data.profile);
    } catch (err) {
      setFormError(
        describeClientFetchException(
          err,
          "خطا در ارتباط با سرور برای ذخیره پروفایل. لطفاً دوباره تلاش کنید."
        ).message
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      {/* Verified Google Email (Read-Only) */}
      <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          <Mail className="w-4 h-4 text-[#16A34A] shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-[11px] text-slate-600">ایمیل تاییدشده گوگل</p>
            <p dir="ltr" className="font-semibold text-[#0F172A] truncate text-left">
              {email}
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white text-[#16A34A] border border-emerald-200 text-[11px] font-semibold shrink-0">
          <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
          تاییدشده
        </span>
      </div>

      {/* First & Last Name */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div>
          <label
            htmlFor="student-profile-first-name"
            className="block text-xs font-semibold text-slate-700 mb-1.5"
          >
            نام <span className="text-[#DC2626]">*</span>
          </label>
          <input
            id="student-profile-first-name"
            type="text"
            required
            maxLength={MAX_FIRST_NAME_LENGTH}
            value={firstName}
            onChange={(e) => {
              setFirstName(e.target.value);
              setFieldErrors((prev) => ({ ...prev, firstName: "" }));
            }}
            placeholder="مثلاً: زهرا"
            className={`w-full rounded-xl border px-3.5 py-2.5 text-sm text-[#0F172A] focus:outline-none focus:ring-2 ${
              fieldErrors.firstName
                ? "border-[#DC2626] focus:ring-[#DC2626]"
                : "border-slate-300 focus:ring-[#2563EB]"
            }`}
          />
          {fieldErrors.firstName && (
            <p className="text-[11px] text-[#DC2626] mt-1">{fieldErrors.firstName}</p>
          )}
        </div>

        <div>
          <label
            htmlFor="student-profile-last-name"
            className="block text-xs font-semibold text-slate-700 mb-1.5"
          >
            نام خانوادگی <span className="text-[#DC2626]">*</span>
          </label>
          <input
            id="student-profile-last-name"
            type="text"
            required
            maxLength={MAX_LAST_NAME_LENGTH}
            value={lastName}
            onChange={(e) => {
              setLastName(e.target.value);
              setFieldErrors((prev) => ({ ...prev, lastName: "" }));
            }}
            placeholder="مثلاً: محمدی"
            className={`w-full rounded-xl border px-3.5 py-2.5 text-sm text-[#0F172A] focus:outline-none focus:ring-2 ${
              fieldErrors.lastName
                ? "border-[#DC2626] focus:ring-[#DC2626]"
                : "border-slate-300 focus:ring-[#2563EB]"
            }`}
          />
          {fieldErrors.lastName && (
            <p className="text-[11px] text-[#DC2626] mt-1">{fieldErrors.lastName}</p>
          )}
        </div>
      </div>

      {/* Explicit Gender */}
      <fieldset className="space-y-1.5">
        <legend className="text-xs font-semibold text-slate-700">
          جنسیت <span className="text-[#DC2626]">*</span>
        </legend>
        <p className="text-[11px] text-slate-500">
          فقط برای انتخاب آیکون پروفایل و لحن مناسب پیام‌های فارسی استفاده می‌شود.
        </p>
        <div className="grid grid-cols-2 gap-3 pt-1">
          {[
            { value: "female" as const, label: "دختر" },
            { value: "male" as const, label: "پسر" },
          ].map((opt) => {
            const selected = gender === opt.value;
            return (
              <label
                key={opt.value}
                className={`flex items-center justify-center gap-2 rounded-xl border px-3.5 py-2.5 text-sm cursor-pointer transition-colors ${
                  selected
                    ? "border-[#2563EB] bg-[#EFF6FF] text-[#1E40AF] font-bold"
                    : "border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-medium"
                }`}
              >
                <input
                  type="radio"
                  name="student-gender"
                  value={opt.value}
                  checked={selected}
                  onChange={() => {
                    setGender(opt.value);
                    setFieldErrors((prev) => ({ ...prev, gender: "" }));
                  }}
                  className="sr-only"
                />
                {selected && <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />}
                <span>{opt.label}</span>
              </label>
            );
          })}
        </div>
        {fieldErrors.gender && (
          <p className="text-[11px] text-[#DC2626] mt-1">{fieldErrors.gender}</p>
        )}
      </fieldset>

      {/* Grade or Birth Year (At least one required) */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
        <p className="text-xs font-semibold text-[#0F172A]">
          اطلاعات تحصیلی یا سال تولد{" "}
          <span className="text-[11px] font-normal text-slate-600">
            (تکمیل حداقل یکی از دو مورد زیر الزامی است)
          </span>
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              پایه تحصیلی (اختیاری)
            </label>
            <Dropdown
              options={GRADE_OPTIONS}
              value={grade}
              onChange={(val) => {
                setGrade(val);
                setFieldErrors((prev) => ({
                  ...prev,
                  grade: "",
                  gradeOrBirthYear: "",
                }));
              }}
              ariaLabel="انتخاب پایه تحصیلی"
            />
            {fieldErrors.grade && (
              <p className="text-[11px] text-[#DC2626] mt-1">{fieldErrors.grade}</p>
            )}
          </div>

          <div>
            <label
              htmlFor="student-profile-birth-year"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              سال تولد شمسی (اختیاری)
            </label>
            <input
              id="student-profile-birth-year"
              type="text"
              inputMode="numeric"
              dir="ltr"
              maxLength={4}
              value={birthYear}
              onChange={(e) => {
                setBirthYear(e.target.value);
                setFieldErrors((prev) => ({
                  ...prev,
                  birthYear: "",
                  gradeOrBirthYear: "",
                }));
              }}
              placeholder="مثلاً 1387"
              className={`w-full rounded-xl border bg-white px-3.5 py-2 text-sm text-left text-[#0F172A] focus:outline-none focus:ring-2 ${
                fieldErrors.birthYear || fieldErrors.gradeOrBirthYear
                  ? "border-[#DC2626] focus:ring-[#DC2626]"
                  : "border-slate-300 focus:ring-[#2563EB]"
              }`}
            />
            <p className="text-[10px] text-slate-500 mt-1">
              فقط سال ۴ رقمی ({toPersianNumber(minBirthYear)} تا{" "}
              {toPersianNumber(maxBirthYear)})
            </p>
            {fieldErrors.birthYear && (
              <p className="text-[11px] text-[#DC2626] mt-1">{fieldErrors.birthYear}</p>
            )}
          </div>
        </div>

        {fieldErrors.gradeOrBirthYear && (
          <p className="text-[11px] text-[#DC2626] font-medium">
            {fieldErrors.gradeOrBirthYear}
          </p>
        )}
      </div>

      {formError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-[#DC2626]"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{formError}</span>
        </div>
      )}

      <div className="flex flex-col sm:flex-row items-center gap-2.5 pt-1">
        <button
          type="submit"
          disabled={submitting}
          className="w-full sm:flex-1 rounded-xl bg-[#2563EB] hover:bg-[#1E40AF] disabled:opacity-50 text-white font-semibold py-2.5 px-4 text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#2563EB]"
        >
          {submitting ? "در حال ذخیره..." : submitLabel}
        </button>
        {secondaryAction}
      </div>
    </form>
  );
}
