// Where the World page draws every map. The places saved with a game leave wide
// gaps, which once were there for cards that got no smaller. So the maps are
// drawn a number of times closer together than they are saved, each at its true
// size, and this is worked out once for a world and not for each zoom.
//
// Two spaces: **saved** places (`MapEditorData.atlasX/Y`), and **laid** ones, in
// the same unit (one is 8 game px), which the camera only has to scale. What is
// laid follows from the world alone and never from the window, so everybody who
// opens a game sees the same.

import { nearestFreePlace, sceneGeometry, type SceneBox, type SceneRect } from './atlas-canvas.geometry.ts'

/** A map as the layout reads it; `SampleScene` satisfies it. */
export interface LaidMap extends SceneBox {
  /** The cell at its top left. What is saved is where the cell (0,0) lies. */
  origin?: { x: number; y: number }
  /** Somebody put it there: a map nobody placed goes out of its way. */
  placed?: boolean
}

/** Room each map keeps free beside itself and, for its name, above. */
const AIR = { x: 5, y: 10 }

/** So much of that room may be missing: a saved place is a whole number. */
const SLACK = 1

/** A pair this much tighter than most does not decide for all; one of the two steps aside. */
const TIGHT = 0.7

interface Point {
  x: number
  y: number
}

/** From the cell (0,0) of a map to its corner. */
function cornerOffset({ origin, tilePx }: LaidMap): Point {
  return { x: (origin?.x ?? 0) * tilePx, y: (origin?.y ?? 0) * tilePx }
}

const finite = (value: number) => (Number.isFinite(value) ? value : 0)

/** Where the cell (0,0) of a map is saved. */
function savedAnchor(map: LaidMap): Point {
  const offset = cornerOffset(map)
  return { x: finite(map.x - offset.x), y: finite(map.y - offset.y) }
}

/** The corner of a map that is drawn `closer` than it is saved. */
function laidCorner(map: LaidMap, closer: number): Point {
  const [anchor, offset] = [savedAnchor(map), cornerOffset(map)]
  return { x: anchor.x / closer + offset.x, y: anchor.y / closer + offset.y }
}

/** The corner to save for a map that is drawn at `laid`: the other way round. */
export function savedCorner(map: LaidMap, laid: Point, closer: number): Point {
  const offset = cornerOffset(map)
  return {
    x: Math.round((laid.x - offset.x) * closer + offset.x),
    y: Math.round((laid.y - offset.y) * closer + offset.y),
  }
}

/**
 * How many times closer the maps of a world are drawn than they are saved. The
 * pair with the least room between its two decides for all, and nobody has to
 * step aside. Where that pair is much tighter than the others, it is what is
 * usual among the maps, so that two rooms side by side do not keep a whole world
 * apart. Never less than 1.
 */
export function closeness(maps: readonly LaidMap[]): number {
  const drawn = maps
    .map((map) => ({ at: savedAnchor(map), off: cornerOffset(map), ...sceneGeometry(map) }))
    .filter(({ w, h }) => w > 0 && h > 0)
  const each = drawn.map(() => Infinity)
  const until = (way: number, room: number) => (room > 0 ? way / room : Infinity)
  drawn.forEach((a, i) => {
    for (let j = i + 1; j < drawn.length; j += 1) {
      const b = drawn[j]
      const most = Math.max(
        until(b.at.x - a.at.x, a.w + AIR.x + a.off.x - b.off.x),
        until(a.at.x - b.at.x, b.w + AIR.x + b.off.x - a.off.x),
        until(b.at.y - a.at.y, a.h + AIR.y + a.off.y - b.off.y),
        until(a.at.y - b.at.y, b.h + AIR.y + b.off.y - a.off.y),
      )
      each[i] = Math.min(each[i], most)
      each[j] = Math.min(each[j], most)
    }
  })
  const sorted = each.filter(Number.isFinite).sort((a, b) => a - b)
  if (sorted.length === 0) return 1
  const usual = sorted[Math.floor(sorted.length / 2)]
  return Math.max(1, sorted[0] >= TIGHT * usual ? sorted[0] : usual)
}

/** The room of a map that is drawn at `rect`. */
const roomOf = ({ x, y, w, h }: SceneRect): SceneRect => ({ x, y: y - AIR.y, w: w + AIR.x, h: h + AIR.y })

