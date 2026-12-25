/** The words of a label; passed in, so this module stays free of `gettext` (its spec runs on node). */
export interface TimeWords {
  today(clock: string): string
  yesterday(): string
  daysAgo(days: number): string
  lastWeek(): string
  weeksAgo(weeks: number): string
  /** A day long ago, with its year when that is another one. */
  date(day: Date, otherYear: boolean): string
}

const ENGLISH_WORDS: TimeWords = {
  today: (clock) => `today, ${clock}`,
  yesterday: () => 'yesterday',
  daysAgo: (days) => `${days} days ago`,
  lastWeek: () => 'last week',
  weeksAgo: (weeks) => `${weeks} weeks ago`,
  date: (day, otherYear) => wordsForDate(day, otherYear, 'en'),
}

/** "3 October" in the order and the words of `locale`. */
export function wordsForDate(day: Date, otherYear: boolean, locale: string): string {
  return day.toLocaleDateString(locale, { day: 'numeric', month: 'long', ...(otherYear ? { year: 'numeric' } : {}) })
}

/**
 * Human-friendly "when was this last opened" label for recent-project
 * rows ("today, 14:32" · "yesterday" · "3 days ago" · "last week" · a
 * date). Kept free of GTK imports so it is unit-testable on any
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
  if (dayDiff <= 0) return words.today(clockOf(then))
  if (dayDiff === 1) return words.yesterday()
  if (dayDiff < 7) return words.daysAgo(dayDiff)
  if (dayDiff < 14) return words.lastWeek()
  const weeks = Math.floor(dayDiff / 7)
  if (dayDiff < 60) return words.weeksAgo(weeks)
  // Older than that: an absolute date beats fuzzy math.
  return words.date(then, then.getFullYear() !== new Date(nowMs).getFullYear())
}

/** The moment itself, "3 October, 14:32", for telling two games of one name apart. */
export function formatExactTime(thenMs: number, nowMs: number = Date.now(), words: TimeWords = ENGLISH_WORDS): string {
  const then = new Date(thenMs)
  const now = new Date(nowMs)
  if (then.toDateString() === now.toDateString()) return words.today(clockOf(then))
  return `${words.date(then, then.getFullYear() !== now.getFullYear())}, ${clockOf(then)}`
}

function clockOf(time: Date): string {
  return [time.getHours(), time.getMinutes()].map((part) => String(part).padStart(2, '0')).join(':')
}
