/** The words of a label; passed in, so this module stays free of `gettext` (its spec runs on node). */
export interface TimeWords {
  today(clock: string): string
  yesterday(): string
  daysAgo(days: number): string
  lastWeek(): string
  weeksAgo(weeks: number): string
}

const ENGLISH_WORDS: TimeWords = {
  today: (clock) => `today, ${clock}`,
  yesterday: () => 'yesterday',
  daysAgo: (days) => `${days} days ago`,
  lastWeek: () => 'last week',
  weeksAgo: (weeks) => `${weeks} weeks ago`,
}

/**
 * Human-friendly "when was this last opened" label for recent-project
 * rows ("today, 14:32" · "yesterday" · "3 days ago" · "last week" · a
 * plain date). Kept free of GTK imports so it is unit-testable on any
 * runtime; `nowMs` is injectable for deterministic tests.
 */
export function formatRelativeTime(
  thenMs: number,
  nowMs: number = Date.now(),
  words: TimeWords = ENGLISH_WORDS,
): string {
  const then = new Date(thenMs)
  const startOfDay = (ms: number) => {
    const d = new Date(ms)
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  }
  const dayDiff = Math.round((startOfDay(nowMs) - startOfDay(thenMs)) / 86_400_000)

  // Same calendar day — or a future timestamp from clock skew, which we
  // deliberately show as "today" rather than something nonsensical.
  if (dayDiff <= 0) {
    const hh = String(then.getHours()).padStart(2, '0')
    const mm = String(then.getMinutes()).padStart(2, '0')
    return words.today(`${hh}:${mm}`)
  }
  if (dayDiff === 1) return words.yesterday()
  if (dayDiff < 7) return words.daysAgo(dayDiff)
  if (dayDiff < 14) return words.lastWeek()
  const weeks = Math.floor(dayDiff / 7)
  if (dayDiff < 60) return words.weeksAgo(weeks)
  // Older than that: an absolute date beats fuzzy math.
  return then.toISOString().slice(0, 10)
}
