import type { Scene } from 'excalibur'
import { PlayCameraComponent } from '../components/play-camera.component.ts'
import type { MapData } from '../types/data/MapData.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import { zoomForPixelScale } from '../utils/pixel-scale.ts'
import { PLAY_ZOOM_MS, playSteps, transitionScale } from '../utils/play-camera.ts'
import { SessionState } from '../utils/session-state.ts'
import { scenePixelRatio } from './scene-ui.ts'

/**
 * Put the zoom of a run on the whole step its surface and map ask for, at
 * once. A step the player took away from it is kept, as far as it still fits.
 */
export function cutPlayCamera(scene: Scene, map: MapData | undefined): void {
  const play = SessionState.get(scene, PlayCameraComponent)
  if (!play || !map) return
  const pixelRatio = scenePixelRatio(scene)
  const tile = {
    width: map.tileWidth ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE,
    height: map.tileHeight ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE,
  }
  const steps = playSteps({
    resolution: scene.engine.screen.resolution,
    pixelRatio,
    map: { width: map.columns * tile.width, height: map.rows * tile.height },
    tile,
    maxZoom: EDITOR_CONSTANTS.MAX_ZOOM,
  })
  play.toK = Math.min(Math.max(steps.rest + play.toK - play.restK, steps.min), steps.max)
  play.restK = steps.rest
  play.minK = steps.min
  play.maxK = steps.max
  play.elapsedMs = PLAY_ZOOM_MS
  scene.camera.zoom = zoomForPixelScale(play.toK, pixelRatio)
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
