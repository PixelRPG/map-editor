/** The widget half of `atlas-canvas.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import type Gtk from '@girs/gtk-4.0'
import type { GameProjectResource } from '@pixelrpg/engine'
import { SignalScope } from '../../utils/signal-scope.ts'
import { ATLAS_OWN_SIZE } from './atlas-camera.ts'
import type { SceneRect } from './atlas-canvas.geometry.ts'
import type { SampleTeleport } from '../../__demo__/world-sample.ts'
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

/** How often the canvas says that the view is moved: by itself, by a touch no longer than a tap, by a finger, and once it rests. */
export function movesSaid(): Record<'itself' | 'tap' | 'pan' | 'held' | 'rest', boolean> {
  const { canvas, window, settle } = shownWorld(500, 300)
  const heard: boolean[] = []
  canvas.connect('notify::moving', () => heard.push(canvas.moving))
  const parts = canvas as unknown as { _panGesture: Gtk.GestureDrag; _zoomGesture: Gtk.GestureZoom }
  const pan = parts._panGesture
  canvas.setZoom(3)
  canvas.focusScene('8')
  settle()
  canvas.fit()
  canvas.focusScene('0')
  settle()
  canvas.setZoom(3)
  canvas.focusScene('0')
  settle()
  const itself = heard.length > 0
  // Real fingers are not to be had here: the gesture says what it would.
  let isDown = true
  pan.is_active = () => isDown
  // Above the topmost map, where nothing lies.
  pan.emit('drag-begin', 250, 4)
  pan.emit('drag-update', -4, -3)
  const tap = canvas.moving
  pan.emit('drag-update', -60, -40)
  const during = canvas.moving
  let isOver = false
  GLib.timeout_add(GLib.PRIORITY_DEFAULT, 500, () => {
    isOver = true
    return GLib.SOURCE_REMOVE
  })
  // More than twice the time after which a view nobody holds is at rest.
  pumpUntil(() => isOver, 'half a second')
  const held = canvas.moving
  isDown = false
  pan.emit('drag-end', -60, -40)
  pumpUntil(() => !canvas.moving, 'the rest')
  const answer = { itself, tap, pan: during, held, rest: heard.length === 2 }
  window.destroy()
  return answer
}

/** The zoom, in maps' own sizes, while two fingers are apart and after they are gone. */
export function zoomAfterAPinch(): { during: number; after: number; below: number } {
  const { canvas, window, settle } = shownWorld(500, 300)
  const pinch = (canvas as unknown as { _zoomGesture: Gtk.GestureZoom })._zoomGesture
  const spread = (scale: number) => {
    pinch.emit('begin', null)
    pinch.emit('scale-changed', scale)
    const during = canvas.zoom / ATLAS_OWN_SIZE
    pinch.emit('end', null)
    // Longer than it takes to come to rest.
    let isOver = false
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, 400, () => {
      isOver = true
      return GLib.SOURCE_REMOVE
    })
    pumpUntil(() => isOver, 'the rest')
    return during
  }
  canvas.setZoom(ATLAS_OWN_SIZE)
  settle()
  const during = spread(1.7)
  const after = canvas.zoom / ATLAS_OWN_SIZE
  canvas.setZoom(ATLAS_OWN_SIZE)
  spread(0.7)
  const answer = { during, after, below: canvas.zoom / ATLAS_OWN_SIZE }
  window.destroy()
  return answer
}

/** The zoom after each turn of the wheel, in parts of a notch as a touchpad sends them; 1 is the own size of the maps. */
export function zoomByTheWheel(): number[] {
  const { canvas, window, settle } = shownWorld(500, 300)
  const wheel = canvas as unknown as { _zoomByWheel: (notches: number) => void }
  canvas.setZoom(ATLAS_OWN_SIZE * 0.95)
  settle()
  const zooms = [1, 0.4, 0.4, 0.4, -0.5, -0.8, -1].map((notches) => {
    wheel._zoomByWheel(notches)
    return canvas.zoom / ATLAS_OWN_SIZE
  })
  window.destroy()
  return zooms
}