/** Whether one lies on the other; a rounding error is no overlap. */
const isOn = (a: SceneRect, b: SceneRect) =>
  Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.001 &&
  Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.001

const ANYWHERE = { x: -Infinity, y: -Infinity }

/** `rect` where it is, or at the nearest place that keeps `gap` between its room and those of `others`. */
function freed(rect: SceneRect, others: readonly SceneRect[], gap: number): SceneRect {
  const room = roomOf(rect)
  const middle = { x: room.x + room.w / 2, y: room.y + room.h / 2 }
  const place = nearestFreePlace({ w: room.w, h: room.h }, middle, others.map(roomOf), { gap, min: ANYWHERE })
  return { ...rect, x: place.x, y: place.y + AIR.y }
}

/**
 * Where every map is drawn, in the order of `maps`. A map that would lie on
 * another steps aside, the smaller one of two, and one that nobody placed before
 * any other: so a map that is put on a free place stays exactly there.
 */
export function layMaps(maps: readonly LaidMap[], closer: number): SceneRect[] {
  const rects = maps.map((map) => ({ ...laidCorner(map, closer), ...sceneGeometry(map) }))
  const area = (index: number) => rects[index].w * rects[index].h
  const order = maps
    .map((_map, index) => index)
    .filter((index) => area(index) > 0)
    .sort((a, b) => Number(maps[b].placed ?? false) - Number(maps[a].placed ?? false) || area(b) - area(a))
  const laid: SceneRect[] = []
  for (const index of order) {
    rects[index] = freed(rects[index], laid, -SLACK)
    laid.push(rects[index])
  }
  return rects
}

/** Where a map that is let go at `rect` comes to lie among the `others`: right there, if that is free. */
export function droppedAt(rect: SceneRect, others: readonly SceneRect[]): SceneRect {
  return freed(rect, others, 0)
}

/** Where a new map of this size goes: as near to `middle` as the others leave room. */
export function newMapAt(size: { w: number; h: number }, middle: Point, others: readonly SceneRect[]): SceneRect {
  return droppedAt({ x: middle.x - size.w / 2, y: middle.y - size.h / 2, w: size.w, h: size.h }, others)
}

/** `rect` one `step` further to one side, or beyond what lies there. */
export function steppedAside(
  rect: SceneRect,
  [dx, dy]: readonly [dx: number, dy: number],
  step: number,
  others: readonly SceneRect[],
): SceneRect {
  const rooms = others.map(roomOf)
  const room = roomOf({ ...rect, x: rect.x + dx * step, y: rect.y + dy * step })
  // Each turn passes one of them, so there are no more turns than maps.
  for (let turn = 0; turn < rooms.length; turn += 1) {
    const inTheWay = rooms.find((other) => isOn(room, other))
    if (!inTheWay) break
    if (dx !== 0) room.x = dx > 0 ? inTheWay.x + inTheWay.w : inTheWay.x - room.w
    if (dy !== 0) room.y = dy > 0 ? inTheWay.y + inTheWay.h : inTheWay.y - room.h
  }
  return { ...rect, x: room.x, y: room.y + AIR.y }
}

/** A card that may have a name above it. */
export interface NamedCard {
  body: SceneRect
  /** The size of its name, with the gap below it. */
  name: { w: number; h: number }
  /** Its name comes before those of others. */
  isFirst?: boolean
}

/**
 * Which cards have room for their name; larger maps come first. A card is as wide
 * as its name, so it is the whole card that has to be free with it, or a press on
 * the map beside it would reach the wrong one.
 */
export function namesWithRoom(cards: readonly NamedCard[]): boolean[] {
  const taken = cards.map(({ body }) => body)
  const hasName = cards.map(() => false)
  const area = (index: number) => cards[index].body.w * cards[index].body.h
  const order = cards
    .map((_card, index) => index)
    .sort((a, b) => Number(cards[b].isFirst ?? false) - Number(cards[a].isFirst ?? false) || area(b) - area(a))
  for (const index of order) {
    const { body, name } = cards[index]
    const w = Math.max(name.w, body.w)
    const card = { x: body.x + (body.w - w) / 2, y: body.y - name.h, w, h: name.h + body.h }
    if (taken.some((other, at) => at !== index && isOn(card, other))) continue
    hasName[index] = true
    taken[index] = card
  }
  return hasName
}
