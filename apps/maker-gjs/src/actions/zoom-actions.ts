import Gio from '@girs/gio-2.0'
import type { SheetZoom } from '@pixelrpg/gjs'
import { addAction } from './action-registry.ts'

/** What the zoom actions need from the window. */
export interface ZoomActionsContext {
  /** The atlas reuses the scene editor's zoom pill for its card previews. */
  targetsAtlas(): boolean
  /** Whether the key that asks for a step repeats itself. */
  isKeyHeld(): boolean
  stepAtlasZoom(steps: number, held: boolean): void
  resetAtlasZoom(): void
  fitAtlas(): void
  /** The sheet of tiles the keys mean; `null` for the map. */
  sheet(): Pick<SheetZoom, 'step' | 'reset' | 'showAll'> | null
  stepEngineZoom(steps: number, held: boolean): void
  resetEngineZoom(): void
}

/**
 * View-contextual zoom: on the atlas these drive its camera, on a
 * sheet of tiles its factor, everywhere else the engine camera. World and a
 * map have the same steps, which lead from one into the other.
 */
export function installZoomActions(group: Gio.SimpleActionGroup, ctx: ZoomActionsContext): void {
  const step = (direction: 1 | -1) => {
    const sheet = ctx.sheet()
    if (sheet) sheet.step(direction)
    else if (ctx.targetsAtlas()) ctx.stepAtlasZoom(direction, ctx.isKeyHeld())
    else ctx.stepEngineZoom(direction, ctx.isKeyHeld())
  }
  const zoomIn = new Gio.SimpleAction({ name: 'zoom-in' })
  zoomIn.connect('activate', () => step(1))
  addAction(group, zoomIn)

  const zoomOut = new Gio.SimpleAction({ name: 'zoom-out' })
  zoomOut.connect('activate', () => step(-1))
  addAction(group, zoomOut)

  const zoomReset = new Gio.SimpleAction({ name: 'zoom-reset' })
  zoomReset.connect('activate', () => {
    const sheet = ctx.sheet()
    if (sheet) sheet.reset()
    else if (ctx.targetsAtlas()) ctx.resetAtlasZoom()
    else ctx.resetEngineZoom()
  })
  addAction(group, zoomReset)

  // Only meaningful on the atlas and a sheet; the guard keeps the shared bare-`0`
  // accelerator harmless everywhere else.
  const atlasFit = new Gio.SimpleAction({ name: 'atlas-fit' })
  atlasFit.connect('activate', () => {
    const sheet = ctx.sheet()
    if (sheet) sheet.showAll()
    else if (ctx.targetsAtlas()) ctx.fitAtlas()
  })
  addAction(group, atlasFit)
}
