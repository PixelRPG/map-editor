// Pure atlas-camera math: how a laid map becomes a card at a given zoom,
// which zoom shows the world or its beginning, and which part of it the
// window shows. GTK-free so it can be unit-tested — the canvas only applies
// the numbers this module returns.
//
// Three spaces are in play:
// - **laid space** — where `atlas-layout.ts` draws the maps. One px of it is
//   8 game px, so a 16 px-tile map draws 2 px per tile.
// - **card space** — laid px times the zoom `z`, which is what the OSD shows
//   as `z * 100 %`. A **view** is the rect of it the window shows.
// - **surface space** — widget pixels inside the `Gtk.Fixed`: card space moved
//   so that nothing lies left of or above 0 (`surfaceAround`).

import type { SceneRect } from './atlas-canvas.geometry.ts'

/** Smallest atlas zoom the camera allows (10 %). */
export const ATLAS_ZOOM_MIN = 0.1

/** Largest atlas zoom the camera allows: one px of the screen for one of the game. */
export const ATLAS_ZOOM_MAX = 8

/** The shorter side a map of middling size has at least when a game is opened: enough to know it again. */
const KNOWN_BY = 64

/** The same on a phone, where that would show two maps and the edges of the next ones. */
const KNOWN_BY_PHONE = 52

/** The shorter side a finger still hits. */
const FINGER = 30

/** What a small map that grows leaves free around it. */
const REACH_GAP = 4

/** What a view of the whole world leaves free on each side: the header lies over the top. */
const EDGE = { x: 24, y: 48 }

/** The room for the names above the topmost maps, which do not shrink with the world. */
const NAME_HEIGHT = 20

/**
 * How far one can look beyond the last map, so that a card can be dragged
 * outwards and no map has to lie under a bar or a button at the edge.
 */
const ROOM = 180

interface Point {
  x: number
  y: number
}

interface Size {
  w: number
  h: number
}

/** Keep an atlas zoom inside `[ATLAS_ZOOM_MIN, ATLAS_ZOOM_MAX]`. */
export function clampAtlasZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return ATLAS_ZOOM_MIN
  return Math.min(ATLAS_ZOOM_MAX, Math.max(ATLAS_ZOOM_MIN, zoom))
}

const isDrawn = ({ w, h }: Size) => w > 0 && h > 0

/** Every map at `zoom`, in whole px and at its true proportions. A map without tiles stays empty. */
export function drawnRects(laid: readonly SceneRect[], zoom: number): SceneRect[] {
  return laid.map((rect) => ({
    x: Math.round(rect.x * zoom),
    y: Math.round(rect.y * zoom),
    ...(isDrawn(rect)
      ? { w: Math.max(1, Math.round(rect.w * zoom)), h: Math.max(1, Math.round(rect.h * zoom)) }
      : { w: 0, h: 0 }),
  }))
}

const isClear = (a: SceneRect, b: SceneRect, gap: number) =>
  a.x >= b.x + b.w + gap || b.x >= a.x + a.w + gap || a.y >= b.y + b.h + gap || b.y >= a.y + a.h + gap

/**
 * The same cards, where one that is too small for a finger has grown about its
 * middle, in its own proportions and as far as nothing is in its way. The
 * smallest come first: they need it most.
 */
export function withinReach(rects: readonly SceneRect[]): SceneRect[] {
  const cards = [...rects]
  const small = cards
    .map((_rect, index) => index)
    .filter((index) => isDrawn(cards[index]) && Math.min(cards[index].w, cards[index].h) < FINGER)
    .sort((a, b) => cards[a].w * cards[a].h - cards[b].w * cards[b].h)
  for (const index of small) {
    const { x, y, w, h } = cards[index]
    const most = FINGER / Math.min(w, h)
    for (const factor of [most, (2 * most + 1) / 3, (most + 2) / 3]) {
      const size = { w: Math.round(w * factor), h: Math.round(h * factor) }
      const grown = { x: Math.round(x - (size.w - w) / 2), y: Math.round(y - (size.h - h) / 2), ...size }
      if (!cards.every((other, at) => at === index || !isDrawn(other) || isClear(grown, other, REACH_GAP))) continue
      cards[index] = grown
      break
    }
  }
  return cards
}

/** The rect around all `rects` that are drawn; empty for none. */
export function boundsOf(rects: readonly SceneRect[]): SceneRect {
  const drawn = rects.filter(isDrawn)
  if (drawn.length === 0) return { x: 0, y: 0, w: 0, h: 0 }
  const x = Math.min(...drawn.map((rect) => rect.x))
  const y = Math.min(...drawn.map((rect) => rect.y))
  const right = Math.max(...drawn.map((rect) => rect.x + rect.w))
  const bottom = Math.max(...drawn.map((rect) => rect.y + rect.h))
  return { x, y, w: right - x, h: bottom - y }
}