/** Whether a map is in the middle of the window once the maps have their own size, for one that showed empty ground there. */
export function mapInItsOwnSize(): { zoom: number; seen: boolean[] } {
  const { canvas, window, drawn, settle, h, v } = shownWorld(500, 300)
  const isInMiddle = () => {
    const { x, y, w, h: high } = canvas.viewportRect()
    const middle = { x: x + w / 2, y: y + high / 2 }
    return [...drawn.values()].some(
      (body) => body.x <= middle.x && middle.x <= body.x + body.w && body.y <= middle.y && middle.y <= body.y + body.h,
    )
  }
  canvas.setZoom(3)
  settle()
  // Between the first map and the one beside it.
  const [left, right] = [drawn.get('0') as SceneRect, drawn.get('1') as SceneRect]
  h.value = (left.x + left.w + right.x) / 2 - h.page_size / 2
  v.value = left.y + left.h / 2 - v.page_size / 2
  settle()
  const before = isInMiddle()
  canvas.showOwnSize()
  settle()
  const answer = { zoom: canvas.zoom / ATLAS_OWN_SIZE, seen: [before, isInMiddle()] }
  window.destroy()
  return answer
}

/** The spot a map is opened at: by a double tap, by a key, and where one sees all of it. In tiles of 16 px. */
export function spotsOfOpening(): Record<'tap' | 'key' | 'whole', unknown> {
  const { canvas, window, cards, drawn, settle } = shownWorld(500, 300)
  const spots: unknown[] = []
  canvas.connect('scene-opened', (_c: AtlasCanvas, id: string) => {
    const spot = canvas.spotOf(id)
    spots.push(spot && { x: Math.floor(spot.x / 16), y: Math.floor(spot.y / 16), zoom: spot.zoom })
  })
  canvas.setZoom(2 * ATLAS_OWN_SIZE)
  canvas.focusScene('4')
  settle()
  const card = cards.get('4') as SceneCard
  const slot = (card as unknown as { _preview_slot: Gtk.Widget })._preview_slot
  const [, bounds] = slot.compute_bounds(card)
  const { _dragGesture: press } = card as unknown as { _dragGesture: Gtk.GestureDrag }
  const body = drawn.get('4') as SceneRect
  // A quarter of the way across and half down.
  const at = [bounds.get_x() + body.w / 4, bounds.get_y() + body.h / 2] as const
  for (const _tap of [1, 2]) {
    press.emit('drag-begin', ...at)
    press.emit('drag-end', 0, 0)
    card.emit('clicked')
  }
  card.emit('activate')
  canvas.fit()
  settle()
  card.emit('activate')
  window.destroy()
  const [tap, key, whole] = spots
  return { tap, key, whole }
}

/** Px between the lowest map and buttons of this height once all maps are shown. */
export function fitAboveButtons(px: number): number {
  const { canvas, window, drawn, settle, v } = shownWorld(500, 300)
  canvas.bottomCover = px
  canvas.fit()
  settle()
  const lowest = Math.max(...[...drawn.values()].map(({ y, h }) => y + h))
  const free = v.value + v.page_size - px - lowest
  window.destroy()
  return free
}

