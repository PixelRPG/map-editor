import type { Engine, Scene, Vector } from 'excalibur'
import { PlayCameraComponent } from '../components/play-camera.component.ts'
import type { MapData } from '../types/data/MapData.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import { zoomForPixelScale } from '../utils/pixel-scale.ts'
import { PLAY_ZOOM_MS, type PlaySteps, playSteps, transitionScale } from '../utils/play-camera.ts'
import { SessionState } from '../utils/session-state.ts'
import { isRuntimeModeActive } from './runtime-mode.ts'
import { scenePicture, scenePixelRatio } from './scene-ui.ts'

/**
 * Put the zoom of a run on the whole step its surface and map ask for, at
 * once. A step the player took away from it is kept, as far as it still fits.
 * A fixed picture has one step, so there is nowhere for the player to go.
 */
export function cutPlayCamera(scene: Scene, map: MapData | undefined): void {
  const play = SessionState.get(scene, PlayCameraComponent)
  if (!play || !map) return
  const picture = scenePicture(scene)
  const steps = picture ? { rest: picture.k, min: picture.k, max: picture.k } : dynamicSteps(scene, map)
  play.picture = picture
  play.toK = Math.min(Math.max(steps.rest + play.toK - play.restK, steps.min), steps.max)
  play.restK = steps.rest
  play.minK = steps.min
  play.maxK = steps.max
  play.elapsedMs = PLAY_ZOOM_MS
  play.cut = {}
  scene.camera.zoom = zoomForPixelScale(play.toK, scenePixelRatio(scene))
}

/** The steps of a run that fills the surface. */
function dynamicSteps(scene: Scene, map: MapData): PlaySteps {
  const tile = {
    width: map.tileWidth ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE,
    height: map.tileHeight ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE,
  }
  return playSteps({
    resolution: scene.engine.screen.resolution,
    pixelRatio: scenePixelRatio(scene),
    map: { width: map.columns * tile.width, height: map.rows * tile.height },
    tile,
    maxZoom: EDITOR_CONSTANTS.MAX_ZOOM,
  })
}

/**
 * The player's zoom: ease one step in (`direction` above 0), out (below 0) or
 * back to the resting step (0), from whatever ratio is on screen.
 *
 * @returns `false` outside a run, where the zoom is the editor's.
 */
export function stepPlayCamera(scene: Scene, direction: number): boolean {
  const play = SessionState.get(scene, PlayCameraComponent)
  if (!play) return false
  const wanted = direction === 0 ? play.restK : play.toK + Math.sign(direction)
  const toK = Math.min(Math.max(wanted, play.minK), play.maxK)
  if (toK !== play.toK) {
    play.fromK = scene.camera.zoom * scenePixelRatio(scene)
    play.toK = toK
    play.elapsedMs = 0
  }
  return true
}

/** One frame of a running transition. It ends exactly on the whole step. */
export function advancePlayCamera(scene: Scene, play: PlayCameraComponent, elapsedMs: number): void {
  play.elapsedMs += elapsedMs
  scene.camera.zoom = zoomForPixelScale(transitionScale(play.fromK, play.toK, play.elapsedMs), scenePixelRatio(scene))
}

/** What a run sees of the world, in world pixels. */
export interface PlayView {
  width: number
  height: number
  /** From the middle of what is seen to the middle of the surface, where the camera stands. */
  offsetX: number
  offsetY: number
}

/** Write what a run sees into `view`: the whole surface, or the fixed picture on it. */
export function readPlayView(scene: Scene, engine: Pick<Engine, 'drawWidth' | 'drawHeight'>, view: PlayView): PlayView {
  const picture = scenePicture(scene)
  view.width = picture ? picture.width / picture.k : engine.drawWidth
  view.height = picture ? picture.height / picture.k : engine.drawHeight
  view.offsetX = picture ? engine.drawWidth / 2 - (picture.x + picture.width / 2) / picture.k : 0
  view.offsetY = picture ? engine.drawHeight / 2 - (picture.y + picture.height / 2) / picture.k : 0
  return view
}

/** Whether a run shows this place of the world now. */
export function isInPlayView(scene: Scene, { x, y }: { readonly x: number; readonly y: number }): boolean {
  const view = readPlayView(scene, scene.engine, { width: 0, height: 0, offsetX: 0, offsetY: 0 })
  const { pos } = scene.camera
  return Math.abs(x - pos.x + view.offsetX) <= view.width / 2 && Math.abs(y - pos.y + view.offsetY) <= view.height / 2
}

/**
 * The place in the world under a point of the canvas (CSS pixels), or `null`
 * on the border around a run's fixed picture: there is no world there.
 */
export function worldUnder(scene: Scene, point: Vector): Vector | null {
  const picture = isRuntimeModeActive(scene) ? scenePicture(scene) : null
  if (picture) {
    const ratio = scenePixelRatio(scene)
    const x = point.x * ratio - picture.x
    const y = point.y * ratio - picture.y
    if (x < 0 || y < 0 || x >= picture.width || y >= picture.height) return null
  }
  return scene.engine.screen.screenToWorldCoordinates(point)
}
