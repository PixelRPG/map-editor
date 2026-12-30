import type { Actor, Scene } from 'excalibur'
import { MoveRouteComponent } from '../components/move-route.component.ts'
import { PlayerActorComponent } from '../components/player-actor.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { Facing } from '../types/data/Facing.ts'
import type { MoveStep } from '../types/data/move-route.ts'
import { actorFootOffset, actorTile, type TileCoord } from './actor-tile.ts'
import { filmedMap } from './group-film.ts'
import { wayAside } from './hero-places.ts'
import { standingHeroes } from './heroes.ts'
import { startMoveRoute } from './move-route.ts'
import { traceWalk } from './move-route-path.ts'

/**
 * Let `hero` step aside for `walker`, whom a scene leads over their tile: onto the
 * nearest free one that is not on that way, where they look as they looked. Free means
 * what it does for whoever arrives (`services/hero-places.ts`): no wall, no water, nothing
 * that goes off, and in the one picture all share. Where there is none they stay.
 */
export function makeRoom(scene: Scene, map: MapResource, hero: Actor, walker: MoveRouteComponent, dir: Facing): void {
  const others = standingHeroes(scene).filter((other) => other !== hero)
  const at = { ...heroTile(hero, map), facing: dir }
  const taken = others.map((other) => endOf(other, map))
  const way = wayAside(scene, map, hero, at, restOf(walker), taken)
  if (!way) return
  const steps = way.map((side): MoveStep => ({ kind: 'walk', dir: side, tiles: 1 }))
  const facing = hero.get(PlayerActorComponent)?.facing
  startMoveRoute(scene, hero, facing ? [...steps, { kind: 'face', dir: facing }] : steps)
}

export function heroTile(hero: Actor, { mapData }: MapResource): TileCoord {
  const { tile } = filmedMap(mapData)
  return actorTile(hero.pos.x, hero.pos.y, actorFootOffset(hero), tile.width, tile.height)
}

/** Where a hero is, or will be when the walk they are on is over. */
function endOf(hero: Actor, map: MapResource): TileCoord {
  const route = hero.get(MoveRouteComponent)
  return route ? (restOf(route).at(-1) ?? route) : heroTile(hero, map)
}

/** The tiles `route` still goes over if nothing stops it, the one it is on or walks to first. */
export function restOf({ tileX, tileY, steps, stepIndex, tilesLeft }: MoveRouteComponent): TileCoord[] {
  const [now, ...later] = steps.slice(stepIndex)
  const left = now?.kind === 'walk' && tilesLeft > 0 ? [{ ...now, tiles: tilesLeft }, ...later] : steps.slice(stepIndex)
  return traceWalk({ tileX, tileY }, left, () => true, 0).tiles
}
