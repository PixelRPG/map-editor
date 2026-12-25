import { EditorViewModeComponent } from '../components/index.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import type { MapData } from '../types/data/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { isCollisionActive, setCollisionActive } from './collision-mode.ts'
import { applyEditorViewMode } from './editor-view.ts'
import { refreshWallOverlayFor } from './wall-overlay.ts'

/**
 * Change the data of a map in a way its tilemaps cannot follow, like its size,
 * and build them and all things anew from it. `change` sees everything that was
 * painted. The scene stays, and with it the zoom, the selection and the undo.
 */
export function rebuildMap(scene: MapScene, change: (map: MapData) => void): void {
  const { mapResource } = scene
  // At once and before the new ones are built: a big map does not fit twice.
  for (const tileMap of [...mapResource.tileMaps()]) {
    tileMap.kill()
    scene.world.remove(tileMap, false)
  }
  mapResource.rebuildTileMaps(change)
  mapResource.addToScene(scene)
  setCollisionActive(scene, isCollisionActive(scene))
  scene.rebuildThings()
  if (SessionState.get(scene, EditorViewModeComponent)?.dimInactiveLayers) applyEditorViewMode(scene)
  else refreshWallOverlayFor(scene)
}
