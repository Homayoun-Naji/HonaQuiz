import type {
  Grade,
  KonkurExamPackage,
  PackageSummary,
  QuestionTextbookSource,
  SubjectGradeCategory,
  SubjectInfo,
  SubjectSlug,
} from "@/types/quiz";

export const GRADE_LABELS: Record<Grade, string> = {
  10: "دهم",
  11: "یازدهم",
  12: "دوازدهم",
};

export const SUBJECTS: SubjectInfo[] = [
  {
    slug: "literary-arts",
    nameFa: "علوم و فنون ادبی",
    nameEn: "Literary Arts and Techniques",
    coefficient: 8,
    grades: [10, 11, 12],
    description: "تاریخ ادبیات، عروض و قافیه، و آرایه‌های ادبی در سه پایه",
    accentColor: "#2563EB",
  },
  {
    slug: "math-stats",
    nameFa: "ریاضی و آمار",
    nameEn: "Mathematics and Statistics",
    coefficient: 6,
    grades: [10, 11, 12],
    description: "معادلات، توابع، آمار توصیفی و استنباطی، احتمال و شمارش",
    accentColor: "#1D4ED8",
  },
  {
    slug: "arabic",
    nameFa: "عربی، زبان قرآن",
    nameEn: "Arabic Language",
    coefficient: 5,
    grades: [10, 11, 12],
    description: "ترجمه و تعریب، قواعد صرف و نحو و درک مطلب تخصصی",
    accentColor: "#0284C7",
  },
  {
    slug: "history",
    nameFa: "تاریخ",
    nameEn: "History",
    coefficient: 5,
    grades: [10, 11, 12],
    description: "تاریخ ایران و جهان باستان، دوران اسلامی و تاریخ معاصر",
    accentColor: "#0369A1",
  },
  {
    slug: "geography",
    nameFa: "جغرافیا",
    nameEn: "Geography",
    coefficient: 5,
    grades: [10, 11, 12],
    description: "جغرافیای ایران، جغرافیای ناحیه‌ای و جغرافیای کاربردی",
    accentColor: "#0EA5E9",
  },
  {
    slug: "sociology",
    nameFa: "جامعه‌شناسی",
    nameEn: "Sociology",
    coefficient: 5,
    grades: [10, 11, 12],
    description: "فرهنگ، هویت اجتماعی، تحولات جوامع و جهان‌های اجتماعی",
    accentColor: "#2563EB",
  },
  {
    slug: "logic",
    nameFa: "منطق",
    nameEn: "Logic",
    coefficient: 5,
    grades: [10],
    description: "تعریف، استدلال، قیاس، استقرا، تمثیل و شناخت مغالطات",
    accentColor: "#1E40AF",
  },
  {
    slug: "philosophy",
    nameFa: "فلسفه",
    nameEn: "Philosophy",
    coefficient: 5,
    grades: [11, 12],
    description: "چیستی فلسفه، معرفت‌شناسی، هستی‌شناسی و فلسفه اسلامی",
    accentColor: "#1D4ED8",
  },
  {
    slug: "economics",
    nameFa: "اقتصاد",
    nameEn: "Economics",
    coefficient: 2,
    grades: [10],
    description: "مفاهیم پایه اقتصاد، تولید، بازار، درآمد ملی، پول و تورم",
    accentColor: "#0284C7",
  },
  {
    slug: "psychology",
    nameFa: "روان‌شناسی",
    nameEn: "Psychology",
    coefficient: 2,
    grades: [11],
    description: "رشد، حافظه، یادگیری، تفکر، هیجان و بهداشت روانی",
    accentColor: "#0369A1",
  },
];

const CHAP_BASE =
  "http://www.chap.sch.ir/category/%D8%AF%D9%88%D8%B1%D9%87/%D8%AF%D9%88%D8%B1%D9%87-%D8%A2%D9%85%D9%88%D8%B2%D8%B4-%D9%85%D8%AA%D9%88%D8%B3%D8%B7%D9%87/%D9%85%D8%AA%D9%88%D8%B3%D8%B7%D9%87-%D9%86%D8%B8%D8%B1%DB%8C/%D8%B9%D9%84%D9%88%D9%85-%D8%A7%D9%86%D8%B3%D8%A7%D9%86%DB%8C";

