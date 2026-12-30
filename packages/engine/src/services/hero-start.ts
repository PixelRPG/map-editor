import { type Entity, Logger, type Scene } from 'excalibur'
import { CollisionComponent } from '../components/collision.component.ts'
import { EntityStatesComponent } from '../components/entity-states.component.ts'
import { HomeTileComponent } from '../components/home-tile.component.ts'
import { MovementComponent } from '../components/movement.component.ts'
import { NpcRouteComponent } from '../components/npc-route.component.ts'
import { SightComponent } from '../components/sight.component.ts'
import { SpawnOverrideComponent } from '../components/spawn-override.component.ts'
import { SpawnPointComponent } from '../components/spawn-point.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import { opensTheWay } from '../entity/opens-the-way.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { Facing } from '../types/data/index.ts'
import { SessionState } from '../utils/session-state.ts'
import type { TileCoord } from './actor-tile.ts'
import { placesBeside } from './hero-places.ts'
import { findPlayerSpawn } from './player-spawn.ts'
import { startTileAmong } from './start-tile.ts'
import { isTileOpen } from './tile-entry.ts'

/** A tile to begin on, and the way to look there. */
export interface HeroStart extends TileCoord {
  readonly facing?: Facing
}

/**
 * Where a hero begins: override → spawn-point → where one comes in
 * through a door → the free tile nearest to the middle ({@link startTileAmong}).
 */
export function heroStart(scene: Scene, mapResource: MapResource, doorsHere: () => readonly TileCoord[]): HeroStart {
  const override = SessionState.get(scene, SpawnOverrideComponent)
  if (override && (!override.onlyIfOpen || isOpen(scene, mapResource, override) || isInGate(scene, override))) {
    return { tileX: override.tileX, tileY: override.tileY, facing: override.facing }
  }
  const playerSpawn = findPlayerSpawn(scene.world)
  if (playerSpawn) {
    const t = playerSpawn.get(TileTransformComponent)
    const s = playerSpawn.get(SpawnPointComponent)
    return { tileX: t?.tileX ?? 0, tileY: t?.tileY ?? 0, facing: s?.facing }
  }
  if (!mapResource.mapData) Logger.getInstance().warn('[PlayerSystem] no spawn point and no map — defaulting to (0, 0)')
  const door = doorsHere().find((arrival) => isOpen(scene, mapResource, arrival))
  if (door) return { tileX: door.tileX, tileY: door.tileY }
  // Where things were placed: somebody may have walked by the time a run begins again.
  const placed = scene.world.queryManager.createQuery([TileTransformComponent]).entities.map((entity) => {
    const at = entity.get(HomeTileComponent) ?? entity.get(TileTransformComponent)
    return { tileX: at?.tileX ?? 0, tileY: at?.tileY ?? 0, sight: entity.get(SightComponent)?.tiles ?? 0 }
  })
  return startTileAmong(mapResource, placed)
}

/**
 * A save from the tile where somebody lives who walks about: they are at home again, so
 * the hero goes to the nearest free tile, and the others keep theirs. Once, before the run
 * begins: from its first frame on that tile is as solid as a wall. A wall, a new thing or
 * somebody who stands still is not walked round, for nobody knows on which side of it the hero was.
 */
export function makeRoomWhereSaved(scene: Scene, mapResource: MapResource): void {
  const saved = SessionState.get(scene, SpawnOverrideComponent)
  if (!saved?.onlyIfOpen || !isTileOpen(mapResource, saved.tileX, saved.tileY, true)) return
  const blockers = blockersOn(scene, saved)
  if (blockers.length === 0 || !blockers.every(walksAbout)) return
  // Where there is no room it is the same tile, and that one is refused.
  const [{ tileX, tileY }] = placesBeside(scene, mapResource, saved, 1, [...saved.others.values()])
  Object.assign(saved, { tileX, tileY })
}

/** Whether somebody leaves their tile by themselves. An enemy says so by what it sees or by its round. */
function walksAbout(entity: Entity): boolean {
  const route = entity.get(NpcRouteComponent)
  const isUnderway = route !== undefined && (route.behavior !== 'still' || route.waypoints.length > 0)
  return entity.has(MovementComponent) && (isUnderway || (entity.get(SightComponent)?.tiles ?? 0) > 0)
}

/** Neither a wall nor taken by a thing that blocks. Its tile turns solid with the first frame of a run only. */
function isOpen(scene: Scene, mapResource: MapResource, { tileX, tileY }: TileCoord): boolean {
  if (!isTileOpen(mapResource, tileX, tileY, true)) return false
  return blockersOn(scene, { tileX, tileY }).length === 0
}

/** Whether nothing but a gate is in the way there: `StateSystem` opens it for whoever stands in it. */
function isInGate(scene: Scene, tile: TileCoord): boolean {
  const blockers = blockersOn(scene, tile)
  return (
    blockers.length > 0 &&
    blockers.every((entity) => {
      const states = entity.get(EntityStatesComponent)
      return !!states && opensTheWay(states.baseComponents, states.states)
    })
  )
}

function blockersOn(scene: Scene, { tileX, tileY }: TileCoord): Entity[] {
  return scene.world.queryManager
    .createQuery([CollisionComponent, TileTransformComponent])
    .entities.filter((entity) => {
      const at = entity.get(TileTransformComponent)
      return at?.tileX === tileX && at.tileY === tileY
    })
}
