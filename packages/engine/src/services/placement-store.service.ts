import { PendingPlacementMoveComponent, SelectedPlacementsComponent } from '../components/index.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import type { MapData, ObjectPlacement } from '../types/data/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { placementById } from './map-lookup.ts'
import { isInBounds, nearestInBounds } from './map-bounds.ts'
import { isWorldAlive } from './runtime-mode.ts'
import { comeInRun, leaveInRun, renewInRun } from './thing-in-run.ts'

/**
 * The one writer for `MapData.objectPlacements` + the live placement
 * actors. Data and scene have to move together: a placement in the
 * array without an actor is invisible until the next reload, an actor
 * without an array entry vanishes on save. Both verbs are used by the
 * object commands (place / remove one) and by the layer-content
 * commands (duplicate / remove a layer carries every placement on it),
 * so they live here rather than privately inside one command file.
 *
 * Keyed by `ObjectPlacement.id` throughout — never an Excalibur runtime
 * `Entity.id` (AGENTS.md [Transport-ready primitives] rule 1).
 */

/** Add the placement to data + scene, replacing one with the same id. */
export function attachPlacement(scene: MapScene, placement: ObjectPlacement): void {
  const mapData = scene.mapResource.mapData
  if (!mapData) return
  mapData.objectPlacements ??= []
  const list = mapData.objectPlacements
  const placed = onMap(mapData, placement)
  const idx = list.findIndex((p) => p.id === placement.id)
  const before = idx >= 0 ? list[idx] : undefined
  if (idx >= 0) list[idx] = placed
  else list.push(placed)
  // Somebody plays with it right now: the edit must not take it out of their hands.
  if (isWorldAlive(scene)) {
    if (before) renewInRun(scene, before, placed)
    else comeInRun(scene, placed)
    return
  }
  scene.despawnPlacement(placement.id) // avoid a duplicate if one already exists
  scene.spawnPlacement(placed)
}

/** An edit can be older than a cut of the map. Its thing goes to the nearest cell, or nobody could reach it. */
function onMap(map: MapData, placement: ObjectPlacement): ObjectPlacement {
  if (isInBounds(map, placement.tileX, placement.tileY)) return placement
  const { x, y } = nearestInBounds(map, placement.tileX, placement.tileY)
  return { ...placement, tileX: x, tileY: y }
}

/**
 * Remove the placement (by id) from data + scene, and let go of it: every way
 * of deleting ends here (own, undo, a peer's, with its layer).
 * `attachPlacement` replaces through `despawnPlacement`, so an edit keeps it.
 */
export function detachPlacement(scene: MapScene, placementId: string): void {
  const mapData = scene.mapResource.mapData
  const home = placementById(mapData, placementId)
  if (mapData?.objectPlacements) {
    mapData.objectPlacements = mapData.objectPlacements.filter((p) => p.id !== placementId)
  }
  if (!isWorldAlive(scene)) scene.despawnPlacement(placementId)
  else if (home) leaveInRun(scene, home)
  forgetPlacement(scene, placementId)
}

/** Selection and an armed move are this screen's, not the command's, so an undo does not bring them back. */
export function forgetPlacement(scene: MapScene, placementId: string): void {
  if (SessionState.get(scene, PendingPlacementMoveComponent)?.placementId === placementId) {
    SessionState.unset(scene, PendingPlacementMoveComponent)
  }
  const selected = SessionState.get(scene, SelectedPlacementsComponent)?.placementIds
  if (!selected?.includes(placementId)) return
  const rest = selected.filter((id) => id !== placementId)
  if (rest.length === 0) SessionState.unset(scene, SelectedPlacementsComponent)
  else SessionState.set(scene, new SelectedPlacementsComponent(rest))
}