/** Where the names of lines lie half under the header or the buttons, while a chosen map is scrolled past both. */
export function namesUnderTheHeader(): { names: number; chips: number; hidden: string[] } {
  const { canvas, window, drawn, settle, h, v } = shownWorld(500, 300)
  const door = { from: '4', fx: 5, fy: 5, tx: 5, ty: 5, label: '' }
  const doors: SampleTeleport[] = ['1', '3', '7'].map((to) => ({ ...door, to, placementId: `to-${to}` }))
  // These two lead nowhere: their words stand free above and below the map.
  for (const fy of [0, 29]) doors.push({ ...door, to: null, fx: 20, fy, placementId: `nowhere-${fy}` })
  canvas.setWorld(wideWorld(), doors)
  canvas.bottomCover = 60
  canvas.selectedId = '4'
  // So near that there is room for words between two maps.
  canvas.setZoom(ATLAS_OWN_SIZE)
  canvas.focusScene('4')
  settle()
  const lines = (canvas as unknown as { _teleports: { _labels: { rect: SceneRect }[]; _chips: { rect: SceneRect }[] } })
    ._teleports
  const hidden: string[] = []
  const shown = { names: 0, chips: 0 }
  const body = drawn.get('4') as SceneRect
  const inWindow = Array.from({ length: 20 }, (_, i) => i * 15)
  // Its upper edge goes down the window, then its lower one.
  for (const at of [...inWindow.map((y) => body.y - y), ...inWindow.map((y) => body.y + body.h - y)]) {
    v.value = at
    settle()
    const [top, bottom] = [v.value + 48, v.value + v.page_size - 60]
    const names = lines._labels.map(({ rect }) => ({ rect, kind: 'names' as const }))
    const chips = lines._chips.map(({ rect }) => ({ rect, kind: 'chips' as const }))
    for (const { rect, kind } of [...names, ...chips]) {
      const [above, below] = [rect.y, rect.y + rect.h]
      if (below <= v.value || above >= v.value + v.page_size) continue
      if (rect.x + rect.w <= h.value || rect.x >= h.value + h.page_size) continue
      shown[kind] += 1
      if (above < top - 0.5 || below > bottom + 0.5) hidden.push(`${kind} at ${above - v.value}`)
    }
  }
  window.destroy()
  return { ...shown, hidden }
}

/** What the canvas shows that is hidden and shown again in the very moment it gets its size, and what it says of its camera meanwhile. */
export function startOfAWorldHiddenAtOnce(): { zoom: number; ready: boolean[]; isFramed: boolean } {
  loadPackageStyles()
  const canvas = new AtlasCanvas()
  canvas.setWorld(wideWorld(), [])
  canvas.showStart()
  const window = new Adw.Window({ content: canvas, defaultWidth: 1000, defaultHeight: 700 })
  const { h } = canvas.adjustments
  let ready = canvas.isCameraReady
  const signals = new SignalScope()
  signals.connectUntil(h, 'notify::page-size', () => {
    if (h.page_size <= 1) return false
    // Before the idle in which the canvas looks at its new size.
    GLib.idle_add(GLib.PRIORITY_HIGH, () => {
      canvas.set_visible(false)
      ready = ready || canvas.isCameraReady
      canvas.set_visible(true)
      return GLib.SOURCE_REMOVE
    })
    return true
  })
  window.present()
  pumpUntil(() => canvas.isCameraReady, 'the start')
  signals.disconnectAll()
  const answer = { zoom: canvas.zoom, ready: [ready, canvas.isCameraReady], isFramed: canvas.isFramed }
  window.destroy()
  return answer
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

/** Ten maps, saved with much room between them, and one that lies on another. */
function wideWorld() {
  const map = (id: string, x: number, y: number, cols = 40, previewRows = 30) => ({
    ...{ id, name: `Map ${id}`, rows: [], cols, previewRows, tilePx: 2, events: 0, placed: true },
    ...{ x, y },
  })
  const maps = Array.from({ length: 9 }, (_, i) => map(`${i}`, (i % 3) * 400, Math.floor(i / 3) * 300))
  return [...maps, map('aside', 420, 320, 10, 10)]
}

function shownWorld(width: number, height: number) {
  loadPackageStyles()
  const canvas = new AtlasCanvas()
  const maps = wideWorld()
  canvas.setWorld(maps, [])
  canvas.setStartMapId('0')
  const window = new Adw.Window({ content: canvas, defaultWidth: width, defaultHeight: height })
  window.present()
  const { h, v } = canvas.adjustments
  canvas.showStart()
  pumpUntil(() => h.page_size > 1 && v.page_size > 1 && canvas.isFramed, 'the view')
  const cards = (canvas as unknown as { _cards: Map<string, SceneCard> })._cards
  const drawn = (canvas as unknown as { _drawn: Map<string, SceneRect> })._drawn
  /** Where a map is in the window, as GTK has it. */
  const inWindow = (id: string) => {
    const slot = (cards.get(id) as unknown as { _preview_slot: Gtk.Widget })._preview_slot
    const [, bounds] = slot.compute_bounds(canvas)
    return { x: bounds.get_x(), y: bounds.get_y() }
  }
  const settle = () => {
    let frames = 0
    canvas.add_tick_callback(() => ++frames < 3)
    pumpUntil(() => frames >= 3, 'three frames')
  }
  settle()
  return { canvas, window, maps, cards, drawn, inWindow, settle, h, v }
}

const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y)

