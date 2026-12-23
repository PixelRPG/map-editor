import { type UiViewport, uiScale } from '../utils/pixel-scale.ts'
import { PIXEL_LINE_HEIGHT } from './pixel-text.ts'
import { type AdvanceFn, layoutText, measureText } from './text-layout.ts'
import { TOUCH_MIN_TARGET } from './touch-layout.ts'
import { overlaps, placeUi, type UiRect, uiSafeArea } from './ui-anchor.ts'
import type { UiInset } from './ui-inset.ts'

/** UI pixels. */
export const MENU_PADDING = 12
export const MENU_TITLE_GAP = 8
export const MENU_ROW_GAP = 4
/** Left and right of the words of a row; the mark of the selected one sits in it. */
export const MENU_ROW_PADDING_X = 20
export const MENU_ROW_PADDING_Y = 8
export const MENU_ROW_MIN_WIDTH = 112
/** A longer row would be hard to read across. */
export const MENU_ROW_MAX_WIDTH = 320

/** A page in the player's language. */
export interface MenuWords {
  readonly title?: string
  readonly rows: readonly { readonly label: string; readonly reason?: string }[]
}

export interface MenuLayoutRequest {
  /** Device pixels, like `inset`. */
  readonly viewport: UiViewport
  readonly inset?: Partial<UiInset>
  /** Device pixels per CSS pixel. */
  readonly ratio: number
  /** What the host covers, in UI pixels. */
  readonly reserved?: readonly UiRect[]
}

export interface MenuRowLayout {
  readonly label: readonly string[]
  readonly reason: readonly string[]
  /** UI pixels from the top of the first row. */
  readonly top: number
  /** UI pixels. */
  readonly height: number
}

export interface MenuLayout {
  /** Device pixels per UI pixel. */
  readonly k: number
  /** Device pixels on the drawing surface. */
  readonly window: UiRect
  /** Where the rows are shown, in device pixels. */
  readonly list: UiRect
  readonly title: readonly string[]
  readonly rows: readonly MenuRowLayout[]
  /** The first row shown when the page is moved to its end; 0 when all rows are on screen. */
  readonly lastFirst: number
}

/**
 * A title over rows of one width in the middle of the safe area, off
 * everything `reserved` where there is room. Every row is a finger's target
 * high or higher. Where not all of them fit, the window shows as many as do,
 * at least one, and whole rows move through it. Pure.
 */
export function menuLayout(request: MenuLayoutRequest, words: MenuWords, advance: AdvanceFn): MenuLayout {
  const { viewport, inset, ratio, reserved = [] } = request
  const k = uiScale(viewport)
  const { safe, originX, originY } = uiSafeArea(viewport, k, inset)
  const target = Math.ceil((TOUCH_MIN_TARGET * ratio) / k)
  const rowRoom = Math.max(target, Math.min(MENU_ROW_MAX_WIDTH, safe.width - 2 * MENU_PADDING))
  const title = wrap(words.title, rowRoom, 2, advance)
  const titleHeight = title.length > 0 ? title.length * PIXEL_LINE_HEIGHT + MENU_TITLE_GAP : 0
  const chrome = { width: 2 * MENU_PADDING, height: 2 * MENU_PADDING + titleHeight }

  const rows = layRows(words, rowRoom - 2 * MENU_ROW_PADDING_X, target, safe.height - chrome.height, advance)
  const lines = rows.flatMap(({ label, reason }) => [...label, ...reason])
  const size = {
    width: Math.max(
      widest(title, advance),
      target,
      Math.min(rowRoom, Math.max(MENU_ROW_MIN_WIDTH, widest(lines, advance) + 2 * MENU_ROW_PADDING_X)),
    ),
    height: 0,
  }

  const tallest = rows.reduce((height, row) => Math.max(height, row.height), 0)
  let at = safe
  for (let shown = rows.length; shown >= Math.min(1, rows.length); shown--) {
    const last = rows[shown - 1]
    size.height = last ? Math.max(tallest, last.top + last.height) : 0
    const window = { width: size.width + chrome.width, height: size.height + chrome.height }
    at = placeUi('center', window, { x: 0, y: 0 }, safe, reserved)
    if (window.height <= safe.height && !reserved.some((rect) => overlaps(at, rect))) break
  }

  const device = (rect: UiRect): UiRect => ({
    x: originX + rect.x * k,
    y: originY + rect.y * k,
    width: rect.width * k,
    height: rect.height * k,
  })
  return {
    k,
    window: device(at),
    list: device({
      ...size,
      x: at.x + Math.floor((at.width - size.width) / 2),
      y: at.y + MENU_PADDING + titleHeight,
    }),
    title,
    rows,
    lastFirst: Math.max(
      0,
      rows.findIndex((row) => end(rows) - row.top <= size.height),
    ),
  }
}