export const SUBJECT_GRADE_CATEGORIES: SubjectGradeCategory[] = [
  {
    id: "literary-arts-10",
    subject: "literary-arts",
    grade: 10,
    titleFa: "علوم و فنون ادبی دهم",
    textbookTitle: "علوم و فنون ادبی (۱)",
    textbookCode: "110203",
    textbookUrl: CHAP_BASE,
    packageCount: 10,
    readyPackages: ["literary-arts-10-pkg-01", "literary-arts-10-pkg-02", "literary-arts-10-pkg-03", "literary-arts-10-pkg-04", "literary-arts-10-pkg-05", "literary-arts-10-pkg-06", "literary-arts-10-pkg-07", "literary-arts-10-pkg-08", "literary-arts-10-pkg-09", "literary-arts-10-pkg-10"],
  },
  {
    id: "literary-arts-11",
    subject: "literary-arts",
    grade: 11,
    titleFa: "علوم و فنون ادبی یازدهم",
    textbookTitle: "علوم و فنون ادبی (۲)",
    textbookCode: "111203",
    textbookUrl: CHAP_BASE,
    packageCount: 10,
    readyPackages: ["literary-arts-11-pkg-01", "literary-arts-11-pkg-02", "literary-arts-11-pkg-03", "literary-arts-11-pkg-04", "literary-arts-11-pkg-05", "literary-arts-11-pkg-06", "literary-arts-11-pkg-07", "literary-arts-11-pkg-08", "literary-arts-11-pkg-09", "literary-arts-11-pkg-10"],
  },
  {
    id: "literary-arts-12",
    subject: "literary-arts",
    grade: 12,
    titleFa: "علوم و فنون ادبی دوازدهم",
    textbookTitle: "علوم و فنون ادبی (۳)",
    textbookCode: "112203",
    textbookUrl: CHAP_BASE,
    packageCount: 10,
    readyPackages: ["literary-arts-12-pkg-01", "literary-arts-12-pkg-02", "literary-arts-12-pkg-03", "literary-arts-12-pkg-04", "literary-arts-12-pkg-05", "literary-arts-12-pkg-06", "literary-arts-12-pkg-07", "literary-arts-12-pkg-08", "literary-arts-12-pkg-09", "literary-arts-12-pkg-10"],
  },
  {
    id: "math-stats-10",
    subject: "math-stats",
    grade: 10,
    titleFa: "ریاضی و آمار دهم",
    textbookTitle: "ریاضی و آمار (۱)",
    textbookCode: "110212",
    textbookUrl: CHAP_BASE,
    packageCount: 10,
    readyPackages: ["math-stats-10-pkg-01", "math-stats-10-pkg-02", "math-stats-10-pkg-03", "math-stats-10-pkg-04", "math-stats-10-pkg-05", "math-stats-10-pkg-06", "math-stats-10-pkg-07", "math-stats-10-pkg-08", "math-stats-10-pkg-09", "math-stats-10-pkg-10"],
  },
  {
    id: "math-stats-11",
    subject: "math-stats",
    grade: 11,
    titleFa: "ریاضی و آمار یازدهم",
    textbookTitle: "ریاضی و آمار (۲)",
    textbookCode: "111212",
    textbookUrl: CHAP_BASE,
    packageCount: 10,
    readyPackages: ["math-stats-11-pkg-01", "math-stats-11-pkg-02", "math-stats-11-pkg-03", "math-stats-11-pkg-04", "math-stats-11-pkg-05", "math-stats-11-pkg-06", "math-stats-11-pkg-07", "math-stats-11-pkg-08", "math-stats-11-pkg-09", "math-stats-11-pkg-10"],
  },
  {
    id: "math-stats-12",
    subject: "math-stats",
    grade: 12,
    titleFa: "ریاضی و آمار دوازدهم",
    textbookTitle: "ریاضی و آمار (۳)",
    textbookCode: "112212",
    textbookUrl: CHAP_BASE,
    packageCount: 10,
    readyPackages: ["math-stats-12-pkg-01", "math-stats-12-pkg-02", "math-stats-12-pkg-03", "math-stats-12-pkg-04", "math-stats-12-pkg-05", "math-stats-12-pkg-06", "math-stats-12-pkg-07", "math-stats-12-pkg-08", "math-stats-12-pkg-09", "math-stats-12-pkg-10"],
  },
  {
    id: "arabic-10",
    subject: "arabic",
    grade: 10,
    titleFa: "عربی، زبان قرآن دهم",
    textbookTitle: "عربی، زبان قرآن (۱)",
    textbookCode: "110207",
    textbookUrl: CHAP_BASE,
    packageCount: 10,
    readyPackages: ["arabic-10-pkg-01", "arabic-10-pkg-02", "arabic-10-pkg-03", "arabic-10-pkg-04", "arabic-10-pkg-05", "arabic-10-pkg-06", "arabic-10-pkg-07", "arabic-10-pkg-08", "arabic-10-pkg-09", "arabic-10-pkg-10"],
  },
  {
    id: "arabic-11",
    subject: "arabic",
    grade: 11,
    titleFa: "عربی، زبان قرآن یازدهم",
    textbookTitle: "عربی، زبان قرآن (۲)",
    textbookCode: "111207",
    textbookUrl: CHAP_BASE,
    packageCount: 10,
    readyPackages: ["arabic-11-pkg-01", "arabic-11-pkg-02", "arabic-11-pkg-03", "arabic-11-pkg-04", "arabic-11-pkg-05", "arabic-11-pkg-06", "arabic-11-pkg-07", "arabic-11-pkg-08", "arabic-11-pkg-09", "arabic-11-pkg-10"],
  },
  {
    id: "arabic-12",
    subject: "arabic",
    grade: 12,
    titleFa: "عربی، زبان قرآن دوازدهم",
    textbookTitle: "عربی، زبان قرآن (۳)",
    textbookCode: "112207",
    textbookUrl: CHAP_BASE,
    packageCount: 10,
    readyPackages: ["arabic-12-pkg-01", "arabic-12-pkg-02", "arabic-12-pkg-03", "arabic-12-pkg-04", "arabic-12-pkg-05", "arabic-12-pkg-06", "arabic-12-pkg-07", "arabic-12-pkg-08", "arabic-12-pkg-09", "arabic-12-pkg-10"],
  },
  {
    id: "history-10",
    subject: "history",
    grade: 10,
    titleFa: "تاریخ دهم",
    textbookTitle: "تاریخ ۱ (ایران و جهان باستان)",
    textbookCode: "110219",
    textbookUrl: CHAP_BASE,
    packageCount: 10,
    readyPackages: ["history-10-pkg-01", "history-10-pkg-02", "history-10-pkg-03", "history-10-pkg-04", "history-10-pkg-05", "history-10-pkg-06", "history-10-pkg-07", "history-10-pkg-08", "history-10-pkg-09", "history-10-pkg-10"],
  },
  {
    id: "history-11",
    subject: "history",
    grade: 11,
    titleFa: "تاریخ یازدهم",
    textbookTitle: "تاریخ (۲)",
    textbookCode: "111219",
    textbookUrl: CHAP_BASE,
    packageCount: 10,
    readyPackages: ["history-11-pkg-01", "history-11-pkg-02", "history-11-pkg-03", "history-11-pkg-04", "history-11-pkg-05", "history-11-pkg-06", "history-11-pkg-07", "history-11-pkg-08", "history-11-pkg-09", "history-11-pkg-10"],
  },
  {
    id: "history-12",
    subject: "history",
    grade: 12,
    titleFa: "تاریخ دوازدهم",
    textbookTitle: "تاریخ (۳) - ایران و جهان معاصر",
    textbookCode: "112219",
    textbookUrl: CHAP_BASE,
    packageCount: 10,
    readyPackages: ["history-12-pkg-01", "history-12-pkg-02", "history-12-pkg-03", "history-12-pkg-04", "history-12-pkg-05", "history-12-pkg-06", "history-12-pkg-07", "history-12-pkg-08", "history-12-pkg-09", "history-12-pkg-10"],
  },
  {
    id: "geography-10",
    subject: "geography",
    grade: 10,
    titleFa: "جغرافیا دهم",
    textbookTitle: "جغرافیای ایران",
    textbookCode: "110218",
    textbookUrl: CHAP_BASE,
    packageCount: 10,
    readyPackages: ["geography-10-pkg-01", "geography-10-pkg-02", "geography-10-pkg-03", "geography-10-pkg-04", "geography-10-pkg-05", "geography-10-pkg-06", "geography-10-pkg-07", "geography-10-pkg-08", "geography-10-pkg-09", "geography-10-pkg-10"],
  },
  {
    id: "geography-11",
    subject: "geography",
    grade: 11,
    titleFa: "جغرافیا یازدهم",
    textbookTitle: "جغرافیا (۲) ـ جغرافیای ناحیه‌ای",
    textbookCode: "111218",
    textbookUrl: CHAP_BASE,
    packageCount: 10,
    readyPackages: ["geography-11-pkg-01", "geography-11-pkg-02", "geography-11-pkg-03", "geography-11-pkg-04", "geography-11-pkg-05", "geography-11-pkg-06", "geography-11-pkg-07", "geography-11-pkg-08", "geography-11-pkg-09", "geography-11-pkg-10"],
  },
  {
    id: "geography-12",
    subject: "geography",
    grade: 12,
    titleFa: "جغرافیا دوازدهم",
    textbookTitle: "جغرافیا (۳) (کاربردی)",
    textbookCode: "112218",
    textbookUrl: CHAP_BASE,
    packageCount: 10,
    readyPackages: ["geography-12-pkg-01", "geography-12-pkg-02", "geography-12-pkg-03", "geography-12-pkg-04", "geography-12-pkg-05", "geography-12-pkg-06", "geography-12-pkg-07", "geography-12-pkg-08", "geography-12-pkg-09", "geography-12-pkg-10"],
  },
  {
    id: "sociology-10",
    subject: "sociology",
    grade: 10,
    titleFa: "جامعه‌شناسی دهم",
    textbookTitle: "جامعه‌شناسی (۱)",
    textbookCode: "110220",
    textbookUrl: CHAP_BASE,
    packageCount: 10,
    readyPackages: ["sociology-10-pkg-01", "sociology-10-pkg-02", "sociology-10-pkg-03", "sociology-10-pkg-04", "sociology-10-pkg-05", "sociology-10-pkg-06", "sociology-10-pkg-07", "sociology-10-pkg-08", "sociology-10-pkg-09", "sociology-10-pkg-10"],
  },
  {
    id: "sociology-11",
    subject: "sociology",
    grade: 11,
    titleFa: "جامعه‌شناسی یازدهم",
    textbookTitle: "جامعه‌شناسی (۲)",
    textbookCode: "111222",
    textbookUrl: CHAP_BASE,
    packageCount: 10,
    readyPackages: ["sociology-11-pkg-01", "sociology-11-pkg-02", "sociology-11-pkg-03", "sociology-11-pkg-04", "sociology-11-pkg-05", "sociology-11-pkg-06", "sociology-11-pkg-07", "sociology-11-pkg-08", "sociology-11-pkg-09", "sociology-11-pkg-10"],
  },
  {
    id: "sociology-12",
    subject: "sociology",
    grade: 12,
    titleFa: "جامعه‌شناسی دوازدهم",
    textbookTitle: "جامعه‌شناسی (۳)",
    textbookCode: "112222",
    textbookUrl: CHAP_BASE,
    packageCount: 10,
    readyPackages: ["sociology-12-pkg-01", "sociology-12-pkg-02", "sociology-12-pkg-03", "sociology-12-pkg-04", "sociology-12-pkg-05", "sociology-12-pkg-06", "sociology-12-pkg-07", "sociology-12-pkg-08", "sociology-12-pkg-09", "sociology-12-pkg-10"],
  },
  {
    id: "logic-10",
    subject: "logic",
    grade: 10,
    titleFa: "منطق دهم",
    textbookTitle: "منطق",
    textbookCode: "110223",
    textbookUrl: CHAP_BASE,
    packageCount: 10,
    readyPackages: ["logic-10-pkg-01", "logic-10-pkg-02", "logic-10-pkg-03", "logic-10-pkg-04", "logic-10-pkg-05", "logic-10-pkg-06", "logic-10-pkg-07", "logic-10-pkg-08", "logic-10-pkg-09", "logic-10-pkg-10"],
  },
  {
    id: "philosophy-11",
    subject: "philosophy",
    grade: 11,
    titleFa: "فلسفه یازدهم",
    textbookTitle: "فلسفه (۱)",
    textbookCode: "111226",
    textbookUrl: CHAP_BASE,
    packageCount: 10,
    readyPackages: ["philosophy-11-pkg-01", "philosophy-11-pkg-02", "philosophy-11-pkg-03", "philosophy-11-pkg-04", "philosophy-11-pkg-05", "philosophy-11-pkg-06", "philosophy-11-pkg-07", "philosophy-11-pkg-08", "philosophy-11-pkg-09", "philosophy-11-pkg-10"],
  },
  {
    id: "philosophy-12",
    subject: "philosophy",
    grade: 12,
    titleFa: "فلسفه دوازدهم",
    textbookTitle: "فلسفه (۲)",
    textbookCode: "112226",
    textbookUrl: CHAP_BASE,
    packageCount: 10,
    readyPackages: ["philosophy-12-pkg-01", "philosophy-12-pkg-02", "philosophy-12-pkg-03", "philosophy-12-pkg-04", "philosophy-12-pkg-05", "philosophy-12-pkg-06", "philosophy-12-pkg-07", "philosophy-12-pkg-08", "philosophy-12-pkg-09", "philosophy-12-pkg-10"],
  },
  {
    id: "economics-10",
    subject: "economics",
    grade: 10,
    titleFa: "اقتصاد دهم",
    textbookTitle: "اقتصاد",
    textbookCode: "110221",
    textbookUrl: CHAP_BASE,
    packageCount: 10,
    readyPackages: ["economics-10-pkg-01", "economics-10-pkg-02", "economics-10-pkg-03", "economics-10-pkg-04", "economics-10-pkg-05", "economics-10-pkg-06", "economics-10-pkg-07", "economics-10-pkg-08", "economics-10-pkg-09", "economics-10-pkg-10"],
  },
  {
    id: "psychology-11",
    subject: "psychology",
    grade: 11,
    titleFa: "روان‌شناسی یازدهم",
    textbookTitle: "روان‌شناسی",
    textbookCode: "111224",
    textbookUrl: CHAP_BASE,
    packageCount: 10,
    readyPackages: ["psychology-11-pkg-01", "psychology-11-pkg-02", "psychology-11-pkg-03", "psychology-11-pkg-04", "psychology-11-pkg-05", "psychology-11-pkg-06", "psychology-11-pkg-07", "psychology-11-pkg-08", "psychology-11-pkg-09", "psychology-11-pkg-10"],
  },
];

