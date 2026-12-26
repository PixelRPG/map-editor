import { Actor, type Scene, TileMap } from 'excalibur'
import { ActiveLayerComponent, EditorViewModeComponent, TileTransformComponent } from '../components/index.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { SessionState } from '../utils/session-state.ts'
import { isLayerVisible } from './layer-visibility.ts'
import { refreshAllTileGraphics } from './tile-graphics.manager.ts'
import { refreshWallOverlayFor } from './wall-overlay.ts'

/**
 * Opacity applied to **non-active-layer** sprites + placements
 * while `dimInactiveLayers` is on. Picked low enough that the
 * active layer's content is the clearly dominant signal, but high
 * enough that the user can still read what the dimmed layers
 * contain so they can pick a different active layer.
 */
export const GRID_MODE_DIM_OPACITY = 0.25

/**
 * Apply the current `EditorViewModeComponent` flags to every render
 * surface on the active scene. Called whenever a flag changes or —
 * when `dimInactiveLayers` is on — whenever the active layer
 * changes, so the dimming follows the user's focus.
 *
 * Three passes:
 *
 * 1. **Tilemap rebuild.** Each plane's tilemap rebuilds its tile
 *    graphics through the standard `refreshAllTileGraphics`,
 *    passing an opacity function that dims sprites whose
 *    `layerId` doesn't match the active layer. The clone made
 *    inside `rebuildAllTileGraphics` carries the opacity, so
 *    successive rebuilds don't accumulate.
 *
 * 2. **Placement actor opacity.** Decorations (etc.) spawned by
 *    `ObjectSpawnSystem` set `graphics.opacity` directly —
 *    they're per-instance actors, no clone juggling needed.
 * 3. **Wall hatching.** One overlay actor, reconciled against the
 *    `showWalls` flag; free while the flag is off.
 *
 * Excalibur's debug renderer (grid lines) is toggled on the engine
 * outside this function (see `Engine.setShowGrid`) because the
 * debug config is engine-scoped, not scene-scoped.
 */
export function applyEditorViewMode(scene: MapScene): void {
  const mapResource = scene.mapResource
  if (!mapResource) return
  const opacityFor = layerOpacity(scene)

  // Pass 1: tilemaps. Rebuild every tile on every plane — the
  // opacity provider runs per sprite during the clone step.
  for (const entity of scene.world.entityManager.entities) {
    if (entity instanceof TileMap) {
      refreshAllTileGraphics(entity, mapResource, (ref) => opacityFor(ref.layerId))
    }
  }

  applyThingsView(scene)

  // Pass 3: the wall hatching. Its own actor rather than a per-tile
  // graphic, because what blocks a cell is the union of every plane
  // stacked at it — see `wall-overlay.ts`.
  refreshWallOverlayFor(scene)
}

/** How strongly the editor shows each layer of `scene` now. */
export function layerOpacity(scene: Scene): (layerId: string) => number {
  const dim = SessionState.get(scene, EditorViewModeComponent)?.dimInactiveLayers ?? false
  const activeLayerId = SessionState.get(scene, ActiveLayerComponent)?.layerId ?? null
  return (layerId) => (!dim || activeLayerId === null || layerId === activeLayerId ? 1 : GRID_MODE_DIM_OPACITY)
}

/** Pass 2 of {@link applyEditorViewMode} by itself: whether a thing is seen has nothing to do with the tiles. */
export function applyThingsView(scene: MapScene): void {
  const { mapResource } = scene
  if (!mapResource) return
  const opacityFor = layerOpacity(scene)
  // `GraphicsComponent.opacity` is a
  // simple scalar multiplied into every draw, so flipping it back
  // and forth between toggles is cheap. Visibility combines the
  // global objects toggle with the placement's per-layer flag.
  const objectsVisible = areObjectsVisible(scene)
  for (const entity of scene.world.entityManager.entities) {
    if (!(entity instanceof Actor)) continue
    const transform = entity.get(TileTransformComponent)
    if (!transform) continue
    entity.graphics.opacity = opacityFor(transform.layerId)
    entity.graphics.isVisible = objectsVisible && isLayerVisible(mapResource, transform.layerId)
  }
}

/** Whether object placements are globally visible on this scene (default true). */
export function areObjectsVisible(scene: Scene): boolean {
  return SessionState.get(scene, EditorViewModeComponent)?.objectsVisible ?? true
}
