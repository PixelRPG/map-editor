import type { Actor, Entity, Scene } from 'excalibur'
import { EntityStatesComponent } from '../components/entity-states.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { isLiftable } from './action-word.ts'
import type { TileCoord } from './actor-tile.ts'
import { awayTillNextVisit } from './away-things.ts'
import { isOpenWater } from './open-water.ts'

/**
 * What becomes of a thing that is thrown into water: it goes under and is at home again on the next
 * visit, or it swims back to the shore.
 */
export const WATER_ENDS = ['sinks', 'drifts'] as const
export type WaterEnd = (typeof WATER_ENDS)[number]

/** The tile something is thrown at that is not where it lands: that of an enemy, or water. */
export interface ThrowAim extends TileCoord {
  /** It is water, and that becomes of the thing there. */
  readonly into?: WaterEnd
}

export type WaterAim = Required<ThrowAim>

/** So long something that swims stays where it fell, and so long it takes for a tile after that. */
export const BOBS_MS = 400
export const DRIFTS_MS = 260

/** All that something is made of that is there to be seen and carried. */
const PLAIN: ReadonlySet<string> = new Set(['visual', 'collision', 'trigger', 'carriable', 'presence'])

/**
 * Only what has nothing to say and nothing to give goes under. In a game with one map the next visit
 * may never come, so what somebody may still have to read or need comes back.
 */
export function endInWater(thing: Entity): WaterEnd {
  const states = thing.get(EntityStatesComponent)?.states ?? []
  const isPlain = isLiftable(thing) && states.every(({ components }) => components.every(({ type }) => PLAIN.has(type)))
  return isPlain ? 'sinks' : 'drifts'
}

/**
 * What becomes of a thing that comes down at `aim`; `null` = it is no water, or somebody who builds has
 * painted it away meanwhile.
 */
export function endAt(scene: Scene, map: MapResource, aim: ThrowAim | undefined): WaterEnd | null {
  return aim?.into && isOpenWater(scene, map, aim) ? aim.into : null
}

/** So long something that fell on `from` swims till it is at `to`. */
export function driftMs(from: TileCoord, to: TileCoord): number {
  return BOBS_MS + DRIFTS_MS * (Math.abs(from.tileX - to.tileX) + Math.abs(from.tileY - to.tileY))
}

/** `thing` is under water, and at home the next time somebody comes to the map. */
export function sink(scene: Scene, map: MapResource, thing: Actor): void {
  if (awayTillNextVisit(scene, map, thing, 'sank')) scene.world.entityManager.removeEntity(thing)
}