/** How many rows from `first` on are shown, each of them whole. */
export function menuRowsShown({ rows, list, k }: MenuLayout, first: number): number {
  let count = 0
  while (first + count < rows.length && bottom(rows[first + count]) - rows[first].top <= list.height / k) count++
  return count
}

/** Where row `index` is while `first` is the first one shown, in device pixels. */
export function menuRowRect({ rows, list, k }: MenuLayout, index: number, first: number): UiRect {
  const { top, height } = rows[index]
  return { x: list.x, y: list.y + (top - rows[first].top) * k, width: list.width, height: height * k }
}

/** The first row to show so that `index` is on screen, moving as little as it can. */
export function menuFirstFor(layout: MenuLayout, first: number, index: number): number {
  let next = Math.max(0, Math.min(first, index, layout.lastFirst))
  while (next < layout.lastFirst && next + menuRowsShown(layout, next) <= index) next++
  return next
}

/** The first row to show once a finger has moved the rows `distance` device pixels down from `first`. */
export function menuFirstDragged({ rows, k, lastFirst }: MenuLayout, first: number, distance: number): number {
  const wanted = (rows[first]?.top ?? 0) - distance / k
  let next = 0
  for (let i = 1; i <= lastFirst; i++) {
    if (Math.abs(rows[i].top - wanted) < Math.abs(rows[next].top - wanted)) next = i
  }
  return next
}

/** Lines of `text`, cut after `maxLines` of them. */
function wrap(text: string | undefined, maxWidth: number, maxLines: number, advance: AdvanceFn): readonly string[] {
  if (!text) return []
  return layoutText(text, { maxWidth: Math.max(1, maxWidth), maxLines, advance })[0]?.lines ?? []
}

/** Rows without a place yet. In a low picture a row loses lines before it gets higher than the `room` there is. */
function layRows(
  { rows }: MenuWords,
  maxWidth: number,
  target: number,
  room: number,
  advance: AdvanceFn,
): readonly MenuRowLayout[] {
  const maxLines = Math.max(2, Math.floor((room - 2 * MENU_ROW_PADDING_Y) / PIXEL_LINE_HEIGHT))
  let top = 0
  return rows.map(({ label, reason }) => {
    const labelLines = wrap(label, maxWidth, reason ? maxLines - 1 : maxLines, advance)
    const reasonLines = wrap(reason, maxWidth, maxLines - labelLines.length, advance)
    const text = (labelLines.length + reasonLines.length) * PIXEL_LINE_HEIGHT
    const row = { label: labelLines, reason: reasonLines, top, height: Math.max(target, text + 2 * MENU_ROW_PADDING_Y) }
    top += row.height + MENU_ROW_GAP
    return row
  })
}

const bottom = ({ top, height }: MenuRowLayout): number => top + height
const end = (rows: readonly MenuRowLayout[]): number => (rows.length > 0 ? bottom(rows[rows.length - 1]) : 0)
const widest = (lines: readonly string[], advance: AdvanceFn): number =>
  Math.ceil(lines.reduce((width, line) => Math.max(width, measureText(line, advance)), 0))