const PERSIAN_DIGITS = ["۰", "۱", "۲", "۳", "۴", "۵", "۶", "۷", "۸", "۹"];

export function toPersianNumber(input: number | string): string {
  return String(input).replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)]);
}

export function getSubjectBySlug(slug: string): SubjectInfo | undefined {
  return SUBJECTS.find((s) => s.slug === slug);
}

export function getCategory(
  subject: SubjectSlug,
  grade: Grade
): SubjectGradeCategory | undefined {
  return SUBJECT_GRADE_CATEGORIES.find(
    (c) => c.subject === subject && c.grade === grade
  );
}

export function getPackagesForCategory(
  category: SubjectGradeCategory
): PackageSummary[] {
  return Array.from({ length: category.packageCount }, (_, idx) => {
    const num = idx + 1;
    const padded = String(num).padStart(2, "0");
    const id = `${category.id}-pkg-${padded}`;
    return {
      id,
      title: `آزمون شماره ${toPersianNumber(num)}`,
      subject: category.subject,
      grade: category.grade,
      packageNumber: num,
      questionCount: 25,
      isAvailable: category.readyPackages.includes(id),
    };
  });
}

const THREEGAAM_URL =
  "https://3gaam.com/field/content/2170/%D8%AF%D8%A7%D9%86%D9%84%D9%88%D8%AF-%D8%B3%D9%88%D8%A7%D9%84%D8%A7%D8%AA-%D9%BE%D8%A7%D8%B3%D8%AE%D9%86%D8%A7%D9%85%D9%87-%DA%A9%D9%86%DA%A9%D9%88%D8%B1-%D8%A7%D9%86%D8%B3%D8%A7%D9%86%DB%8C";

