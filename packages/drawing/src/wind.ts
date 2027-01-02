import { stepsOf, type MovingStep } from './movement.ts'

/**
 * A gust comes from below and goes up: the leaves lift, the stem gives way, the head follows and leans out. There it
 * stays for a moment, comes back slowly and goes a little to the other side. These are the pictures of it.
 */
export const GUST = ['lifts', 'bows', 'leans', 'furthest', 'turns', 'back', 'other', 'fades'] as const
export type Beat = (typeof GUST)[number]

const CALM = 13
const LONG: ReadonlySet<Beat> = new Set<Beat>(['furthest', 'turns', 'other'])

/** Still for a while, then the gust. All equally long, so that the wind goes over a meadow evenly. */
export const GUST_STEPS: readonly MovingStep[] = stepsOf(
  ...Array.from({ length: CALM }, () => [0, 1] as const),
  ...GUST.flatMap((beat, at) => Array.from({ length: LONG.has(beat) ? 2 : 1 }, () => [at + 1, 1] as const)),
)

/** What one wants to see of a flower at a beat. A share of the stem is counted from the head. */
export interface FlowerPose {
  readonly head: { readonly x: number; readonly y: number }
  /** The part of the stem that gives way, and where to. */
  readonly stem: { readonly from: number; readonly to: number; readonly x: number }
  /** How far the lowest leaf goes up or down by itself, and the one above it; then in turns. */
  readonly leaves: readonly [number, number]
}

const upTo = (to: number, x: number) => ({ from: 0, to, x })

export const FLOWER: Readonly<Record<Beat, FlowerPose>> = {
  lifts: { head: { x: 0, y: 0 }, stem: upTo(0, 0), leaves: [-1, 0] },
  bows: { head: { x: 0, y: -1 }, stem: { from: 1 / 8, to: 1 / 2, x: 1 }, leaves: [-1, 0] },
  leans: { head: { x: 1, y: 0 }, stem: upTo(1 / 2, 1), leaves: [0, -1] },
  furthest: { head: { x: 1, y: 1 }, stem: upTo(3 / 4, 1), leaves: [0, -1] },
  turns: { head: { x: 1, y: 0 }, stem: upTo(1 / 2, 1), leaves: [1, 0] },
  back: { head: { x: 0, y: 0 }, stem: upTo(0, 0), leaves: [0, 1] },
  other: { head: { x: -1, y: 0 }, stem: upTo(1 / 2, -1), leaves: [0, 0] },
  fades: { head: { x: -1, y: 0 }, stem: upTo(3 / 16, -1), leaves: [0, 0] },
}

const still = { from: 0, to: 0, x: 0 }
const nods = (y: number, lowest: number, next: number): FlowerPose => ({
  head: { x: 0, y },
  stem: still,
  leaves: [lowest, next],
})

/** The same for a head as wide as its picture, which has no room beside it. */
export const NODDING: Readonly<Record<Beat, FlowerPose>> = {
  lifts: nods(0, -1, 0),
  bows: nods(0, -1, -1),
  leans: nods(1, 0, -1),
  furthest: nods(1, 0, -1),
  turns: nods(1, 0, 1),
  back: nods(0, 1, 1),
  other: nods(0, 1, 0),
  fades: nods(0, 0, 0),
}

/** Where a blade goes, and how much of it, counted from its tip. Two beside each other do not do it in one beat. */
export const BLADES: readonly Readonly<Record<Beat, { readonly x: number; readonly share: number }>>[] = [
  {
    lifts: { x: 0, share: 0 },
    bows: { x: 1, share: 1 / 2 },
    leans: { x: 1, share: 1 },
    furthest: { x: 1, share: 1 },
    turns: { x: 1, share: 1 / 2 },
    back: { x: 0, share: 0 },
    other: { x: -1, share: 1 / 2 },
    fades: { x: 0, share: 0 },
  },
  {
    lifts: { x: 0, share: 0 },
    bows: { x: 0, share: 0 },
    leans: { x: 1, share: 1 / 2 },
    furthest: { x: 1, share: 1 },
    turns: { x: 1, share: 1 },
    back: { x: 1, share: 1 / 2 },
    other: { x: 0, share: 0 },
    fades: { x: -1, share: 1 / 2 },
  },
]