/**
 * A map is dragged in a window of this size: how far from the finger it lies
 * afterwards, how far any other map moved, and what is said to be saved.
 */
export function dragInAWindow(id: string, size: [number, number], by: [number, number], zoom: number) {
  const { canvas, window, maps, cards, inWindow, settle } = shownWorld(...size)
  canvas.setZoom(zoom)
  canvas.focusScene(id)
  settle()
  const saved: number[] = []
  canvas.connect('scene-moved', (_c, _id, x, y) => {
    saved.push(x, y)
  })
  // The one that had stepped aside goes back once there is room.
  const others = maps.map((map) => map.id).filter((one) => one !== id && one !== 'aside')
  const before = new Map(maps.map((map) => [map.id, inWindow(map.id)]))
  const card = cards.get(id) as SceneCard
  card.emit('scene-drag-begin')
  card.emit('scene-drag-update', ...by)
  card.emit('scene-drag-end', ...by)
  settle()
  const from = before.get(id) ?? { x: 0, y: 0 }
  const off = distance(inWindow(id), { x: from.x + by[0], y: from.y + by[1] })
  const moved = others.map((one) => distance(inWindow(one), before.get(one) ?? { x: 0, y: 0 }))
  window.destroy()
  return { off, others: Math.max(...moved), saved }
}

/** How far the maps in the window move when a friend adds one, when they move one far away, and when they draw all apart. */
export function viewWhileAFriendWorks(): number[] {
  const { canvas, window, maps, inWindow, settle } = shownWorld(800, 500)
  canvas.setZoom(3)
  canvas.focusScene('4')
  settle()
  const at = inWindow('4')
  const moved = () => {
    settle()
    return distance(inWindow('4'), at)
  }
  canvas.setWorld([...maps, { ...maps[0], id: 'new', x: -900, y: -700 }], [])
  const added = moved()
  canvas.setWorld([{ ...maps[0], x: -2000, y: -1500 }, ...maps.slice(1)], [])
  const away = moved()
  // Now there would be room to draw them all closer together.
  const apart = (map: (typeof maps)[number]) => ({ ...map, x: 2 * map.x - 400, y: 2 * map.y - 300 })
  canvas.setWorld(maps.map(apart), [])
  const spread = moved()
  window.destroy()
  return [added, away, spread]
}

/** How far the point under the pointer moves in each step of a pinch, in the middle of the world. */
export function driftOfAPinch(): number {
  const { canvas, window, drawn, h, v } = shownWorld(800, 500)
  canvas.setZoom(2)
  canvas.focusScene('4')
  const point = { x: 300, y: 210 }
  /** Which place of the middle map is under the point, in parts of the map. */
  const place = () => {
    const body = drawn.get('4') as SceneRect
    return { x: (h.value + point.x - body.x) / body.w, y: (v.value + point.y - body.y) / body.h, w: body.w }
  }
  const before = place()
  let most = 0
  for (const zoom of [2.1, 2.4, 3, 3.7, 4, 3.1, 2.6, 2]) {
    canvas.setZoom(zoom, point)
    const now = place()
    most = Math.max(most, distance(now, before) * now.w)
  }
  window.destroy()
  return most
}