/**
 * Whether every drawn card already sits inside a viewport of this size —
 * the test behind "the minimap joins the OSD only while the world is
 * larger than the window" (REDESIGN.md § 4.2).
 *
 * It measures the cards' own bounding box, NOT the surface: the surface
 * has room on every side and is therefore always bigger than the
 * viewport, so comparing against it would answer "does not fit" for
 * every world that ever existed.
 *
 * An empty world fits by definition.
 */
export function worldFitsViewport(drawn: readonly SceneRect[], viewport: Size): boolean {
  const { w, h } = boundsOf(drawn)
  return w <= viewport.w && h <= viewport.h
}

/** The largest zoom at which the whole world fits the window. */
export function fitZoom(laid: readonly SceneRect[], page: Size): number {
  const { w, h } = boundsOf(laid)
  if (!(w > 0) || !(h > 0)) return clampAtlasZoom(1)
  return clampAtlasZoom(Math.min((page.w - 2 * EDGE.x) / w, (page.h - 2 * EDGE.y - NAME_HEIGHT) / h))
}

/**
 * The zoom a game opens with: the whole world, but no smaller than one knows its
 * maps by. The map of middling size decides, so that one small room makes nothing
 * large and one huge field nothing small.
 */
export function startZoom(laid: readonly SceneRect[], page: Size, isPhone = false): number {
  const sides = laid
    .filter(isDrawn)
    .map(({ w, h }) => Math.min(w, h))
    .sort((a, b) => a - b)
  const all = fitZoom(laid, page)
  if (sides.length === 0) return all
  const known = isPhone ? KNOWN_BY_PHONE : KNOWN_BY
  return clampAtlasZoom(Math.max(all, known / sides[Math.floor(sides.length / 2)]))
}

/** What the window shows with the whole world in its middle. Where that is too high, it begins below the header. */
export function viewOfAll(cards: readonly SceneRect[], page: Size): SceneRect {
  const all = boundsOf(cards)
  const y = Math.min(all.y + (all.h - page.h) / 2, all.y - EDGE.y)
  return { x: all.x + (all.w - page.w) / 2, y, ...page }
}

/** Where a window of `page` px begins that has `at` in its middle, or all from `from` to `to` if there is room for it. */
function around(at: number, [from, to]: readonly [from: number, to: number], page: number, edge: number): number {
  if (to - from + 2 * edge <= page) return (from + to - page) / 2
  return Math.max(from - edge, Math.min(at - page / 2, to + edge - page))
}

/**
 * What the window shows when a game is opened: the map it starts on in the
 * middle, as far as that does not show the empty edge of the world. On a narrow
 * window the maps one sees are in the middle of its height, not all there are.
 */
export function viewOfStart(cards: readonly SceneRect[], start: SceneRect, page: Size): SceneRect {
  const all = boundsOf(cards)
  const x = around(start.x + start.w / 2, [all.x, all.x + all.w], page.w, EDGE.x)
  const seen = boundsOf([start, ...cards.filter((card) => card.x < x + page.w && x < card.x + card.w)])
  const y = around(start.y + start.h / 2, [seen.y, seen.y + seen.h], page.h, EDGE.y)
  return { x, y, ...page }
}

/** The view after a zoom from `old` to `zoom` that keeps what lies under `point` of the window there. */
export function zoomedView(view: SceneRect, point: Point, old: number, zoom: number): SceneRect {
  const [x, y] = [((view.x + point.x) * zoom) / old - point.x, ((view.y + point.y) * zoom) / old - point.y]
  return { ...view, x, y }
}

/** The window of `page` px with the middle of `rect` in its middle. */
export function viewAround(rect: SceneRect, page: Size): SceneRect {
  return { x: rect.x + (rect.w - page.w) / 2, y: rect.y + (rect.h - page.h) / 2, ...page }
}

/** `view`, but not far beyond the last map; a world that is smaller than the window stays in its middle. */
export function settled(view: SceneRect, cards: readonly SceneRect[]): SceneRect {
  const all = boundsOf(cards)
  const along = (at: number, from: number, size: number, page: number) =>
    size + 2 * ROOM <= page ? from + (size - page) / 2 : Math.max(from - ROOM, Math.min(at, from + size + ROOM - page))
  return { ...view, x: along(view.x, all.x, all.w, view.w), y: along(view.y, all.y, all.h, view.h) }
}

/** The surface that has room for the world and for what the window shows of it, in card space. */
export function surfaceAround(cards: readonly SceneRect[], view: SceneRect): SceneRect {
  const all = boundsOf(cards)
  const [x, y] = [Math.floor(Math.min(all.x - ROOM, view.x)), Math.floor(Math.min(all.y - ROOM, view.y))]
  const right = Math.ceil(Math.max(all.x + all.w + ROOM, view.x + view.w))
  const bottom = Math.ceil(Math.max(all.y + all.h + ROOM, view.y + view.h))
  return { x, y, w: right - x, h: bottom - y }
}
