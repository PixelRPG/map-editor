/**
 * Pure camera arithmetic for a run.
 *
 * A run has to frame the map without the editor's chrome helping: the
 * player is followed, but the view must never show the void outside the
 * map, and a map smaller than the view has to sit in the MIDDLE of it
 * rather than against one edge. Excalibur's own
 * `LimitCameraBoundsStrategy` gets the first half right and has no case
 * for the second — both its branches push the focus to
 * `left + halfDrawWidth`, which on a map narrower than the view parks
 * the room off to one side.
 *
 * The maths lives here, free of `excalibur` and `gi://`, because the
 * camera is one of the few things the headless capture harness cannot
 * assert about: see `runtime/play-camera.strategy.ts` for the thin
 * adapter that feeds it the live engine's numbers.
 *
 * See `docs/design/ui-redesign/REDESIGN.md` § 4.6 for the behaviour
 * these implement.
 */

import { deviceViewport, pixelScale } from './pixel-scale.ts'

/** A world-space extent in pixels — the size of the map or of the view. */
export interface Extent {
  readonly width: number
  readonly height: number
}

/** Where the map lies in the world. */
export interface MapArea extends Extent {
  /** World x and y of its top left corner. Absent = 0. */
  readonly left?: number
  readonly top?: number
}

/** A world-space point. Deliberately not excalibur's `Vector`. */
export interface Focus {
  readonly x: number
  readonly y: number
}

/**
 * The smallest window on the world a fresh run should open with.
 *
 * Stated in tiles rather than as a zoom factor so the promise survives
 * a change of tile size: a 16 px-tile map and a 32 px-tile map both
 * open showing a room someone can play in, not four tiles of floor.
 */
export const PLAY_MIN_TILES = {
  columns: 15,
  rows: 10,
} as const

/**
 * The largest a tile gets to keep the edge of the map off the screen, in
 * logical pixels: about a thumb. Larger ones would leave too little to see.
 */
const PLAY_MAX_TILE = 48

/** What {@link playSteps} needs to know about the window and the map. */
export interface PlayStepsRequest {
  /** Size of the drawing surface in logical pixels, before zoom. */
  readonly resolution: Extent
  /** Device pixels per logical pixel (fractional at 125 % / 150 %). Defaults to 1. */
  readonly pixelRatio?: number
  /** Size of the whole map in world pixels. */
  readonly map: Extent
  /** Size of one tile in world pixels. */
  readonly tile: Extent
  /** Largest camera zoom, in logical pixels per game pixel. */
  readonly maxZoom: number
}

/** The zoom steps of a run, in whole device pixels per game pixel. */
export interface PlaySteps {
  /** Where the camera rests by itself. */
  readonly rest: number
  /** How far the player may zoom out and in. */
  readonly min: number
  readonly max: number
}

/**
 * Keep a camera focus inside the map on one axis.
 *
 * Three cases, and the middle one is the whole reason this file exists:
 *
 * - no usable numbers → leave the focus alone (a map that has not
 *   loaded yet must not yank the camera to the origin)
 * - the view is at least as big as the map → centre the map, so the
 *   empty margin is split evenly instead of all landing on one side
 * - otherwise → clamp so neither edge of the view leaves the map
 */
export function clampCameraAxis(focus: number, mapSize: number, viewSize: number, mapStart = 0): number {
  if (!(mapSize > 0) || !(viewSize > 0) || !Number.isFinite(focus)) return focus
  if (viewSize >= mapSize) return mapStart + mapSize / 2
  const half = viewSize / 2
  return Math.min(Math.max(focus, mapStart + half), mapStart + mapSize - half)
}

/**
 * {@link clampCameraAxis} for a camera at rest on step `k`: the edge of the
 * view also lands on a whole device pixel, so every tile edge does. The hero's
 * own position is rounded the same way, which keeps them from wobbling against
 * a camera that follows in whole pixels.
 */
export function restCameraAxis(focus: number, mapSize: number, viewSize: number, k: number, mapStart = 0): number {
  if (!(viewSize > 0) || !Number.isFinite(focus)) return focus
  const view = Math.round(viewSize * k)
  const map = mapSize * k
  const start = mapStart * k
  let edge = Math.round(focus * k) - Math.floor(view / 2)
  if (map > 0) {
    edge = view >= map ? start + Math.floor((map - view) / 2) : Math.min(Math.max(edge, start), start + map - view)
  }
  return (edge + view / 2) / k
}

