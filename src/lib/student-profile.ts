import type { Grade } from "@/types/quiz";
import type { StudentGender, StudentProfileInput } from "@/types/student";

export const MIN_JALALI_BIRTH_YEAR = 1330;
export const MIN_STUDENT_AGE_YEARS = 10;
export const MAX_FIRST_NAME_LENGTH = 50;
export const MAX_LAST_NAME_LENGTH = 60;

export function getCurrentJalaliYear(now: Date = new Date()): number {
  try {
    const formatted = new Intl.DateTimeFormat("en-u-ca-persian", {
      year: "numeric",
    }).format(now);
    const digits = formatted.replace(/[^\d]/g, "");
    const parsed = Number(digits);
    if (Number.isInteger(parsed) && parsed >= 1400 && parsed <= 1500) {
      return parsed;
    }
  } catch {
    // Fallback below if ICU Persian calendar is unavailable
  }
  // Approximate Jalali year from Gregorian year when Intl persian calendar fails
  return now.getUTCFullYear() - 621;
}

export function getBirthYearBounds(now: Date = new Date()): {
  minYear: number;
  maxYear: number;
} {
  const currentJalali = getCurrentJalaliYear(now);
  return {
    minYear: MIN_JALALI_BIRTH_YEAR,
    maxYear: Math.max(MIN_JALALI_BIRTH_YEAR + 1, currentJalali - MIN_STUDENT_AGE_YEARS),
  };
}

export const VALID_STUDENT_GENDERS: readonly StudentGender[] = ["female", "male"];
export const VALID_STUDENT_GRADES: readonly Grade[] = [10, 11, 12];

const DISALLOWED_PROFILE_FIELDS = [
  "phone",
  "phoneNumber",
  "mobile",
  "telephone",
  "address",
  "homeAddress",
  "school",
  "schoolName",
  "birthDate",
  "birthdate",
  "fullBirthDate",
  "nationalId",
  "ssn",
] as const;

export type ProfileFieldKey =
  | "firstName"
  | "lastName"
  | "gender"
  | "grade"
  | "birthYear"
  | "gradeOrBirthYear";

export type ProfileValidationResult =
  | {
      ok: true;
      data: StudentProfileInput;
    }
  | {
      ok: false;
      error: string;
      fieldErrors: Partial<Record<ProfileFieldKey, string>>;
    };

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function normalizeDigitsToAscii(value: string): string {
  return value
    .replace(/[۰-۹]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (ch) => String(ch.charCodeAt(0) - 0x0660));
}

function hasControlChars(value: string): boolean {
  return /[\u0000-\u001f\u007f]/.test(value);
}

export function splitGoogleDisplayName(
  name?: string | null,
  givenName?: string | null,
  familyName?: string | null
): { firstName: string; lastName: string } {
  const cleanGiven = typeof givenName === "string" ? givenName.trim() : "";
  const cleanFamily = typeof familyName === "string" ? familyName.trim() : "";

  if (cleanGiven || cleanFamily) {
    return {
      firstName: cleanGiven.slice(0, MAX_FIRST_NAME_LENGTH),
      lastName: cleanFamily.slice(0, MAX_LAST_NAME_LENGTH),
    };
  }

  const cleanFull = typeof name === "string" ? name.trim().replace(/\s+/g, " ") : "";
  if (!cleanFull) {
    return { firstName: "", lastName: "" };
  }

  const parts = cleanFull.split(" ");
  if (parts.length === 1) {
    return {
      firstName: parts[0].slice(0, MAX_FIRST_NAME_LENGTH),
      lastName: "",
    };
  }

  return {
    firstName: parts[0].slice(0, MAX_FIRST_NAME_LENGTH),
    lastName: parts.slice(1).join(" ").slice(0, MAX_LAST_NAME_LENGTH),
  };
}

export function isValidStudentGender(value: unknown): value is StudentGender {
  return value === "female" || value === "male";
}

export function parseOptionalGrade(raw: unknown): {
  ok: true;
  value: Grade | null;
} | {
  ok: false;
  error: string;
} {
  if (raw === undefined || raw === null || raw === "") {
    return { ok: true, value: null };
  }

  const num =
    typeof raw === "number"
      ? raw
      : typeof raw === "string"
        ? Number(normalizeDigitsToAscii(raw.trim()))
        : NaN;

  if (!Number.isInteger(num) || (num !== 10 && num !== 11 && num !== 12)) {
    return {
      ok: false,
      error: "پایه تحصیلی باید یکی از پایه‌های دهم، یازدهم یا دوازدهم باشد.",
    };
  }

  return { ok: true, value: num as Grade };
}