export const KONKUR_10_YEARS: KonkurExamPackage[] = (
  [
    {
      year: 1404,
      sessions: "نوبت اول (اردیبهشت) و نوبت دوم (تیر ۱۴۰۴) — دروس تخصصی",
      note: "استخراج‌شده از دفترچه‌ها و کلیدهای رسمی سازمان سنجش در دو نوبت اردیبهشت و تیر ۱۴۰۴.",
      sessionList: [
        {
          packageId: "konkur-1404",
          sessionCode: "s1",
          label: "نوبت اول (اردیبهشت ۱۴۰۴)",
          shortLabel: "نوبت اول",
          badgeText: "اردیبهشت",
          questionCount: 160,
          isAvailable: true,
        },
        {
          packageId: "konkur-1404-s2",
          sessionCode: "s2",
          label: "نوبت دوم (تیر ۱۴۰۴)",
          shortLabel: "نوبت دوم",
          badgeText: "تیر",
          questionCount: 160,
          isAvailable: true,
        },
      ],
    },
    {
      year: 1403,
      sessions: "نوبت اول (اردیبهشت) و نوبت دوم (تیر ۱۴۰۳) — دروس تخصصی",
      note: "استخراج‌شده از دفترچه‌ها و کلیدهای رسمی سازمان سنجش در دو نوبت اردیبهشت و تیر ۱۴۰۳.",
      sessionList: [
        {
          packageId: "konkur-1403",
          sessionCode: "s1",
          label: "نوبت اول (اردیبهشت ۱۴۰۳)",
          shortLabel: "نوبت اول",
          badgeText: "اردیبهشت",
          questionCount: 160,
          isAvailable: true,
        },
        {
          packageId: "konkur-1403-s2",
          sessionCode: "s2",
          label: "نوبت دوم (تیر ۱۴۰۳)",
          shortLabel: "نوبت دوم",
          badgeText: "تیر",
          questionCount: 160,
          isAvailable: true,
        },
      ],
    },
    {
      year: 1402,
      sessions: "نوبت اول (دی ۱۴۰۱) و نوبت دوم (تیر ۱۴۰۲) — دروس تخصصی",
      note: "استخراج‌شده از دفترچه‌ها و کلیدهای رسمی سازمان سنجش در دو نوبت دی و تیر.",
      sessionList: [
        {
          packageId: "konkur-1402",
          sessionCode: "s1",
          label: "نوبت اول (دی ۱۴۰۱)",
          shortLabel: "نوبت اول",
          badgeText: "دی ماه",
          questionCount: 160,
          isAvailable: true,
        },
        {
          packageId: "konkur-1402-s2",
          sessionCode: "s2",
          label: "نوبت دوم (تیر ۱۴۰۲)",
          shortLabel: "نوبت دوم",
          badgeText: "تیر",
          questionCount: 160,
          isAvailable: true,
        },
      ],
    },
    { year: 1401, questionCount: 175 },
    { year: 1400, questionCount: 180 },
    { year: 1399, questionCount: 180 },
    { year: 1398, questionCount: 180 },
    { year: 1397, questionCount: 180 },
    { year: 1396, questionCount: 180 },
    { year: 1395, questionCount: 180 },
  ] as Array<{
    year: number;
    questionCount?: number;
    sessions?: string;
    note?: string;
    sessionList?: KonkurExamPackage["sessionList"];
  }>
).map((item) => {
  const { year } = item;
  const sessionList: KonkurExamPackage["sessionList"] = item.sessionList ?? [
    {
      packageId: `konkur-${year}`,
      sessionCode: "single",
      label: `آزمون سراسری ${toPersianNumber(year)}`,
      shortLabel: "دفترچه رسمی",
      badgeText: "سراسری",
      questionCount: item.questionCount ?? 180,
      isAvailable: true,
    },
  ];
  const totalCount = sessionList.reduce((acc, s) => acc + s.questionCount, 0);
  return {
    id: `konkur-${year}`,
    year,
    title: `سراسری ${toPersianNumber(year)} انسانی`,
    sessions: item.sessions ?? "دفترچه سوالات تخصصی علوم انسانی",
    sourceUrl: THREEGAAM_URL,
    isAvailable: true,
    questionCount: totalCount,
    note:
      item.note ??
      `استخراج‌شده از دفترچه رسمی کنکور سراسری ${toPersianNumber(year)} و کلید تاییدشده.`,
    sessionList,
  };
});

