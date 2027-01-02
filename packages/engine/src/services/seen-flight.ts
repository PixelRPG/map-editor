import type { Actor } from 'excalibur'
import type { FootPoint } from './actor-tile.ts'
import { setFigureLayer } from './figure-layers.ts'
import { GroundShadowGraphic } from './ground-shadow.ts'
import { inkOf } from './picture-ink.ts'
import { groundOf, type SeenWay } from './seen-way.ts'
import type { IntoWater } from './splashes.ts'
import { FLIES, flownAfter } from './throw-way.ts'

/** A thrown thing goes that much higher than over the head, and hops so high once it is there. */
export const ARC_PX = 8
const BOUNCE_PX = 2
/** So wide its shadow is, as a part of itself. */
const SHADOW_SHARE = 0.8
/** So far from whoever throws one sees it, in px: before that it would lie on them. */
const SHADOW_FROM_PX = 10

/** What a thrown thing has beside its way. */
export interface SeenFlight {
  /** From where its shadow goes. */
  readonly from: FootPoint
  readonly shadow: GroundShadowGraphic
  readonly steps: number
  /** Where its middle goes if it was thrown at an enemy or into water; `null` = to its own tile. */
  readonly to: FootPoint | null
  readonly water: IntoWater | null
}

/** The shadow below `thing` in the air, as wide as what one sees of it. */
export function shadowOf({ graphics: { current, localBounds } }: Actor): GroundShadowGraphic {
  const width = (current ? inkOf(current).width : 1) * localBounds.width
  return new GroundShadowGraphic(width * SHADOW_SHARE)
}

/** How far from `at`, where its tile has it, a thing in the air is to be drawn now. */
export function flightStep({ fromX, fromY, ms, hop, ageMs }: SeenWay, flight: SeenFlight, at: FootPoint): FootPoint {
  const done = ageMs / ms
  const flown = flownAfter(ageMs, flight.steps)
  const left = 1 - flown
  const to = flight.to ?? at
  const bounce = hop > 0 ? Math.sin((Math.PI * (done - FLIES)) / (1 - FLIES)) * BOUNCE_PX : 0
  const up = flown < 1 ? Math.sin(Math.PI * flown) * hop : bounce
  return { x: (to.x - at.x) * flown + (fromX - at.x) * left, y: (to.y - at.y) * flown + (fromY - at.y) * left - up }
}

/** Its shadow goes straight along the ground, whatever the thing does, which is drawn `move` from `at`. */
export function showShadow(thing: Actor, { ageMs }: SeenWay, flight: SeenFlight, at: FootPoint, move: FootPoint): void {
  const { from, shadow, steps } = flight
  const left = 1 - flownAfter(ageMs, steps)
  const to = flight.to ?? at
  const end = { x: to.x, y: groundOf(thing) + to.y - at.y }
  const ground = { x: end.x + (from.x - end.x) * left, y: end.y + (from.y - end.y) * left }
  if (Math.hypot(ground.x - from.x, ground.y - from.y) < SHADOW_FROM_PX) return
  setFigureLayer(thing, 'shadow', {
    picture: shadow,
    at: 'middle',
    x: ground.x - thing.pos.x - move.x,
    y: ground.y - thing.pos.y - move.y,
    isBehind: true,
  })
}
