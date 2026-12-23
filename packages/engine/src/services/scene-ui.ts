import type { Scene } from 'excalibur'
import type { Extent } from '../utils/play-camera.ts'
import { deviceViewport } from '../utils/pixel-scale.ts'
import { type DialogueGeometry, dialogueGeometry } from './dialogue-layout.ts'
import { getUiInset, type UiInset } from './ui-inset.ts'

/** Device pixels per logical pixel of the surface `scene` is drawn on; 1 where nobody says. */
export function scenePixelRatio(scene: Scene): number {
  const ratio = scene.engine?.screen?.pixelRatio
  return ratio > 0 && Number.isFinite(ratio) ? ratio : 1
}

/** The drawing surface in device pixels and what UI keeps off at its edges; `null` before there is one. */
export function sceneSurface(scene: Scene): { viewport: Extent; inset: UiInset; ratio: number } | null {
  const screen = scene.engine?.screen
  if (!screen) return null
  const ratio = scenePixelRatio(scene)
  const viewport = deviceViewport(screen.resolution, ratio)
  if (!(viewport.width > 0) || !(viewport.height > 0)) return null
  const { top, right, bottom, left } = getUiInset(scene.engine)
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
