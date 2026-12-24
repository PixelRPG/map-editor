import type { Facing } from '../types/data/Facing.ts'

/**
 * Pure helpers for `NpcMovementSystem`: a four-way direction table and the
 * seeded hash that makes a wandering person reproducible.
 *
 * Directions are indices into {@link DIR_DX} / {@link DIR_DY}: 0 up, 1 right,
 * 2 down, 3 left. Plain numbers rather than vectors so a decision allocates
 * nothing.
 */

export const DIR_DX = [0, 1, 0, -1] as const
export const DIR_DY = [-1, 0, 1, 0] as const

/** The index of a facing into {@link DIR_DX} / {@link DIR_DY}. */
export const DIR_OF: Readonly<Record<Facing, number>> = { up: 0, right: 1, down: 2, left: 3 }

/** The facing of a direction index; the other way round from {@link DIR_OF}. */
export const FACING_OF: readonly Facing[] = ['up', 'right', 'down', 'left']

/** FNV-1a over the string's UTF-16 units — a stable seed from a placement id. */
export function hashString(text: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/** The `step`-th value of the stream a seed names; a pure function of both. */
export function mixStep(seed: number, step: number): number {
  let h = (seed ^ Math.imul(step + 1, 0x9e3779b1)) >>> 0
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return (h ^ (h >>> 16)) >>> 0
}

/**
 * The direction that closes the gap `(dx, dy)` along one axis: the longer
 * axis first, the shorter one when `second` is set. `-1` when that axis has
 * nothing left to close.
 */
export function directionToward(dx: number, dy: number, second: boolean): number {
  const horizontalFirst = Math.abs(dx) >= Math.abs(dy)
  const horizontal = second ? !horizontalFirst : horizontalFirst
  if (horizontal) return dx === 0 ? -1 : dx > 0 ? 1 : 3
  return dy === 0 ? -1 : dy > 0 ? 2 : 0
}

/**
 * The open direction that closes `(dx, dy)` from tile `(x, y)`: the longer axis
 * first, then the shorter. `-1` when both are blocked. This is how people walk
 * to a stop, in a run and in what the editor says about it.
 */
export function stepToward(
  dx: number,
  dy: number,
  x: number,
  y: number,
  canEnter: (x: number, y: number) => boolean,
): number {
  for (let second = 0; second < 2; second++) {
    const dir = directionToward(dx, dy, second === 1)
    if (dir >= 0 && canEnter(x + DIR_DX[dir], y + DIR_DY[dir])) return dir
  }
  return -1
}