/** What one window leaves behind and another takes up: how far the map that was in the middle is from it now, in px. */
export function cameraInAnotherWindow(): number {
  const one = shownWorld(900, 600)
  one.canvas.setZoom(2.5)
  one.canvas.focusScene('4')
  const camera = one.canvas.camera
  one.window.destroy()
  const two = shownWorld(500, 700)
  two.canvas.restoreCamera(camera)
  two.settle()
  const body = two.drawn.get('4') as SceneRect
  const view = two.canvas.viewportRect()
  const off = distance(
    { x: view.x + view.w / 2, y: view.y + view.h / 2 },
    { x: body.x + body.w / 2, y: body.y + body.h / 2 },
  )
  two.window.destroy()
  return off
}

/** Whether the camera is still what the game opened with: at first, in a smaller window, and after somebody scrolled. */
export function framedUntilSomebodyScrolls(): { framed: boolean[]; kept: number } {
  const { canvas, window, settle, h, v, drawn } = shownWorld(500, 300)
  const framed = [canvas.isFramed]
  const width = h.page_size
  window.set_default_size(420, 300)
  pumpUntil(() => h.page_size !== width, 'the smaller window')
  settle()
  framed.push(canvas.isFramed)
  v.value += 90
  h.value += 70
  framed.push(canvas.isFramed)
  canvas.setZoom(3)
  canvas.focusScene('4')
  /** What lies in the middle of the window, seen from a map. */
  const middle = () => {
    const [body, view] = [drawn.get('4') as SceneRect, canvas.viewportRect()]
    return { x: view.x + view.w / 2 - body.x, y: view.y + view.h / 2 - body.y }
  }
  const before = middle()
  window.set_default_size(560, 380)
  pumpUntil(() => h.page_size > 500, 'the larger window')
  settle()
  const kept = distance(middle(), before)
  window.destroy()
  return { framed, kept }
}

/** A map between others that has no room for its name: what its card is larger than the map, and what says the name. */
export function mapWithoutRoomForItsName() {
  const { canvas, window, cards, drawn, settle } = shownWorld(800, 500)
  canvas.setZoom(0.4)
  settle()
  const answer = [...cards].flatMap(([id, card]) => {
    const body = drawn.get(id)
    if (card.isNamed || card.startMap || !body) return []
    return [{ above: card.measureCard().h - body.h, says: card.tooltip_text === card.sceneName }]
  })
  const named = [...cards.values()].filter((card) => card.isNamed)
  canvas.setZoom(3)
  settle()
  const near = [...cards.values()].every((card) => card.isNamed && card.tooltip_text === null)
  window.destroy()
  return { hidden: answer.length, answer, named: named.length, near }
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
    cols: 200,
    previewRows: 140,
    x,
    y: 0,
    tilePx: 2,
    events: 0,
  })
  canvas.setWorld([map('a', 0), map('b', 900)], [])
  const window = new Adw.Window({ content: canvas, defaultWidth: 800, defaultHeight: 500 })
  window.present()
  canvas.fit()
  const { h } = canvas.adjustments
  pumpUntil(() => canvas.isFramed && h.value > 0, 'the fit')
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
  // A world with a gap here and there: the maps lie as close as they can.
  const maps = Array.from({ length: 49 }, (_, i) => map(`${i}`, (i % 7) * step.x, Math.floor(i / 7) * step.y)).filter(
    (_map, i) => i % 5 !== 4,
  )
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
  pumpUntil(() => canvas.isFramed && v.value > 0 && isLaidOut(), 'the fit')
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

/** Whether a line that leaves the window has a chip with the name of its other end: before its map is chosen, and after. */
export function chipsAtTheEdge(): boolean[] {
  const { canvas, window, maps, settle } = shownWorld(300, 260)
  const door = { from: '0', to: '8', fx: 20, fy: 15, tx: 20, ty: 15, label: '', placementId: 'door' }
  canvas.setWorld(maps, [door])
  canvas.setZoom(3)
  canvas.focusScene('0')
  const lines = (canvas as unknown as { _teleports: { _chips: unknown[] } })._teleports
  settle()
  const before = lines._chips.length > 0
  canvas.selectedId = '0'
  settle()
  const after = lines._chips.length > 0
  window.destroy()
  return [before, after]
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
