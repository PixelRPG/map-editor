import type { Facing } from '../types/data/index.ts'

/** How long the body draws back, and how long it then takes to be out there, in ms. Short, for the hit counts with the press. */
const BACK_MS = 45
const PUSH_MS = 45
/** Of a quick swing no more than this for each of the two. */
const SHARE = 0.2
/** So far through its time it stays out there; the rest is the way back. */
const STAYS_UNTIL = 0.55
/** How far it draws back, of the way it goes ahead. */
const BACK = -0.4

/** How long whoever hits draws back, in a hit that takes `lastsMs`. The streak begins after it. */
export function drawnBackMs(lastsMs: number): number {
  return Math.min(BACK_MS, lastsMs * SHARE)
}

/**
 * How far ahead the picture of whoever hits is, `ageMs` into a hit that takes
 * `lastsMs`: -0.4 drawn back, 1 out there, 0 where they stand.
 */
export function hitStep(ageMs: number, lastsMs: number): number {
  const back = drawnBackMs(lastsMs)
  const out = back + Math.min(PUSH_MS, lastsMs * SHARE)
  const until = lastsMs * STAYS_UNTIL
  if (ageMs <= 0 || ageMs >= lastsMs) return 0
  if (ageMs < back) return (BACK * ageMs) / back
  if (ageMs < out) return BACK + ((1 - BACK) * (ageMs - back)) / (out - back)
  return ageMs <= until ? 1 : (lastsMs - ageMs) / (lastsMs - until)
}

/** The hand of whoever strikes: where the middle of the thing in it is, from the middle of the body, and how it is turned. */
export interface HandAt {
  readonly x: number
  readonly y: number
  /** In radians, clockwise. */
  readonly turn: number
  /** Drawn the other way round, as everything to the left is as to the right in a mirror. */
  readonly isMirrored: boolean
}

/** From behind the shoulder to past the front, in degrees around the way they look. */
const SWEEP = { from: -100, to: 35 }
/**
 * How a thing without a far end, as a can, tips meanwhile, from the way it is drawn. It stands upright
 * on its picture: so it is turned over for a hit downwards, off the face, and else not to where they look.
 */
const TIP = { from: -30, to: 65 }
/** How far the hand is from the body, in shares of a tile. */
const ARM = 0.7
const TURN: Readonly<Record<Facing, number>> = { right: 0, down: 90, left: 180, up: 270 }
const radians = (degrees: number) => (degrees * Math.PI) / 180

/**
 * Where the hand is when the body is `step` ahead ({@link hitStep}); on the way back (`isOver`) it stays
 * where the swing ended. `farEnd` is where a long thing points on its picture (`farEndOf`): it is turned
 * so that this end points away from the body all along the sweep.
 */
export function handAt(
  facing: Facing,
  { step, isOver }: { readonly step: number; readonly isOver: boolean },
  tile: number,
  farEnd: number | null,
): HandAt {
  const through = isOver ? 1 : Math.max(0, (step - BACK) / (1 - BACK))
  const swept = SWEEP.from + (SWEEP.to - SWEEP.from) * through
  const isMirrored = facing === 'left'
  const angle = (isMirrored ? 0 : TURN[facing]) + swept
  const side = isMirrored ? -1 : 1
  const tip = TIP.from + (TIP.to - TIP.from) * through + (facing === 'down' ? 180 : 0)
  return {
    x: Math.round(Math.cos(radians(angle)) * ARM * tile) * side,
    y: Math.round(Math.sin(radians(angle)) * ARM * tile),
    turn: (farEnd === null ? radians(tip) : radians(angle) - farEnd) * side,
    isMirrored,
  }
}