export function parseOptionalBirthYear(
  raw: unknown,
  now: Date = new Date()
): {
  ok: true;
  value: number | null;
} | {
  ok: false;
  error: string;
} {
  if (raw === undefined || raw === null || raw === "") {
    return { ok: true, value: null };
  }

  const { minYear, maxYear } = getBirthYearBounds(now);

  if (typeof raw === "string") {
    const normalized = normalizeDigitsToAscii(raw.trim());
    if (!normalized) return { ok: true, value: null };

    if (/[/\-.\s]/.test(normalized) || !/^\d{4}$/.test(normalized)) {
      return {
        ok: false,
        error: "فقط سال تولد چهاررقمی (شمسی، مثلاً ۱۳۸۷) را وارد کنید؛ تاریخ کامل ثبت نمی‌شود.",
      };
    }

    const parsed = Number(normalized);
    if (parsed < minYear || parsed > maxYear) {
      return {
        ok: false,
        error: `سال تولد شمسی باید بین ${minYear} تا ${maxYear} باشد.`,
      };
    }

    return { ok: true, value: parsed };
  }

  if (typeof raw === "number") {
    if (!Number.isInteger(raw) || raw < minYear || raw > maxYear) {
      return {
        ok: false,
        error: `سال تولد شمسی باید عددی چهاررقمی بین ${minYear} تا ${maxYear} باشد.`,
      };
    }
    return { ok: true, value: raw };
  }

  return {
    ok: false,
    error: "سال تولد واردشده معتبر نیست.",
  };
}

export function validateStudentProfileInput(
  raw: unknown,
  now: Date = new Date()
): ProfileValidationResult {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      ok: false,
      error: "اطلاعات ارسالی پروفایل معتبر نیست.",
      fieldErrors: {},
    };
  }

  const body = raw as Record<string, unknown>;

  for (const forbidden of DISALLOWED_PROFILE_FIELDS) {
    if (body[forbidden] !== undefined && body[forbidden] !== null && body[forbidden] !== "") {
      return {
        ok: false,
        error: "تنها فیلدهای مجاز پروفایل (نام، نام خانوادگی، جنسیت، پایه یا سال تولد) قابل ثبت هستند.",
        fieldErrors: {},
      };
    }
  }

  const fieldErrors: Partial<Record<ProfileFieldKey, string>> = {};

  const rawFirstName = typeof body.firstName === "string" ? body.firstName.trim() : "";
  if (!rawFirstName) {
    fieldErrors.firstName = "لطفاً نام خود را وارد کنید.";
  } else if (rawFirstName.length > MAX_FIRST_NAME_LENGTH || hasControlChars(rawFirstName)) {
    fieldErrors.firstName = `نام باید حداکثر ${MAX_FIRST_NAME_LENGTH} کاراکتر و بدون کاراکتر غیرمجاز باشد.`;
  }

  const rawLastName = typeof body.lastName === "string" ? body.lastName.trim() : "";
  if (!rawLastName) {
    fieldErrors.lastName = "لطفاً نام خانوادگی خود را وارد کنید.";
  } else if (rawLastName.length > MAX_LAST_NAME_LENGTH || hasControlChars(rawLastName)) {
    fieldErrors.lastName = `نام خانوادگی باید حداکثر ${MAX_LAST_NAME_LENGTH} کاراکتر و بدون کاراکتر غیرمجاز باشد.`;
  }

  if (!isValidStudentGender(body.gender)) {
    fieldErrors.gender = "لطفاً جنسیت خود را انتخاب کنید.";
  }

  const gradeParsed = parseOptionalGrade(body.grade);
  if (!gradeParsed.ok) {
    fieldErrors.grade = gradeParsed.error;
  }

  const birthYearParsed = parseOptionalBirthYear(body.birthYear, now);
  if (!birthYearParsed.ok) {
    fieldErrors.birthYear = birthYearParsed.error;
  }

  const validGrade = gradeParsed.ok ? gradeParsed.value : null;
  const validBirthYear = birthYearParsed.ok ? birthYearParsed.value : null;

  if (gradeParsed.ok && birthYearParsed.ok && validGrade === null && validBirthYear === null) {
    fieldErrors.gradeOrBirthYear =
      "لطفاً حداقل یکی از دو مورد «پایه تحصیلی» یا «سال تولد» را مشخص کنید.";
  }

  const firstError =
    fieldErrors.firstName ||
    fieldErrors.lastName ||
    fieldErrors.gender ||
    fieldErrors.grade ||
    fieldErrors.birthYear ||
    fieldErrors.gradeOrBirthYear;

  if (firstError || !isValidStudentGender(body.gender)) {
    return {
      ok: false,
      error: firstError || "لطفاً فیلدهای الزامی پروفایل را کامل کنید.",
      fieldErrors,
    };
  }

  return {
    ok: true,
    data: {
      firstName: rawFirstName,
      lastName: rawLastName,
      gender: body.gender,
      grade: validGrade,
      birthYear: validBirthYear,
    },
  };
}

/**
 * Gender is used exclusively for profile icon selection and natural Persian wording.
 * Note: "عزیز" is intentionally used for both female and male students as it is
 * the natural, respectful, gender-appropriate Persian greeting across high school students.
 */
export function getStudentGenderCopy(gender?: StudentGender | null): {
  labelFa: string;
  avatarBadgeLabel: string;
  welcomeSuffix: string;
} {
  if (gender === "female") {
    return {
      labelFa: "دختر",
      avatarBadgeLabel: "دانش‌آموز دختر",
      welcomeSuffix: "عزیز",
    };
  }
  if (gender === "male") {
    return {
      labelFa: "پسر",
      avatarBadgeLabel: "دانش‌آموز پسر",
      welcomeSuffix: "عزیز",
    };
  }
  return {
    labelFa: "تعیین‌نشده",
    avatarBadgeLabel: "دانش‌آموز",
    welcomeSuffix: "عزیز",
  };
}
