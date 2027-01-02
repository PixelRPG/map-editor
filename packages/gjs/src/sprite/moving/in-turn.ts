/** What shows for `ms`, and then the next one does. */
export interface ForAWhile {
  readonly ms: number
}

/** No picture goes by faster than an eye can follow. */
const SHORTEST_MS = 40

const lasts = ({ ms }: ForAWhile): number => Math.max(SHORTEST_MS, ms)

/** Which of them is there after `ms`, over and over again, and in how many ms the next one is. `null` for none. */
export function inTurn<One extends ForAWhile>(
  all: readonly One[],
  ms: number,
): { readonly now: One; readonly untilNext: number } | null {
  let left = ms % all.reduce((sum, one) => sum + lasts(one), 0)
  for (const now of all) {
    if (left < lasts(now)) return { now, untilNext: all.length > 1 ? lasts(now) - left : Number.POSITIVE_INFINITY }
    left -= lasts(now)
  }
  return null
}
