import { type Actor, Logger, type Scene, vec } from 'excalibur'
import { CameraFocusComponent } from '../components/camera-focus.component.ts'
import { PlayCameraComponent } from '../components/play-camera.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { PlayCameraStrategy } from '../runtime/play-camera.strategy.ts'
import { letGroupCut } from '../utils/group-camera.ts'
import { middleOfGroup } from '../utils/group-picture.ts'
import { clampCameraFocus, type Focus, type MapArea } from '../utils/play-camera.ts'
import { SessionState } from '../utils/session-state.ts'
import { filmedMap, groupMembers } from './group-film.ts'
import { cutPlayCamera, type PlayView, readPlayView } from './play-camera.ts'
import { scenePicture } from './scene-ui.ts'

/**
 * Hand the camera to the run: {@link PlayCameraStrategy} follows
 * `hero`, or everybody who plays at this device, and never shows the void around the map.
 *
 * The explicit `camera.pos` write is the other half: strategies only run
 * on the camera's next update, so without it the first frame of a run is
 * drawn wherever the editor happened to have scrolled to.
 */
export function takeCamera(scene: Scene, hero: Actor, mapResource: MapResource, reducedMotion: () => boolean): void {
  try {
    const map = filmedMap(mapResource.mapData)
    scene.camera.addStrategy(new PlayCameraStrategy(hero, scene, map, reducedMotion))
    // Only now everybody stands where the run begins, so only now it is known how much to show.
    const members = groupMembers(scene)
    const play = SessionState.get(scene, PlayCameraComponent)
    if (members.length > 1) cutPlayCamera(scene, mapResource.mapData)
    else if (play) letGroupCut(play.group)
    const view = readPlayView(scene, scene.engine, { width: 0, height: 0, offsetX: 0, offsetY: 0 })
    show(scene, members.length > 1 ? middleOfGroup(members) : hero.pos, map.area, view)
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
  show(scene, hero.pos, filmedMap(mapResource.mapData).area, { width, height, offsetX: 0, offsetY: 0 })
}

/** Put the camera where the follow would have it, at once. */
function show(scene: Scene, { x, y }: Focus, map: MapArea, view: PlayView): void {
  const focus = clampCameraFocus({ x, y }, map, view)
  scene.camera.pos = vec(focus.x + view.offsetX, focus.y + view.offsetY)
}
