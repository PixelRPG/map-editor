import { EditorViewModeComponent } from '../components/index.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import type { MapData, ObjectPlacement } from '../types/data/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { isCollisionActive, setCollisionActive } from './collision-mode.ts'
import { applyEditorViewMode } from './editor-view.ts'
import { isWorldAlive } from './runtime-mode.ts'
import { bringInside, thingsFollow } from './thing-in-run.ts'
import { refreshWallOverlayFor } from './wall-overlay.ts'

/**
 * Change the data of a map in a way its tilemaps cannot follow, and build them anew
 * from it. `change` sees everything that was painted. The scene stays, and with it the
 * zoom, the selection and the undo.
 * The things are built anew as well, but not where somebody plays: there only
 * those come and go that the change brought or took.
 */
export function rebuildMap(scene: MapScene, change: (map: MapData) => void): void {
  const { mapResource } = scene
  const before = mapResource.mapData.objectPlacements ?? []
  // At once and before the new ones are built: a big map does not fit twice.
  for (const tileMap of [...mapResource.tileMaps()]) {
    tileMap.kill()
    scene.world.remove(tileMap, false)
  }
  mapResource.rebuildTileMaps(change)
  mapResource.addToScene(scene)
  setCollisionActive(scene, isCollisionActive(scene))
  follow(scene, before)
}

/** Like {@link rebuildMap}, for a change that moves the edges and leaves what stays on the map as it is. */
export function moveMapEdges(scene: MapScene, change: (map: MapData) => void): void {
  const before = scene.mapResource.mapData.objectPlacements ?? []
  scene.mapResource.moveEdges(change)
  follow(scene, before)
}

function follow(scene: MapScene, before: readonly ObjectPlacement[]): void {
  if (isWorldAlive(scene)) {
    thingsFollow(scene, before)
    bringInside(scene)
  } else scene.rebuildThings()
  if (SessionState.get(scene, EditorViewModeComponent)?.dimInactiveLayers) applyEditorViewMode(scene)
  else refreshWallOverlayFor(scene)
}