export function resolveKonkurPackageMeta(packageId: string) {
  for (const exam of KONKUR_10_YEARS) {
    const session = exam.sessionList.find((s) => s.packageId === packageId);
    if (session) {
      const pageTitle =
        exam.sessionList.length > 1
          ? `${exam.title} — ${session.label}`
          : exam.title;
      return { exam, session, pageTitle };
    }
  }
  return null;
}

export function resolveQuizPackageMetadata(packageId: string): {
  packageTitle: string;
  categoryTitle: string;
  backHref: string;
  isKonkur: boolean;
} {
  if (packageId.startsWith("konkur-")) {
    const resolved = resolveKonkurPackageMeta(packageId);
    return {
      packageTitle: resolved ? resolved.pageTitle : "آزمون سراسری انسانی",
      categoryTitle: "سراسری ۱۰ سال اخیر علوم انسانی",
      backHref: "/konkur",
      isKonkur: true,
    };
  }

  const match = packageId.match(/^(.+)-pkg-(\d+)$/);
  const categoryId = match ? match[1] : "";
  const pkgNumber = match ? Number(match[2]) : 1;
  const category = SUBJECT_GRADE_CATEGORIES.find((c) => c.id === categoryId);

  return {
    packageTitle: `آزمون شماره ${toPersianNumber(pkgNumber)}`,
    categoryTitle: category ? category.titleFa : "آزمون تخصصی",
    backHref: category
      ? `/subjects/${category.subject}/${category.grade}`
      : "/subjects",
    isKonkur: false,
  };
}

