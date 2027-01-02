import type { Actor } from 'excalibur'
import type { FootPoint } from './actor-tile.ts'
import { inkOf } from './picture-ink.ts'
import { middleOf } from './placed-picture.ts'

/** So high a thing goes on its way up and down, in px. */
export const HOP_PX = 5

/** A thing on its way from where it was seen last. */
export interface SeenWay {
  readonly fromX: number
  readonly fromY: number
  readonly ms: number
  readonly hop: number
  ageMs: number
  /** Where its middle was drawn last. */
  seen: FootPoint
}

export function wayFrom({ x, y }: FootPoint, ms: number, hop: number): SeenWay {
  return { fromX: x, fromY: y, ms, hop, ageMs: 0, seen: { x, y } }
}

/** How far from its end a thing is to be drawn now, and how much of its way is left, from 1 to 0. */
export function stepOf(way: SeenWay, end: FootPoint): { readonly left: number; readonly move: FootPoint } {
  const { fromX, fromY, ageMs, ms, hop } = way
  const done = Math.min(1, ageMs / ms)
  // Slower toward its end.
  const left = (1 - done) ** 2
  const up = Math.sin(Math.PI * done) * hop
  return { left, move: { x: (fromX - end.x) * left, y: (fromY - end.y) * left - up } }
}

/** Where the middle of `thing` is when its lower edge is at a point. */
export function standingOn(thing: Actor, { x, y }: FootPoint): FootPoint {
  return { x, y: y - (groundOf(thing) + 1 - middleOf(thing).y) }
}

/** How far down the picture of a thing that stands goes: there its shadow is. */
export function groundOf({ pos, graphics }: Actor): number {
  const { current, localBounds } = graphics
  const ink = current ? inkOf(current) : { y: 0, height: 1 }
  return pos.y + localBounds.top + (ink.y + ink.height) * localBounds.height - 1
}
