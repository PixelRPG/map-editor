/** The widget half of `atlas-canvas.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import { AtlasCanvas } from './atlas-canvas.ts'
import { pumpUntil } from './pixel-probe.ts'
import { SceneCard } from './scene-card.ts'

export { hasDisplay } from './pixel-probe.ts'

/** The zoom right after the viewport reports its first size, and once that is over. */
export function fitOnFirstSize(): { during: number; after: number } {
  Adw.init()
  const canvas = new AtlasCanvas()
  const scene = { id: 'a', name: 'A', rows: [], cols: 200, previewRows: 140, x: 0, y: 0, tilePx: 2, events: 0 }
  canvas.setWorld([scene], [])
  canvas.fit()
  const { h, v } = canvas.adjustments
  // What a layout pass does: the size arrives while GTK is still allocating.
  v.configure(0, 0, 100, 1, 10, 100)
  h.configure(0, 0, 100, 1, 10, 100)
  const during = canvas.zoom
  pumpUntil(() => canvas.zoom !== 1, 'the first fit')
  return { during, after: canvas.zoom }
}

/** Where the camera stands with two maps far apart after one is focused, and where a fit puts it. */
export function cameraAfterFocus(zoomFirst: boolean): { focused: number; fitted: number } {
  Adw.init()
  const canvas = new AtlasCanvas()
  const map = (id: string, x: number) => ({
    id,
    name: id,
    rows: [],
    cols: 20,
    previewRows: 14,
    x,
    y: 0,
    tilePx: 2,
    events: 0,
  })
  canvas.setWorld([map('a', 0), map('b', 300)], [])
  const window = new Adw.Window({ content: canvas, defaultWidth: 800, defaultHeight: 500 })
  window.present()
  canvas.fit()
  const { h } = canvas.adjustments
  pumpUntil(() => canvas.isFitted && h.value > 0, 'the fit')
  if (zoomFirst) canvas.setZoom(canvas.zoom * 1.5)
  const fitted = h.value
  canvas.focusScene('a')
  const focused = h.value
  window.destroy()
  return { focused, fitted }
}

/** How often a card reports being opened after one Enter or Space. */
export function opensFromKeyboard(): number {
  Adw.init()
  const card = new SceneCard()
  const window = new Adw.Window({ content: card })
  window.present()
  let opened = 0
  card.connect('scene-activated', () => opened++)
  card.emit('activate')
  window.destroy()
  return opened
}
