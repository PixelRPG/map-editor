import type { Entity, Scene } from 'excalibur'
import { type AwayThing, AwayThingsComponent } from '../components/away-things.component.ts'
import { GameSaveStateComponent } from '../components/game-save-state.component.ts'
import { PlacementIdComponent } from '../components/placement-id.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { SessionState } from '../utils/session-state.ts'
import { placementById } from './map-lookup.ts'
import { isLeftOn, rememberTile } from './moved-things.ts'

/**
 * `thing` is gone for the rest of this visit, and at home the next time somebody comes to the map.
 * Where somebody has left another thing on its tile at home, it comes back where it is now. Whoever
 * asks for it takes the body away. Answers where it is, `null` = it is no thing of this map, and stays.
 */
export function awayTillNextVisit(
  scene: Scene,
  map: MapResource,
  thing: Entity,
  how: AwayThing['how'],
): TileTransformComponent | null {
  const at = thing.get(TileTransformComponent)
  const placementId = thing.get(PlacementIdComponent)?.id
  const home = placementById(map.mapData, placementId)
  if (!at || !placementId || !home) return null
  const before = SessionState.get(scene, AwayThingsComponent)?.things ?? []
  SessionState.set(scene, new AwayThingsComponent([...before, { placementId, how }]))
  const world = SessionState.get(scene, GameSaveStateComponent)?.world
  rememberTile(scene, map, placementId, isLeftOn(map.mapData, home, placementId, world) ? at : home)
  return at
}

/** What became of `placementId`, which comes back with the next visit only; `null` = nothing, it is no such thing. */
export function howAway(scene: Scene, placementId: string): AwayThing['how'] | null {
  const things = SessionState.get(scene, AwayThingsComponent)?.things ?? []
  return things.find((one) => one.placementId === placementId)?.how ?? null
}
