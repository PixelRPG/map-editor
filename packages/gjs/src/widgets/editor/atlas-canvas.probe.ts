/** The widget half of `atlas-canvas.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import type Gtk from '@girs/gtk-4.0'
import type { GameProjectResource } from '@pixelrpg/engine'
import type { SceneRect } from './atlas-canvas.geometry.ts'
import { AtlasCanvas } from './atlas-canvas.ts'
import { MapPreview } from './map-preview.ts'
import { loadPackageStyles } from './phone-chrome.probe.ts'
import { pumpUntil } from './pixel-probe.ts'
import { SceneCard } from './scene-card.ts'

export { hasDisplay } from './pixel-probe.ts'

interface Drawn {
  readonly _drawnCards: Map<string, SceneRect>
}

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

/** Whether a fit shows all of 30 small maps that lie in rows of three, and leaves each beside its neighbours. */
export function fitOfThirtyMaps(): { fits: boolean; keepsRows: boolean } {
  loadPackageStyles()
  const canvas = new AtlasCanvas()
  const maps = Array.from({ length: 30 }, (_, i) => ({
    ...{ id: `${i}`, name: `Map ${i}`, rows: [], cols: 20, previewRows: 14, tilePx: 2, events: 0, placed: true },
    ...{ x: (i % 3) * 360, y: Math.floor(i / 3) * 240 },
  }))
  canvas.setWorld(maps, [])
  const window = new Adw.Window({ content: canvas, defaultWidth: 1000, defaultHeight: 700 })
  window.present()
  const { h, v } = canvas.adjustments
  pumpUntil(() => h.page_size > 1 && v.page_size > 1, 'the view')
  canvas.fit()
  const cards = maps.map(({ id }) => (canvas as unknown as Drawn)._drawnCards.get(id) as SceneRect)
  const right = Math.max(...cards.map(({ x, w }) => x + w)) - Math.min(...cards.map(({ x }) => x))
  const down = Math.max(...cards.map(({ y, h }) => y + h)) - Math.min(...cards.map(({ y }) => y))
  const keepsRows = cards.every((card, i) => {
    const [next, below] = [cards[i + 1], cards[i + 3]]
    return (i % 3 === 2 || next.x >= card.x + card.w) && (!below || below.y >= card.y + card.h)
  })
  const answer = { fits: right <= h.page_size && down <= v.page_size, keepsRows }
  window.destroy()
  return answer
}

/** How much of each of two maps the canvas says is seen: from afar, and close up at the left one, which is larger than the window then. */
export function seenOfTwoMaps(): { afar: (number | null)[]; closeUp: (number | null)[] } {
  loadPackageStyles()
  const mapData = { id: 'a', columns: 120, rows: 90, tileWidth: 16, tileHeight: 16, layers: [] }
  const resource = { maps: new Map(['a', 'b'].map((id) => [id, { mapData: { ...mapData, id } }])) }
  const canvas = new AtlasCanvas()
  const seen = new Map<unknown, number | null>()
  const real = MapPreview.prototype.setSeen
  MapPreview.prototype.setSeen = function (this: MapPreview, part) {
    seen.set(this, part && part.w * part.h)
    real.call(this, part)
  }
  const scene = { rows: [], cols: 120, previewRows: 90, tilePx: 2, events: 0, placed: true, y: 0 }
  const scenes = [
    { ...scene, id: 'a', name: 'A', x: 0 },
    { ...scene, id: 'b', name: 'B', x: 900 },
  ]
  canvas.setWorld(scenes, [], resource as unknown as GameProjectResource)
  const window = new Adw.Window({ content: canvas, defaultWidth: 600, defaultHeight: 400 })
  window.present()
  const { h } = canvas.adjustments
  pumpUntil(() => h.page_size > 1, 'the view')
  try {
    canvas.fit()
    pumpUntil(() => seen.size === 2, 'the maps')
    const afar = [...seen.values()]
    canvas.setZoom(4)
    canvas.focusScene('a')
    pumpUntil(() => (seen.values().next().value ?? 0) > 0 && [...seen.values()][1] === null, 'the left map')
    return { afar, closeUp: [...seen.values()] }
  } finally {
    MapPreview.prototype.setSeen = real
    window.destroy()
  }
}

