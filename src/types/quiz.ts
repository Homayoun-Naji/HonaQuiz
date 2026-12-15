export type SubjectSlug =
  | "literary-arts"
  | "math-stats"
  | "arabic"
  | "history"
  | "geography"
  | "sociology"
  | "logic"
  | "philosophy"
  | "economics"
  | "psychology";

export type Grade = 10 | 11 | 12;

export type QuestionType = "original" | "official";

export type ValidationStatus = "verified" | "pending";

export type QuestionImagePlacement = "question" | "explanation";

export type TextbookSourceMappingStatus = "mapped" | "unmapped";

export interface QuestionTextbookSource {
  status: TextbookSourceMappingStatus;
  textbookTitle?: string;
  textbookCode?: string;
  subject?: SubjectSlug;
  grade?: Grade;
  lessonTitle?: string;
  pageNumber?: number;
}

export interface QuestionImage {
  src: string;
  alt: string;
  width: number;
  height: number;
  placement?: QuestionImagePlacement;
}

export interface Question {
  id: string;
  subject: SubjectSlug;
  grade: Grade;
  chapter: string;
  topic: string;
  type: QuestionType;
  examYear?: number;
  examSession?: string;
  source: string;
  textbookSource?: QuestionTextbookSource;
  text: string;
  images?: QuestionImage[];
  options: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  explanation: string;
  validationStatus: ValidationStatus;
}

export interface SubjectInfo {
  slug: SubjectSlug;
  nameFa: string;
  nameEn: string;
  coefficient: number;
  grades: Grade[];
  description: string;
  accentColor: string;
}

export interface SubjectGradeCategory {
  id: string; // e.g. "logic-10"
  subject: SubjectSlug;
  grade: Grade;
  titleFa: string; // e.g. "منطق دهم"
  textbookTitle: string;
  textbookCode: string;
  textbookUrl: string;
  packageCount: number;
  readyPackages: string[]; // package IDs that currently have 25 verified questions
}

export interface PackageSummary {
  id: string; // e.g. "logic-10-pkg-01"
  title: string; // e.g. "آزمون شماره ۱"
  subject: SubjectSlug;
  grade: Grade;
  packageNumber: number;
  questionCount: number;
  isAvailable: boolean;
}

export type KonkurSessionCode = "single" | "s1" | "s2";

export interface KonkurSessionEntry {
  packageId: string; // e.g. "konkur-1404" (session 1) or "konkur-1404-s2" (session 2)
  sessionCode: KonkurSessionCode;
  label: string; // e.g. "نوبت اول (اردیبهشت ۱۴۰۴)"
  shortLabel: string; // e.g. "نوبت اول" | "نوبت دوم" | "سراسری"
  badgeText: string; // e.g. "اردیبهشت" | "تیر" | "سراسری"
  questionCount: number;
  isAvailable: boolean;
  note?: string;
}

export interface KonkurExamPackage {
  id: string; // e.g. "konkur-1404" (primary package / session 1)
  year: number;
  title: string; // e.g. "سراسری ۱۴۰۴ انسانی"
  sessions: string;
  sourceUrl: string;
  isAvailable: boolean;
  questionCount: number;
  note: string;
  sessionList: KonkurSessionEntry[];
}

export type QuizMode = "practice" | "exam";

export type QuestionReviewStatus = "correct" | "incorrect" | "unanswered";

export type ReviewFilter = "all" | "correct" | "incorrect" | "unanswered";

export interface CompletedPackageResult {
  packageId: string;
  attemptId?: string;
  mode?: QuizMode;
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  percentage: number;
  weightedPercentage?: number;
  completedAt: string;
  durationSeconds?: number;
  elapsedSeconds?: number;
  timedOut?: boolean;
  /**
   * Practice Mode only. Exam Mode answers are strictly session-scoped
   * (stored in sessionStorage for active-session review only) and must
   * never be persisted in permanent completion history.
   */
  answers?: Record<string, number>;
}

export interface ActiveExamSession {
  attemptId: string;
  packageId: string;
  mode: "exam";
  durationSeconds: number;
  startedAtMs: number;
  expiresAtMs: number;
  lastSeenAtMs: number;
  selectedAnswers: Record<string, number>;
  currentIndex: number;
}

export interface SessionExamReview {
  attemptId: string;
  packageId: string;
  answers: Record<string, number>;
  submittedAt: string;
}

export interface MonotonicClockAnchor {
  wallMs: number;
  perfMs: number;
}

export type ExamLifecycleStatus =
  | "not_started"
  | "configuring"
  | "in_progress"
  | "submitted"
  | "completed";

export type ExamSessionState =
  | { status: "not_started" }
  | { status: "configuring"; selectedDurationSeconds: number }
  | {
      status: "in_progress";
      session: ActiveExamSession;
      remainingSeconds: number;
      clockAnchor: MonotonicClockAnchor;
      clockAdjustedBackward: boolean;
    }
  | {
      status: "submitted";
      attemptId: string;
      result: CompletedPackageResult;
      reviewAnswers: Record<string, number>;
      view: "scorecard" | "review";
      reviewIndex: number;
    }
  | {
      status: "completed";
      attemptId?: string;
      result: CompletedPackageResult;
    };

export type PracticeSessionState =
  | { status: "inactive" }
  | {
      status: "in_progress";
      selectedAnswers: Record<string, number>;
      currentIndex: number;
    }
  | {
      status: "completed";
      result: CompletedPackageResult;
      view: "scorecard" | "review";
      reviewIndex: number;
    };
