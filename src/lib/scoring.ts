import type {
  Question,
  QuestionReviewStatus,
  QuizMode,
  ReviewFilter,
} from "@/types/quiz";

export interface SubjectCoefficientInfo {
  slug: string;
  nameFa: string;
  coefficient?: number | null;
}

export interface QuizScoreSummary {
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  percentage: number;
}

export interface SubjectScoreSummary {
  subject: string;
  nameFa: string;
  coefficient: number | null;
  totalQuestions: number;
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  /** Rounded percentage for display (1 decimal place). */
  percentage: number;
  /** Unrounded percentage used internally so weighted averages avoid intermediate rounding drift. */
  rawPercentage: number;
}

export interface DetailedQuizScoreSummary extends QuizScoreSummary {
  totalQuestions: number;
  mode: QuizMode;
  isMultiSubject: boolean;
  subjectBreakdown: SubjectScoreSummary[];
  weightedPercentage: number | null;
  totalCoefficientWeight: number;
  weightedSubjectCount: number;
  missingCoefficientSubjects: string[];
}

export interface ReviewQuestionEntry<T extends Pick<Question, "id" | "correctIndex">> {
  question: T;
  originalIndex: number;
  questionNumber: number;
  selectedIndex: number | undefined;
  status: QuestionReviewStatus;
}

export interface ReviewFilterCounts {
  all: number;
  correct: number;
  incorrect: number;
  unanswered: number;
}

export function roundPercentage(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round(value * 10) / 10;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function isValidSelectedOption(value: unknown): value is 0 | 1 | 2 | 3 {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 3
  );
}

/**
 * Computes the unrounded percentage for either mode:
 * - Practice Mode: (correct / total) * 100
 * - Exam Mode: ((3 * correct - incorrect) / (3 * total)) * 100
 */
export function calculateRawModePercentage(
  correctCount: number,
  incorrectCount: number,
  totalQuestions: number,
  mode: QuizMode
): number {
  if (!Number.isFinite(totalQuestions) || totalQuestions <= 0) return 0;

  if (mode === "practice") {
    return (correctCount / totalQuestions) * 100;
  }

  // Exam Mode: 1/3 negative marking; unanswered questions stay in denominator with 0 numerator impact.
  const netPoints = correctCount * 3 - incorrectCount;
  const maxPoints = totalQuestions * 3;
  return (netPoints / maxPoints) * 100;
}

export function calculateModePercentage(
  correctCount: number,
  incorrectCount: number,
  totalQuestions: number,
  mode: QuizMode
): number {
  return roundPercentage(
    calculateRawModePercentage(correctCount, incorrectCount, totalQuestions, mode)
  );
}

export function classifyQuestionAnswer(
  question: Pick<Question, "id" | "correctIndex">,
  selectedAnswers: Record<string, number>
): { selectedIndex: number | undefined; status: QuestionReviewStatus } {
  const rawSelected = selectedAnswers[question.id];
  if (!isValidSelectedOption(rawSelected)) {
    return { selectedIndex: undefined, status: "unanswered" };
  }

  if (rawSelected === question.correctIndex) {
    return { selectedIndex: rawSelected, status: "correct" };
  }

  return { selectedIndex: rawSelected, status: "incorrect" };
}

export function calculateQuizScore({
  questions,
  selectedAnswers,
  mode,
}: {
  questions: Pick<Question, "id" | "correctIndex">[];
  selectedAnswers: Record<string, number>;
  mode: QuizMode;
}): QuizScoreSummary {
  let correctCount = 0;
  let incorrectCount = 0;
  let unansweredCount = 0;

  for (const q of questions) {
    const { status } = classifyQuestionAnswer(q, selectedAnswers);
    if (status === "correct") {
      correctCount++;
    } else if (status === "incorrect") {
      incorrectCount++;
    } else {
      unansweredCount++;
    }
  }

  return {
    correctCount,
    incorrectCount,
    unansweredCount,
    percentage: calculateModePercentage(
      correctCount,
      incorrectCount,
      questions.length,
      mode
    ),
  };
}