/** Apply the per-axis rule of {@link clampCameraAxis} to a camera focus. */
export function clampCameraFocus(focus: Focus, map: MapArea, view: Extent): Focus {
  return {
    x: clampCameraAxis(focus.x, map.width, view.width, map.left),
    y: clampCameraAxis(focus.y, map.height, view.height, map.top),
  }
}

/**
 * How far along an eased camera move is, 0 to 1: slow start, slow stop. A
 * duration of 0 (or an unusable one) is a jump, so it is always 1.
 */
export function easeProgress(elapsedMs: number, durationMs: number): number {
  if (!(durationMs > 0) || elapsedMs >= durationMs) return 1
  const t = Math.max(0, elapsedMs / durationMs)
  return t * t * (3 - 2 * t)
}

/** How long the zoom of a run takes from one step to another. */
export const PLAY_ZOOM_MS = 200

/**
 * The scale of a zoom transition `elapsedMs` after it started: fast start,
 * slow stop, interpolated in log space so that equal times look like equal
 * changes. From {@link PLAY_ZOOM_MS} on it is `to`, exactly.
 */
export function transitionScale(from: number, to: number, elapsedMs: number): number {
  if (elapsedMs >= PLAY_ZOOM_MS || !(from > 0)) return to
  const left = 1 - Math.max(0, elapsedMs) / PLAY_ZOOM_MS
  return to * (from / to) ** (left * left * left)
}

/**
 * The zoom at which the whole map just fits the view, with `margin` (a
 * fraction of the view, per side) left empty. `0` when either extent is
 * unusable. The single rule for "whole map in view": a run's floor and the
 * editor's first framing of a map both read it.
 */
export function wholeMapZoom(view: Extent, map: Extent, margin = 0): number {
  if (!(map.width > 0) || !(map.height > 0) || !(view.width > 0) || !(view.height > 0)) return 0
  const usable = 1 - 2 * Math.min(0.4, Math.max(0, margin))
  return Math.min((view.width * usable) / map.width, (view.height * usable) / map.height)
}

/**
 * The step at which `map` leaves no border on `viewport`, or the `largest` one
 * where it would take more. 0 for a map that is whole at `roomy` and cannot
 * fill the screen: coming nearer would only cut it off.
 */
function fillingStep(viewport: Extent, map: Extent, roomy: number, largest: number): number {
  if (!(map.width > 0) || !(map.height > 0) || !(largest >= 1)) return 0
  const filling = Math.ceil(Math.max(viewport.width / map.width, viewport.height / map.height))
  const most = Math.floor(largest)
  const isWhole = map.width * roomy <= viewport.width && map.height * roomy <= viewport.height
  return filling > most && isWhole ? 0 : Math.min(filling, most)
}

/**
 * The steps a run may stand on for this window and map.
 *
 * Two wishes pull against each other. Show at least
 * {@link PLAY_MIN_TILES}, so the run reads as a game rather than as a
 * tile inspector — more magnification means fewer tiles, so that is a
 * ceiling. And never zoom out past the whole map, because every pixel
 * beyond it is void — that is a floor, and it wins on a map smaller
 * than the tile budget.
 *
 * Rounding is DOWN. Then a phone held upright still has more room above and
 * below than the map has rows, so the picture comes nearer until the map fills
 * the screen and the camera follows, with tiles up to {@link PLAY_MAX_TILE}. A
 * map that is too small even for that is shown whole, with a border.
 *
 * The player may go one step either side of the answer, but the floor holds
 * for them too.
 *
 * The editor's own zoom is deliberately not consulted.
 */
export function playSteps(request: PlayStepsRequest): PlaySteps {
  const { resolution, map, tile, maxZoom } = request
  const ratio = request.pixelRatio ?? 1
  const viewport = deviceViewport(resolution, ratio)
  const budget = { width: PLAY_MIN_TILES.columns * tile.width, height: PLAY_MIN_TILES.rows * tile.height }
  const ceiling = Math.max(1, Math.floor(maxZoom * ratio))
  const wholeMap = Math.min(ceiling, pixelScale({ viewport, content: map }))
  const roomy = Math.min(ceiling, Math.max(wholeMap, pixelScale({ viewport, content: budget })))
  const rest = Math.max(
    roomy,
    Math.min(ceiling, fillingStep(viewport, map, roomy, (PLAY_MAX_TILE * ratio) / Math.max(tile.width, tile.height))),
  )
  return { rest, min: Math.max(wholeMap, rest - 1), max: Math.min(ceiling, rest + 1) }
}