/** How far below the upper edge the first card of a world lies that is far too high for its window. */
export function topOfAHighWorld(): number {
  loadPackageStyles()
  const canvas = new AtlasCanvas()
  const maps = Array.from({ length: 40 }, (_, i) => ({
    ...{ id: `${i}`, name: `Map ${i}`, rows: [], cols: 20, previewRows: 14, tilePx: 2, events: 0, placed: true },
    ...{ x: 0, y: i * 240 },
  }))
  canvas.setWorld(maps, [])
  const window = new Adw.Window({ content: canvas, defaultWidth: 360, defaultHeight: 600 })
  window.present()
  const { v } = canvas.adjustments
  pumpUntil(() => v.page_size > 1, 'the view')
  canvas.fit()
  const first = (canvas as unknown as Drawn)._drawnCards.get('0') as SceneRect
  pumpUntil(() => v.upper > 2 * v.page_size, 'the room for the world')
  const top = first.y - v.value
  window.destroy()
  return top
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

/**
 * Where the card of a new map comes to lie in a world of 40 maps, `step` apart:
 * whether it is in the view as it is, whether it is after it is shown, whether it
 * is clear of the others, and whether it is right beside the map it is for.
 */
export function newMapInAWorld(step: { x: number; y: number }, zoom: number) {
  loadPackageStyles()
  const canvas = new AtlasCanvas()
  const map = (id: string, x: number, y: number) => ({
    ...{ id, name: `Map ${id}`, rows: [], cols: 60, previewRows: 40, tilePx: 2, events: 0, placed: true },
    ...{ x, y },
  })
  const maps = Array.from({ length: 40 }, (_, i) => map(`${i}`, (i % 7) * step.x, Math.floor(i / 7) * step.y))
  canvas.setWorld(maps, [])
  const window = new Adw.Window({ content: canvas, defaultWidth: 800, defaultHeight: 500 })
  window.present()
  const { h, v } = canvas.adjustments
  pumpUntil(() => h.page_size > 1 && v.page_size > 1, 'the view')
  canvas.setZoom(zoom)
  const drawn = canvas as unknown as { _drawnCards: Map<string, SceneRect> }
  const middle = ({ x, y, w, h }: SceneRect) => ({ x: x + w / 2, y: y + h / 2 })
  const name = 'A map with quite a long name'
  const lay = (beside: string | null) => {
    const place = canvas.placeFor({ ...map('new', 0, 0), name }, beside)
    if (!place) throw new Error('no place')
    canvas.setWorld([...maps, { ...map('new', place.x, place.y), name }], [])
    const card = drawn._drawnCards.get('new')
    if (!card) throw new Error('no card')
    return card
  }
  const isClear = (card: SceneRect) =>
    [...drawn._drawnCards].every(
      ([id, o]) =>
        id === 'new' || !(card.x < o.x + o.w && o.x < card.x + card.w && card.y < o.y + o.h && o.y < card.y + card.h),
    )
  const next = lay('3')
  const isNextClear = isClear(next)
  const [a, b] = [middle(next), middle(drawn._drawnCards.get('3') ?? next)]
  canvas.setWorld(maps, [])
  const card = lay(null)
  const at = middle(card)
  const isInView = () => {
    const view = canvas.viewportRect()
    return at.x > view.x && at.x < view.x + view.w && at.y > view.y && at.y < view.y + view.h
  }
  const atOnce = isInView()
  canvas.focusScene('new')
  pumpUntil(isInView, 'the new map in the view')
  window.destroy()
  return {
    atOnce,
    isClear: isNextClear && isClear(card),
    isBeside: Math.hypot(a.x - b.x, a.y - b.y) < 1.5 * Math.hypot(next.w, next.h),
  }
}

/**
 * A bar comes over the lower part of a world that fits, and goes again: how far
 * the view moves with it, what is free below the lowest card once it is lifted,
 * and how far one can scroll before, and after having scrolled up again.
 */
export function lowestCardAndABar(reserve: number) {
  Adw.init()
  const canvas = new AtlasCanvas()
  const map = (id: string, y: number) => ({
    ...{ id, name: id, rows: [], cols: 40, previewRows: 40, tilePx: 2, events: 0 },
    ...{ x: 0, y },
  })
  canvas.setWorld([map('up', 0), map('down', 300)], [])
  const window = new Adw.Window({ content: canvas, defaultWidth: 360, defaultHeight: 600 })
  window.present()
  canvas.fit()
  const { v } = canvas.adjustments
  const isLaidOut = () => Math.round(v.upper) === Math.round(canvas.contentSize.height)
  pumpUntil(() => canvas.isFitted && v.value > 0 && isLaidOut(), 'the fit')
  const cards = (canvas as unknown as { _drawnCards: Map<string, SceneRect> })._drawnCards
  const free = () => {
    const { y, h } = cards.get('down') ?? { y: 0, h: 0 }
    return Math.round(v.value + v.page_size - y - h)
  }
  const range = () => Math.round(v.upper - v.page_size)
  const before = { at: v.value, range: range() }
  canvas.selectedId = 'down'
  canvas.bottomReserve = reserve
  const moved = (from: number) => Math.abs(Math.round(v.value - from))
  const comes = moved(before.at)
  canvas.revealAboveBottom('down')
  pumpUntil(() => free() >= reserve, 'the card above the bar')
  const lifted = { at: v.value, free: free() }
  canvas.focusScene('down')
  pumpUntil(() => free() >= reserve, 'the same after it is picked in the list')
  const picked = free()
  canvas.bottomReserve = 0
  let frames = 0
  canvas.add_tick_callback(() => ++frames < 3)
  pumpUntil(() => frames >= 3, 'the view without the bar')
  const goes = moved(lifted.at)
  v.value = 0
  pumpUntil(() => range() === before.range, 'the room to go again')
  window.destroy()
  return { comes, goes, free: lifted.free, picked }
}

/** Which of three lines stand out: before one is pressed, while its menu is open, and after. */
export function linesThatStandOut(): boolean[][] {
  Adw.init()
  const canvas = new AtlasCanvas()
  const map = (id: string, x: number, y: number) => ({
    ...{ id, name: id, rows: [], cols: 60, previewRows: 40, tilePx: 2, events: 0 },
    ...{ x, y },
  })
  const door = (from: string, to: string) => ({ from, to, fx: 30, fy: 20, tx: 30, ty: 20, label: '', placementId: to })
  canvas.setWorld(
    [map('a', 0, 0), map('b', 400, 0), map('c', 0, 300)],
    [door('a', 'b'), door('a', 'c'), door('b', 'c')],
  )
  const window = new Adw.Window({ content: canvas, defaultWidth: 800, defaultHeight: 600 })
  window.present()
  pumpUntil(() => canvas.adjustments.h.page_size > 1, 'the view')
  type Line = { connection: unknown; a: Point; control: Point; b: Point }
  type Point = { x: number; y: number }
  const lines = (
    canvas as unknown as { _teleports: { _layout: Line[]; _isFocused(connection: unknown, index: number): boolean } }
  )._teleports
  const parts = canvas as unknown as {
    _onSurfacePressed(gesture: { set_state(): void }, x: number, y: number): void
    _lineMenu: Gtk.PopoverMenu | null
  }
  const now = () => lines._layout.map(({ connection }, index) => lines._isFocused(connection, index))
  canvas.selectedId = 'a'
  const before = now()
  const { a, control, b } = lines._layout[1]
  const on = (key: 'x' | 'y') => a[key] / 4 + control[key] / 2 + b[key] / 4
  parts._onSurfacePressed({ set_state: () => {} }, on('x'), on('y'))
  const during = now()
  parts._lineMenu?.emit('closed')
  const after = now()
  window.destroy()
  return [before, during, after]
}

/** Which cards are still the same ones after the maps were read again, with one renamed and one removed. */
export function cardsAfterAFriendWorked(): { kept: boolean[]; names: string[] } {
  Adw.init()
  const canvas = new AtlasCanvas()
  const map = (id: string, name = id) => ({ id, name, rows: ['..'], x: 0, y: 0, tilePx: 2, events: 0 })
  const cards = () => [...(canvas as unknown as { _cards: Map<string, SceneCard> })._cards.values()]
  canvas.setWorld([map('a'), map('b'), map('c')], [])
  const [a, b] = cards()
  canvas.setWorld([map('b', 'Den'), map('a')], [])
  const now = cards()
  return { kept: [now[0] === b, now[1] === a], names: now.map((card) => card.sceneName) }
}

/** A small map with a long name on a phone: whether the whole name is there. */
export function isLongNameCut(): boolean {
  loadPackageStyles()
  const canvas = new AtlasCanvas()
  const scene = { id: 'a', name: 'Dragon Island North', rows: [], cols: 20, previewRows: 14, x: 0, y: 0, tilePx: 2 }
  canvas.setWorld([{ ...scene, events: 0 }], [])
  const window = new Adw.Window({ content: canvas, defaultWidth: 360, defaultHeight: 500 })
  window.present()
  const [card] = (canvas as unknown as { _cards: Map<string, SceneCard> })._cards.values()
  const label = (card as unknown as { _title_row: Gtk.Box })._title_row.get_last_child() as Gtk.Label
  pumpUntil(() => label.get_width() > 0, 'the card')
  const isCut = label.get_layout().is_ellipsized()
  window.destroy()
  return isCut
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