function isValidCoefficient(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/**
 * Calculates overall score, per-subject breakdown, and official coefficient-weighted
 * percentage for multi-subject exams (such as official Konkur exams).
 *
 * - Single-subject packages always return `isMultiSubject: false` and `weightedPercentage: null`.
 * - Only subjects actually represented in `questions` and having valid positive finite
 *   official coefficients are included in the weighted denominator/numerator.
 * - Missing coefficients are never invented or approximated.
 */
export function calculateDetailedQuizScore({
  questions,
  selectedAnswers,
  mode,
  subjects = [],
}: {
  questions: Array<Pick<Question, "id" | "correctIndex"> & Partial<Pick<Question, "subject">>>;
  selectedAnswers: Record<string, number>;
  mode: QuizMode;
  subjects?: readonly SubjectCoefficientInfo[];
}): DetailedQuizScoreSummary {
  const base = calculateQuizScore({ questions, selectedAnswers, mode });

  const subjectInfoBySlug = new Map<string, SubjectCoefficientInfo>();
  const curriculumOrder: string[] = [];
  for (const subj of subjects) {
    subjectInfoBySlug.set(subj.slug, subj);
    curriculumOrder.push(subj.slug);
  }

  const buckets = new Map<
    string,
    { correctCount: number; incorrectCount: number; unansweredCount: number }
  >();
  const appearanceOrder: string[] = [];

  for (const q of questions) {
    const slug =
      typeof q.subject === "string" && q.subject.trim().length > 0
        ? q.subject.trim()
        : "";
    if (!slug) continue;

    let bucket = buckets.get(slug);
    if (!bucket) {
      bucket = { correctCount: 0, incorrectCount: 0, unansweredCount: 0 };
      buckets.set(slug, bucket);
      appearanceOrder.push(slug);
    }

    const { status } = classifyQuestionAnswer(q, selectedAnswers);
    if (status === "correct") {
      bucket.correctCount++;
    } else if (status === "incorrect") {
      bucket.incorrectCount++;
    } else {
      bucket.unansweredCount++;
    }
  }

  const orderedSlugs: string[] = [];
  for (const slug of curriculumOrder) {
    if (buckets.has(slug)) orderedSlugs.push(slug);
  }
  for (const slug of appearanceOrder) {
    if (!orderedSlugs.includes(slug)) orderedSlugs.push(slug);
  }

  const subjectBreakdown: SubjectScoreSummary[] = orderedSlugs.map((slug) => {
    const bucket = buckets.get(slug)!;
    const totalInSubject =
      bucket.correctCount + bucket.incorrectCount + bucket.unansweredCount;
    const info = subjectInfoBySlug.get(slug);
    const coefficient = isValidCoefficient(info?.coefficient)
      ? info.coefficient
      : null;
    const rawPercentage = calculateRawModePercentage(
      bucket.correctCount,
      bucket.incorrectCount,
      totalInSubject,
      mode
    );

    return {
      subject: slug,
      nameFa: info?.nameFa ?? slug,
      coefficient,
      totalQuestions: totalInSubject,
      correctCount: bucket.correctCount,
      incorrectCount: bucket.incorrectCount,
      unansweredCount: bucket.unansweredCount,
      percentage: roundPercentage(rawPercentage),
      rawPercentage,
    };
  });

  const isMultiSubject = subjectBreakdown.length > 1;
  const missingCoefficientSubjects = subjectBreakdown
    .filter((s) => s.coefficient === null)
    .map((s) => s.subject);

  let weightedPercentage: number | null = null;
  let totalCoefficientWeight = 0;
  let weightedSubjectCount = 0;

  if (isMultiSubject) {
    let weightedSum = 0;
    for (const s of subjectBreakdown) {
      if (s.coefficient !== null && s.totalQuestions > 0) {
        weightedSum += s.rawPercentage * s.coefficient;
        totalCoefficientWeight += s.coefficient;
        weightedSubjectCount++;
      }
    }

    if (totalCoefficientWeight > 0 && weightedSubjectCount > 0) {
      weightedPercentage = roundPercentage(weightedSum / totalCoefficientWeight);
    }
  }

  return {
    ...base,
    totalQuestions: questions.length,
    mode,
    isMultiSubject,
    subjectBreakdown,
    weightedPercentage,
    totalCoefficientWeight,
    weightedSubjectCount,
    missingCoefficientSubjects,
  };
}

export function buildReviewQuestionEntries<
  T extends Pick<Question, "id" | "correctIndex">,
>(questions: T[], selectedAnswers: Record<string, number>): ReviewQuestionEntry<T>[] {
  return questions.map((question, originalIndex) => {
    const { selectedIndex, status } = classifyQuestionAnswer(
      question,
      selectedAnswers
    );
    return {
      question,
      originalIndex,
      questionNumber: originalIndex + 1,
      selectedIndex,
      status,
    };
  });
}

export function filterReviewQuestionEntries<
  T extends Pick<Question, "id" | "correctIndex">,
>(
  entries: ReviewQuestionEntry<T>[],
  filter: ReviewFilter
): ReviewQuestionEntry<T>[] {
  if (filter === "all") return entries;
  return entries.filter((entry) => entry.status === filter);
}

export function countReviewEntries<
  T extends Pick<Question, "id" | "correctIndex">,
>(entries: ReviewQuestionEntry<T>[]): ReviewFilterCounts {
  let correct = 0;
  let incorrect = 0;
  let unanswered = 0;

  for (const entry of entries) {
    if (entry.status === "correct") correct++;
    else if (entry.status === "incorrect") incorrect++;
    else unanswered++;
  }

  return {
    all: entries.length,
    correct,
    incorrect,
    unanswered,
  };
}
