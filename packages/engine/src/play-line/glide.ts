import type { Place, Places } from './messages.ts'

/** Over a longer hole nobody glides: they stand, and are elsewhere then. */
const MAX_HOLE_MS = 250
/** Faster than anything on a map walks or is thrown, in px per ms: whoever is that fast was put there. */
const MAX_SPEED = 0.6
/** More states than ever wait. */
const MOST = 100

/**
 * The places of the last moments, and where everybody is between two of them.
 * One that comes late is put in its place, as long as it is not over.
 */
export class Glide {
  private states: Places[] = []

  /** Another scene: nothing of before counts. */
  clear(): void {
    this.states = []
  }

  hear(places: Places): void {
    const after = this.states.findLastIndex(({ number }) => number <= places.number)
    // Said already, or older than what is shown.
    if (this.states[after]?.number === places.number || (after < 0 && this.states.length > 0)) return
    this.states.splice(after + 1, 0, places)
    if (this.states.length > MOST) this.states.shift()
  }

  /** The last word on everybody, which is not in the picture yet. */
  get newest(): Places | null {
    return this.states[this.states.length - 1] ?? null
  }

  /** Where everybody is at `atMs`; empty before the first state. */
  at(atMs: number): readonly Place[] {
    const now = this.states.findLastIndex((state) => state.atMs <= atMs)
    if (now < 0) return []
    this.states.splice(0, now)
    const [from, to] = this.states
    const isHole = atMs - from.atMs > MAX_HOLE_MS
    if (!to || to.jumps !== from.jumps || to.atMs - from.atMs > MAX_HOLE_MS) {
      return isHole ? from.all.map((place) => ({ ...place, walks: false })) : from.all
    }
    const span = Math.max(1, to.atMs - from.atMs)
    const next = new Map(to.all.map((place) => [place.key, place]))
    return from.all.map((place) => between(place, next.get(place.key), (atMs - from.atMs) / span, span))
  }
}

function between(from: Place, to: Place | undefined, share: number, spanMs: number): Place {
  // Whoever sits out goes along unseen, and is beside the others when they are back.
  if (!to || from.restMs > 0 || to.restMs > 0) return from
  const [dx, dy] = [to.x - from.x, to.y - from.y]
  if ((dx === 0 && dy === 0) || Math.hypot(dx, dy) > MAX_SPEED * spanMs) return from
  return { ...from, x: from.x + dx * share, y: from.y + dy * share }
}