export function formatOfficialExamBadge(
  examYear?: number,
  examSession?: string
): string {
  const base = `سراسری ${toPersianNumber(examYear ?? "")}`.trim();
  if (
    examSession &&
    (examSession.includes("نوبت اول") || examSession.includes("نوبت دوم"))
  ) {
    return `${base} · ${examSession}`;
  }
  return base;
}

export function formatQuestionTextbookSource(
  source?: QuestionTextbookSource | null
): string | null {
  if (!source || source.status !== "mapped") {
    return null;
  }

  const lesson = source.lessonTitle?.trim() || "";
  const hasPage =
    typeof source.pageNumber === "number" &&
    Number.isInteger(source.pageNumber) &&
    source.pageNumber > 0;

  // Never display generic subject/grade-only text when neither lesson nor page is mapped.
  if (!lesson && !hasPage) {
    return null;
  }

  const gradeLabel = source.grade ? GRADE_LABELS[source.grade] : "";
  let bookLabel = source.textbookTitle?.trim() || "";
  if (!bookLabel && source.subject) {
    const subjName = getSubjectBySlug(source.subject)?.nameFa ?? "";
    bookLabel = subjName;
  }
  if (bookLabel && gradeLabel && !bookLabel.includes(gradeLabel)) {
    bookLabel = `${bookLabel} ${gradeLabel}`;
  }

  const parts: string[] = [];
  if (bookLabel) parts.push(bookLabel);
  if (lesson) parts.push(lesson);
  if (hasPage) parts.push(`صفحه ${toPersianNumber(source.pageNumber!)}`);

  if (parts.length === 0) {
    return null;
  }

  return `منبع درسی: ${parts.join(" · ")}`;
}
