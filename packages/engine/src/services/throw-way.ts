import type { Actor, Entity, Scene } from 'excalibur'
import { CarriableComponent } from '../components/carriable.component.ts'
import { CompanionComponent } from '../components/companion.component.ts'
import { ThrowTargetComponent } from '../components/throw-target.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { actorFoot, type FootPoint, type Stance, type TileCoord } from './actor-tile.ts'
import { isHeroOn } from './heroes.ts'
import { driftMs, endInWater, type ThrowAim, type WaterEnd } from './into-water.ts'
import { type GroundFor, placeFor } from './set-down.ts'
import { adjacentTile } from './trigger-at.ts'

/** So many tiles a thing flies at most. */
export const THROW_TILES = 3

/** This much of its time a thrown thing flies, the rest it hops. */
export const FLIES = 0.8

/** An enemy is hit from so far before the middle of a thing to so far behind it, and so far beside its way, in tiles. */
const HIT_ALONG = 0.5
const HIT_BESIDE = 0.7

/** Where a thrown thing lands, and over how many tiles it flies. */
export interface ThrowGoal extends TileCoord {
  readonly steps: number
  /**
   * The tile of an enemy it flies at, or the water it falls into. It lands before that, or beside whoever
   * throws where there is no tile between.
   */
  readonly aim?: ThrowAim
}

/** All one has to know of a throw to see it. */
export type SeenThrow = Pick<ThrowGoal, 'steps' | 'aim'>

/** The same as it is said in `THING_THROWN`, also to other devices. */
export interface ThrowWords {
  readonly steps: number
  readonly aim?: TileCoord
  readonly into?: WaterEnd
}

export function wordsOf({ steps, aim }: SeenThrow): ThrowWords {
  if (!aim) return { steps }
  const { into, ...tile } = aim
  return { steps, aim: tile, ...(into && { into }) }
}

export function throwIn({ steps, aim, into }: ThrowWords): SeenThrow {
  return { steps, ...(aim && { aim: { ...aim, ...(into && { into }) } }) }
}

export interface ThrowWish {
  /** So many tiles at most; absent = {@link THROW_TILES}. */
  readonly most?: number
  /** `false`: it has to come down on dry ground. */
  readonly intoWater?: boolean
}

/** A thing on its way through the air. */
export interface Flight {
  readonly thrownBy: string
  /** Where they stood, and the way they looked. */
  readonly from: Stance
  readonly goal: ThrowGoal
  /** Along the ground, in px of the map. */
  readonly start: FootPoint
  readonly end: FootPoint
}

/** So long a thing is in the air over `steps` tiles. */
export function flightMs(steps: number): number {
  return 120 + 85 * steps
}

/** So long till one that is thrown to `goal` is where it stays; water is no ground to hop on. */
export function landsAfterMs({ steps, aim }: SeenThrow): number {
  return flightMs(steps) * (aim?.into ? FLIES : 1)
}

/** So long till one that ends like that, `null` = on the ground, can be lifted again: nobody does while it swims. */
export function restsAfterMs(goal: ThrowGoal, end: WaterEnd | null): number {
  return landsAfterMs(goal) + (end === 'drifts' && goal.aim ? driftMs(goal.aim, goal) : 0)
}

/** How much of its way over `steps` tiles a thing has behind it, from 0 to 1. */
export function flownAfter(ageMs: number, steps: number): number {
  return Math.min(1, ageMs / flightMs(steps) / FLIES)
}

/**
 * Where the thing of `ground` lands when somebody at `from` throws it now; `null` = there is no room.
 *
 * It flies straight ahead and only over ground one can walk on, past heroes, and ends before the
 * first tile with anything else. So whoever threw it can walk the same way and lift it again.
 * **It flies at an enemy, and still lands before them**: behind one that never goes away nobody gets to it.
 * **It flies into water**, as far as that goes on. Till it is there its tile is the last one before it, too.
 */
export function throwGoal(
  ground: GroundFor,
  from: Stance,
  { most = THROW_TILES, intoWater = true }: ThrowWish = {},
): ThrowGoal | null {
  const { scene, map, thing, isFree, isOpen, isWater } = ground
  const targets = targetsOf(scene, thing).map((target) => tileUnder(map, actorFoot(target)))
  const before = ({ steps, aim }: Required<SeenThrow>) => {
    const lands = goal ?? placeFor(ground, from)
    return lands && { tileX: lands.tileX, tileY: lands.tileY, steps, aim }
  }
  let goal: ThrowGoal | null = null
  let water: Required<SeenThrow> | null = null
  let isOverWater = false
  let at: TileCoord = from
  for (let steps = 1; steps <= most; steps++) {
    at = adjacentTile(at.tileX, at.tileY, from.facing)
    const { tileX, tileY } = at
    const isWet = intoWater && isWater(at)
    // It never comes down behind some water: nobody may get there.
    if (isOverWater && !isWet) break
    isOverWater = isWet
    if (targets.some((tile) => tile.tileX === tileX && tile.tileY === tileY)) return before({ steps, aim: at })
    // Not onto the head of somebody who swims.
    if (isWet) water = isHeroOn(scene, at, []) ? water : { steps, aim: { ...at, into: endInWater(thing) } }
    else if (!isOpen(at)) break
    else if (isFree(at)) goal = { ...at, steps }
  }
  return water ? before(water) : goal
}

/** Whom `thing` meets on its way from one part of its flight to the next, the first of them; `null` = nobody. */
export function whoIsHit(
  scene: Scene,
  map: MapResource,
  thing: Entity,
  { from: { facing }, start, end }: Flight,
  [before, now]: readonly [number, number],
): Actor | null {
  const { tileWidth, tileHeight } = map.mapData
  const isAcross = facing === 'left' || facing === 'right'
  const toward = facing === 'left' || facing === 'up' ? -1 : 1
  const [tileAlong, tileBeside] = isAcross ? [tileWidth, tileHeight] : [tileHeight, tileWidth]
  const along = ({ x, y }: FootPoint) => ((isAcross ? x - start.x : y - start.y) * toward) / tileAlong
  const beside = ({ x, y }: FootPoint) => (isAcross ? y : x) / tileBeside
  const whole = along(end)
  let first: { readonly target: Actor; readonly at: number } | null = null
  for (const target of targetsOf(scene, thing)) {
    const foot = actorFoot(target)
    const at = along(foot)
    // Not one that stands beside whoever throws, or behind them.
    if (at <= 0 || at - HIT_ALONG > whole * now || at + HIT_ALONG < whole * before) continue
    const share = whole > 0 ? Math.min(1, at / whole) : 1
    const way = beside(start) + (beside(end) - beside(start)) * share
    if (Math.abs(beside(foot) - way) > HIT_BESIDE || (first && first.at <= at)) continue
    first = { target, at }
  }
  return first?.target ?? null
}

/** The tile below a point of the map. */
function tileUnder(map: MapResource, { x, y }: FootPoint): TileCoord {
  const { tileWidth, tileHeight } = map.mapData
  return { tileX: Math.floor(x / tileWidth), tileY: Math.floor(y / tileHeight) }
}

/** Whom `thing` can hit: every enemy but one that has become a friend. */
function targetsOf(scene: Scene, thing: Entity): Actor[] {
  if (thing.get(CarriableComponent)?.hit === 'nothing') return []
  const { entities } = scene.world.queryManager.createQuery([ThrowTargetComponent])
  return entities.filter((one) => one.isActive && !one.has(CompanionComponent)) as Actor[]
}
