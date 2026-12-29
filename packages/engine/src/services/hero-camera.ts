import { type Actor, Logger, type Scene, vec } from 'excalibur'
import { CameraFocusComponent } from '../components/camera-focus.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { type PlayCameraMap, PlayCameraStrategy } from '../runtime/play-camera.strategy.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import { clampCameraFocus, type MapArea } from '../utils/play-camera.ts'
import { SessionState } from '../utils/session-state.ts'
import { boundsOf, mapPixelRect } from './map-bounds.ts'
import { type PlayView, readPlayView } from './play-camera.ts'
import { scenePicture } from './scene-ui.ts'

/**
 * Hand the camera to the run: {@link PlayCameraStrategy} follows
 * `hero` and never shows the void around the map.
 *
 * The explicit `camera.pos` write is the other half: strategies only run
 * on the camera's next update, so without it the first frame of a run is
 * drawn wherever the editor happened to have scrolled to.
 */
export function takeCamera(scene: Scene, hero: Actor, mapResource: MapResource, reducedMotion: () => boolean): void {
  try {
    const map = filmedMap(mapResource)
    scene.camera.addStrategy(new PlayCameraStrategy(hero, scene, map, reducedMotion))
    const view = readPlayView(scene, scene.engine, { width: 0, height: 0, offsetX: 0, offsetY: 0 })
    showHero(scene, hero, map.area, view)
  } catch (err) {
    Logger.getInstance().warn('[PlayerSystem] taking the camera failed:', err)
  }
}

/**
 * Give the camera back to the editor. Back on the map the run began on,
 * `CameraControlSystem` did it already. On any other it stays where the run left it, so
 * a run stopped in the middle of a scene first returns to the hero —
 * nothing would bring it back afterwards. So does one in a fixed picture,
 * whose middle need not be the middle of the editor's view.
 */
export function giveCameraBack(scene: Scene, hero: Actor, mapResource: MapResource): void {
  scene.camera.clearAllStrategies()
  if (!SessionState.get(scene, CameraFocusComponent) && !scenePicture(scene)) return
  SessionState.unset(scene, CameraFocusComponent)
  const { drawWidth: width, drawHeight: height } = scene.engine
  showHero(scene, hero, filmedMap(mapResource).area, { width, height, offsetX: 0, offsetY: 0 })
}

/** Put the camera where the follow would have it, at once. */
function showHero(scene: Scene, hero: Actor, map: MapArea, view: PlayView): void {
  const focus = clampCameraFocus({ x: hero.pos.x, y: hero.pos.y }, map, view)
  scene.camera.pos = vec(focus.x + view.offsetX, focus.y + view.offsetY)
}

/** This scene's map the way the run camera needs it; without map data nothing is clamped. */
function filmedMap({ mapData: map }: MapResource): PlayCameraMap {
  const width = map?.tileWidth ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
  const height = map?.tileHeight ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
  return {
    id: map?.id ?? '',
    area: map ? mapPixelRect({ ...boundsOf(map), tileWidth: width, tileHeight: height }) : { width: 0, height: 0 },
    tile: { width, height },
  }
}
