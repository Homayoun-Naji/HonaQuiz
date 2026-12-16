export type ZwnjMode = "space" | "strip";

export interface DualNormalizedText {
  spaced: string;
  joined: string;
}

export interface ParsedSearchQuery {
  raw: string;
  spacedPhrase: string;
  joinedPhrase: string;
  spacedTokens: string[];
  joinedTokens: string[];
}

const PERSIAN_DIGITS_MAP: Record<string, string> = {
  "۰": "0",
  "۱": "1",
  "۲": "2",
  "۳": "3",
  "۴": "4",
  "۵": "5",
  "۶": "6",
  "۷": "7",
  "۸": "8",
  "۹": "9",
  "٠": "0",
  "١": "1",
  "٢": "2",
  "٣": "3",
  "٤": "4",
  "٥": "5",
  "٦": "6",
  "٧": "7",
  "٨": "8",
  "٩": "9",
};

const CHAR_NORMALIZATION_MAP: Record<string, string> = {
  // Arabic / regional Yeh variants -> Persian Yeh
  "\u064A": "\u06CC", // ي -> ی
  "\u0649": "\u06CC", // ى -> ی
  "\u0626": "\u06CC", // ئ -> ی
  "\u06CD": "\u06CC", // ۍ -> ی
  "\u06D0": "\u06CC", // ې -> ی
  "\u06CE": "\u06CC", // ێ -> ی
  "\u06D2": "\u06CC", // ے -> ی
  // Arabic / regional Kaf variants -> Persian Kaf
  "\u0643": "\u06A9", // ك -> ک
  "\u06AA": "\u06A9", // ڪ -> ک
  "\u06AB": "\u06A9", // ګ -> ک
  "\u06AD": "\u06A9", // ڭ -> ک
  // Alef variants -> bare Alef
  "\u0623": "\u0627", // أ -> ا
  "\u0625": "\u0627", // إ -> ا
  "\u0622": "\u0627", // آ -> ا
  "\u0671": "\u0627", // ٱ -> ا
  "\u0672": "\u0627", // ٲ -> ا
  "\u0673": "\u0627", // ٳ -> ا
  // Waw with hamza -> Waw
  "\u0624": "\u0648", // ؤ -> و
  // Teh Marbuta & Heh variants -> Heh
  "\u0629": "\u0647", // ة -> ه
  "\u06C0": "\u0647", // ۀ -> ه
  "\u06BE": "\u0647", // ھ -> ه
  ...PERSIAN_DIGITS_MAP,
};

// Arabic diacritics, harakat, Quranic marks, superscript alef, combining marks
const ARABIC_DIACRITICS_REGEX =
  /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E8\u06EA-\u06ED\u0300-\u036F]/g;

// Tatweel (kashida) and invisible control chars except ZWNJ
const TATWEEL_AND_INVISIBLE_REGEX =
  /[\u0640\u200B\u200D\u200E\u200F\uFEFF\u00AD]/g;

// Non-standard whitespace (NBSP, thin spaces, etc.)
const SPECIAL_WHITESPACE_REGEX = /[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g;

// Common Persian, Arabic, Latin, and math punctuation/separators
const PUNCTUATION_REGEX =
  /[.,،؛؟!«»"'’‘“”()\[\]{}\-–—:/\\|*+~=<>`~@#$%^&?٫٬ـ…·•]+/g;

const LETTER_AND_DIGIT_VARIANTS_REGEX =
  /[\u064A\u0649\u0626\u06CD\u06D0\u06CE\u06D2\u0643\u06AA\u06AB\u06AD\u0623\u0625\u0622\u0671\u0672\u0673\u0624\u0629\u06C0\u06BE\u06F0-\u06F9\u0660-\u0669]/g;

/**
 * Normalizes Persian, Arabic, and mixed-digit text for consistent search matching
 * without altering the stored display text.
 */
export function normalizePersianSearchText(
  input: string,
  options?: { zwnjMode?: ZwnjMode }
): string {
  if (!input) return "";

  const zwnjReplacement = options?.zwnjMode === "strip" ? "" : " ";

  return input
    .normalize("NFKC")
    .replace(ARABIC_DIACRITICS_REGEX, "")
    .replace(TATWEEL_AND_INVISIBLE_REGEX, "")
    .replace(/\u200C/g, zwnjReplacement)
    .replace(SPECIAL_WHITESPACE_REGEX, " ")
    .replace(
      LETTER_AND_DIGIT_VARIANTS_REGEX,
      (ch) => CHAR_NORMALIZATION_MAP[ch] ?? ch
    )
    .replace(PUNCTUATION_REGEX, " ")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeDigitsToAscii(input: string): string {
  if (!input) return "";
  return input.replace(/[۰-۹٠-٩]/g, (ch) => PERSIAN_DIGITS_MAP[ch] ?? ch);
}

export function buildDualSearchForms(input: string): DualNormalizedText {
  return {
    spaced: normalizePersianSearchText(input, { zwnjMode: "space" }),
    joined: normalizePersianSearchText(input, { zwnjMode: "strip" }),
  };
}

function splitTokens(normalized: string): string[] {
  if (!normalized) return [];
  const unique = new Set<string>();
  for (const token of normalized.split(" ")) {
    if (token) unique.add(token);
  }
  return Array.from(unique);
}

export function parseSearchQuery(query: string): ParsedSearchQuery {
  const { spaced, joined } = buildDualSearchForms(query);
  return {
    raw: query,
    spacedPhrase: spaced,
    joinedPhrase: joined,
    spacedTokens: splitTokens(spaced),
    joinedTokens: splitTokens(joined),
  };
}

function allTokensMatch(
  tokens: readonly string[],
  target: DualNormalizedText
): boolean {
  if (tokens.length === 0) return true;
  for (const token of tokens) {
    if (!target.spaced.includes(token) && !target.joined.includes(token)) {
      return false;
    }
  }
  return true;
}

export function matchesDualSearchQuery(
  target: DualNormalizedText,
  parsed: ParsedSearchQuery
): boolean {
  if (parsed.spacedTokens.length === 0 && parsed.joinedTokens.length === 0) {
    return true;
  }
  return (
    allTokensMatch(parsed.spacedTokens, target) ||
    allTokensMatch(parsed.joinedTokens, target)
  );
}

export function matchesExactNormalizedValue(
  candidate: string,
  filterValue: string
): boolean {
  const a = buildDualSearchForms(candidate);
  const b = buildDualSearchForms(filterValue);
  if (!b.spaced && !b.joined) return true;
  return a.spaced === b.spaced || a.joined === b.joined;
}

export function containsNormalizedPhrase(
  target: DualNormalizedText,
  parsed: ParsedSearchQuery
): boolean {
  if (!parsed.spacedPhrase && !parsed.joinedPhrase) return false;
  return (
    (parsed.spacedPhrase.length > 0 &&
      (target.spaced.includes(parsed.spacedPhrase) ||
        target.joined.includes(parsed.spacedPhrase))) ||
    (parsed.joinedPhrase.length > 0 &&
      (target.spaced.includes(parsed.joinedPhrase) ||
        target.joined.includes(parsed.joinedPhrase)))
  );
}

/**
 * Official Konkur JSON files store per-question labels like "سوال ۱۷۲ کنکور ۱۴۰۰"
 * in `chapter`. We exclude those per-question strings from the Chapter filter
 * dropdown so students see actual textbook chapters/lessons.
 */
export function isPerQuestionOfficialChapter(chapter: string): boolean {
  const normalized = normalizePersianSearchText(chapter);
  return /^سوال\s+\d+\s+کنکور/.test(normalized);
}
