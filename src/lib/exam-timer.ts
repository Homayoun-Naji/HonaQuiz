import type { MonotonicClockAnchor } from "@/types/quiz";

/**
 * Browser-only exam countdown timer utilities.
 *
 * Source of truth:
 * - Remaining time is always computed from the persisted absolute deadline
 *   (`expiresAtMs`) rather than a decrementing React counter.
 * - While a page is open, an in-memory monotonic `performance.now()` anchor
 *   prevents backward system-clock changes from extending remaining time.
 * - Across page reloads/tab closes, a persisted `lastSeenAtMs` watermark
 *   prevents backward wall-clock rollbacks from regaining already-elapsed time
 *   prior to `lastSeenAtMs`.
 *
 * Remaining browser-only limitations (explicitly documented, not hidden):
 * 1. Without a server clock, a browser-only timer cannot detect if the user
 *    sets the device clock backward while the browser is completely closed
 *    (beyond clamping against `lastSeenAtMs` and `durationSeconds`).
 * 2. Setting the device clock forward past `expiresAtMs` will cause the client
 *    to treat the deadline as expired.
 * 3. A user with local DevTools/storage access can modify `localStorage` entries.
 */

const CLOCK_SKEW_TOLERANCE_MS = 2000;

export function getSafePerfNowMs(): number {
  if (typeof performance !== "undefined" && typeof performance.now === "function") {
    return performance.now();
  }
  return 0;
}

export function createClockAnchor(
  nowWallMs = Date.now(),
  nowPerfMs = getSafePerfNowMs()
): MonotonicClockAnchor {
  return {
    wallMs: nowWallMs,
    perfMs: nowPerfMs,
  };
}

export interface EffectiveClockEvaluation {
  effectiveNowMs: number;
  clockAdjustedBackward: boolean;
}

/**
 * Computes a monotonic-guarded current timestamp in milliseconds.
 * Never moves backward below either the persisted `lastSeenAtMs` watermark
 * or the in-memory `performance.now()` projection while the page stays open.
 */
export function evaluateEffectiveNowMs({
  nowWallMs = Date.now(),
  nowPerfMs = getSafePerfNowMs(),
  anchor,
  lastSeenAtMs,
}: {
  nowWallMs?: number;
  nowPerfMs?: number;
  anchor: MonotonicClockAnchor;
  lastSeenAtMs: number;
}): EffectiveClockEvaluation {
  const perfElapsedMs = Math.max(0, nowPerfMs - anchor.perfMs);
  const perfProjectedNowMs = anchor.wallMs + perfElapsedMs;

  const backwardFromWatermark = nowWallMs < lastSeenAtMs - CLOCK_SKEW_TOLERANCE_MS;
  const backwardFromPerf = nowWallMs < perfProjectedNowMs - CLOCK_SKEW_TOLERANCE_MS;

  return {
    effectiveNowMs: Math.max(nowWallMs, perfProjectedNowMs, lastSeenAtMs),
    clockAdjustedBackward: backwardFromWatermark || backwardFromPerf,
  };
}

export interface RemainingExamTiming {
  remainingMs: number;
  remainingSeconds: number;
  isExpired: boolean;
  elapsedSeconds: number;
}

/**
 * Calculates remaining duration strictly from the stored absolute deadline
 * (`expiresAtMs`) and current effective timestamp, clamped to `[0, durationSeconds * 1000]`.
 */
export function computeRemainingExamTiming({
  startedAtMs,
  expiresAtMs,
  durationSeconds,
  effectiveNowMs,
}: {
  startedAtMs: number;
  expiresAtMs: number;
  durationSeconds: number;
  effectiveNowMs: number;
}): RemainingExamTiming {
  const maxDurationMs = Math.max(0, durationSeconds * 1000);
  const rawRemainingMs = expiresAtMs - effectiveNowMs;

  if (rawRemainingMs <= 0) {
    return {
      remainingMs: 0,
      remainingSeconds: 0,
      isExpired: true,
      elapsedSeconds: Math.max(0, Math.round(durationSeconds)),
    };
  }

  const clampedRemainingMs = Math.min(maxDurationMs, rawRemainingMs);
  const remainingSeconds = Math.max(0, Math.ceil(clampedRemainingMs / 1000));
  const rawElapsedMs = Math.max(0, effectiveNowMs - startedAtMs);
  const elapsedSeconds = Math.min(
    durationSeconds,
    Math.max(0, Math.round(rawElapsedMs / 1000))
  );

  return {
    remainingMs: clampedRemainingMs,
    remainingSeconds,
    isExpired: false,
    elapsedSeconds,
  };
}
