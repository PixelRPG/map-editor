import type { Scene } from 'excalibur'
import { type DialogueGeometry, dialogueGeometry } from './dialogue-layout.ts'
import { getUiInset } from './ui-inset.ts'

/** Device pixels per logical pixel of the surface `scene` is drawn on; 1 where nobody says. */
export function scenePixelRatio(scene: Scene): number {
  const ratio = scene.engine?.screen?.pixelRatio
  return ratio > 0 && Number.isFinite(ratio) ? ratio : 1
}

/** Where the text box goes on the surface as it is now, clear of what the host covers; `null` before there is one. */
export function sceneDialogueGeometry(scene: Scene): DialogueGeometry | null {
  const screen = scene.engine?.screen
  if (!screen) return null
  const ratio = scenePixelRatio(scene)
  const viewport = {
    width: Math.round(screen.resolution.width * ratio),
    height: Math.round(screen.resolution.height * ratio),
  }
  if (!(viewport.width > 0) || !(viewport.height > 0)) return null
  return dialogueGeometry(viewport, getUiInset(scene.engine).bottom * ratio)
}

/** Whether two layouts put the box in the same place at the same size. */
export function sameDialogueGeometry(a: DialogueGeometry, b: DialogueGeometry | null): boolean {
  return !!b && a.k === b.k && a.boxWidth === b.boxWidth && a.originX === b.originX && a.originY === b.originY
}
