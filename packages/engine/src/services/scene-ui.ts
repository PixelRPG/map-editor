import type { Scene } from 'excalibur'
import type { Extent } from '../utils/play-camera.ts'
import { deviceViewport, type UiViewport } from '../utils/pixel-scale.ts'
import { type DialogueGeometry, dialogueGeometry } from './dialogue-layout.ts'
import { enginePicture, enginePixelRatio, type GamePicture } from './game-picture.ts'
import { EMPTY_UI_INSET, getHostInset, type UiInset } from './ui-inset.ts'

/** Device pixels per logical pixel of the surface `scene` is drawn on; 1 where nobody says. */
export function scenePixelRatio(scene: Scene): number {
  return enginePixelRatio(scene.engine)
}

/** The picture a run of the open project shows, or `null` when it fills the whole surface. */
export function scenePicture(scene: Scene): GamePicture | null {
  return scene.engine ? enginePicture(scene.engine, getHostInset(scene.engine)) : null
}

/** Something to lay out on, and what to keep off at its edges, both in device pixels. */
export interface SceneSurface<V extends Extent = UiViewport> {
  readonly viewport: V
  readonly inset: UiInset
  /** Device pixels per CSS pixel. */
  readonly ratio: number
}

/**
 * Where the in-game UI of `scene` goes: the fixed picture, or the whole
 * surface; `null` before there is one. Everything drawn on the screen asks
 * here, so nothing else has to know that a picture may be smaller.
 */
export function sceneSurface(scene: Scene): SceneSurface | null {
  const device = deviceSurface(scene)
  const picture = device && scenePicture(scene)
  return picture ? { viewport: picture.ui, inset: EMPTY_UI_INSET, ratio: device.ratio } : device
}

/** The whole drawing surface, border included: for what belongs to the device and not to the game's picture. */
export function deviceSurface(scene: Scene): SceneSurface<Extent> | null {
  const screen = scene.engine?.screen
  if (!screen) return null
  const ratio = scenePixelRatio(scene)
  const viewport = deviceViewport(screen.resolution, ratio)
  if (!(viewport.width > 0) || !(viewport.height > 0)) return null
  const { top, right, bottom, left } = getHostInset(scene.engine)
  const inset = { top: top * ratio, right: right * ratio, bottom: bottom * ratio, left: left * ratio }
  return { viewport, inset, ratio }
}

/** Where the text box goes on the surface as it is now; `null` before there is one. */
export function sceneDialogueGeometry(scene: Scene): DialogueGeometry | null {
  const surface = sceneSurface(scene)
  return surface && dialogueGeometry(surface.viewport, surface.inset)
}

/** Whether two layouts put the box, and what stacks on it, in the same place at the same size. */
export function sameDialogueGeometry(a: DialogueGeometry, b: DialogueGeometry | null): boolean {
  return (
    !!b &&
    a.k === b.k &&
    a.boxWidth === b.boxWidth &&
    a.originX === b.originX &&
    a.originY === b.originY &&
    a.safeTop === b.safeTop
  )
}
