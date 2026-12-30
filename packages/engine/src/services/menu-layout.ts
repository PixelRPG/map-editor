import { largeUiScale, type UiViewport, uiScale } from '../utils/pixel-scale.ts'
import { type MenuSquareLayout, menuSquareRow } from './menu-square.ts'
import { PIXEL_LINE_HEIGHT } from './pixel-text.ts'
import { SKIN_ICON_SIZE, type SkinIcon } from './skin-sheet.ts'
import { type AdvanceFn, layoutText, measureText } from './text-layout.ts'
import { TOUCH_MIN_TARGET } from './touch-layout.ts'
import { overlaps, placeUi, type UiRect, uiSafeArea } from './ui-anchor.ts'
import type { UiInset } from './ui-inset.ts'

/** UI pixels. */
export const MENU_PADDING = 12
const MENU_TITLE_GAP = 8
const MENU_ROW_GAP = 4
/** Left and right of the words of a row; the mark of the selected one sits in it. */
const MENU_ROW_PADDING_X = 20
const MENU_ROW_PADDING_Y = 8
const MENU_ROW_MIN_WIDTH = 112
/** The square a row's picture stands in, and where it starts: right of the mark of the selected row. */
export const MENU_PICTURE_SIZE = 16
export const MENU_PICTURE_X = 14
/** Between an icon and the words after it. */
export const MENU_ICON_GAP = 3
/** The arrows at a value, half as wide as high, and between them and it. */
export const MENU_STEP_ARROW = { width: 4, height: 7 } as const
export const MENU_STEP_GAP = 8
/** A block of a value in steps. */
export const MENU_BLOCK_SIZE = 8
export const MENU_BLOCK_GAP = 2
/** A longer row would be hard to read across. */
const MENU_ROW_MAX_WIDTH = 320
/** The same on a page with a square, which has words beside it. */
const MENU_SQUARE_PAGE_MAX_WIDTH = 468

/** A page in the player's language. */
export interface MenuWords {
  readonly title?: string
  /** Rows have a picture, so all of them keep its place free. */
  readonly hasPictures?: boolean
  readonly rows: readonly {
    readonly label: string
    readonly value?: MenuLine['value']
    readonly details?: readonly { readonly icon?: SkinIcon; readonly text: string }[]
    readonly reason?: string
    /** How many fields a side of its square has, and what stands there without it. */
    readonly square?: { readonly fields: number; readonly instead: string }
  }[]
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

/** A line of a row, in the middle of it together with its icon. */
export interface MenuLine {
  readonly icon?: SkinIcon
  readonly text: string
  /** Drawn between two arrows, in place of `text`. */
  readonly value?: { readonly level: number; readonly of: number } | { readonly text: string }
}

export interface MenuRowLayout {
  readonly label: readonly string[]
  readonly details: readonly MenuLine[]
  readonly reason: readonly string[]
  /** UI pixels from the top of the first row. */
  readonly top: number
  /** UI pixels. */
  readonly height: number
  /** Absent also where the row has one and there is no room for it. */
  readonly square?: MenuSquareLayout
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
  const hasSquare = words.rows.some(({ square }) => square)
  const widestRow = hasSquare ? MENU_SQUARE_PAGE_MAX_WIDTH : MENU_ROW_MAX_WIDTH
  const rowRoom = Math.max(target, Math.min(widestRow, safe.width - 2 * MENU_PADDING))
  const title = wrap(words.title, rowRoom, 2, advance)
  const titleHeight = title.length > 0 ? title.length * PIXEL_LINE_HEIGHT + MENU_TITLE_GAP : 0
  const chrome = { width: 2 * MENU_PADDING, height: 2 * MENU_PADDING + titleHeight }

  // On both sides, so the words stay in the middle.
  const paddingX = MENU_ROW_PADDING_X + (words.hasPictures ? MENU_PICTURE_SIZE : 0)
  const room = safe.height - chrome.height
  const usual = layRows(words, rowRoom - 2 * paddingX, target, room, advance)
  const rows = hasSquare ? withSquare(usual, words, rowRoom, room, advance) : usual
  const size = {
    width: Math.max(
      widest(title, advance),
      target,
      rows.some(({ square }) => square) ? rowRoom : 0,
      Math.min(rowRoom, Math.max(MENU_ROW_MIN_WIDTH, widestLine(rows.flatMap(menuRowLines), advance) + 2 * paddingX)),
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

/** A UI pixel of so many CSS pixels makes words that are easy to read: 22 of them high. */
const EASY_TO_READ = 2

/**
 * {@link menuLayout} for a page that has the screen to itself: where its words
 * would be small, larger as long as every row is still there and nothing that
 * stood in one line needs two.
 */
export function roomyMenuLayout(request: MenuLayoutRequest, words: MenuWords, advance: AdvanceFn): MenuLayout {
  const usual = menuLayout(request, words, advance)
  if (usual.k / request.ratio >= EASY_TO_READ) return usual
  const k = largeUiScale(request.viewport)
  const large = menuLayout({ ...request, viewport: { ...request.viewport, k } }, words, advance)
  return large.lastFirst === 0 && linesOf(large) === linesOf(usual) ? large : usual
}

function linesOf({ title, rows }: MenuLayout): number {
  return title.length + rows.reduce((lines, row) => lines + menuRowLines(row).length, 0)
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

/** Where a press up or down leads: the row the cursor is on then, and the first one shown. */
export interface MenuStep {
  readonly cursor: number
  readonly first: number
}

/**
 * One press down (`by` 1) or up (-1). The cursor goes to the next row that
 * `isStop`, around the ends. Words it would jump over unseen are shown first,
 * a row per press, and it may be out of sight meanwhile.
 */
export function menuStep(layout: MenuLayout, at: MenuStep, by: -1 | 1, isStop: (row: number) => boolean): MenuStep {
  const { cursor } = at
  const { lastFirst, rows } = layout
  const first = Math.min(at.first, lastFirst)
  const end = first + menuRowsShown(layout, first)
  const isBehind = by > 0 ? cursor >= end : cursor < first
  let next = isStop(cursor) && isBehind ? cursor : cursor + by
  while (next >= 0 && next < rows.length && !isStop(next)) next += by

  if (next >= 0 && next < rows.length) {
    const shows = menuFirstFor(layout, first, next)
    const skipsWords = by > 0 ? shows > end : shows + menuRowsShown(layout, shows) < first
    return skipsWords ? { cursor, first: first + by } : { cursor: next, first: shows }
  }
  if (by > 0 ? first < lastFirst : first > 0) return { cursor, first: first + by }

  const stops = rows.flatMap((_, row) => (isStop(row) ? [row] : []))
  const around = by > 0 ? stops[0] : stops[stops.length - 1]
  if (around === undefined) return { cursor, first: by > 0 ? 0 : lastFirst }
  // From the end where the words are, unless the row would be out of sight there.
  if (by > 0) return { cursor: around, first: menuFirstFor(layout, 0, around) }
  return { cursor: around, first: around === cursor ? lastFirst : menuFirstFor(layout, lastFirst, around) }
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
  if (!text || maxLines < 1) return []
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
  return rows.map(({ label: own, value, details = [], reason, square }) => {
    // Laid as if there were no room for the square; `withSquare` puts it in.
    const label = square?.instead ?? own
    // Everything below the label has a line kept for it, as long as there are any.
    let below = Math.min((value ? 1 : 0) + details.length + (reason ? 1 : 0), maxLines - 1)
    const labelLines = wrap(label, maxWidth, maxLines - below, advance)
    const valueLines: MenuLine[] = value ? [{ text: '', value }] : []
    if (value) below--
    let left = maxLines - labelLines.length - valueLines.length
    const room = () => Math.max(0, left - --below)
    const detailLines = details.flatMap(({ icon, text }) => {
      const before = icon ? SKIN_ICON_SIZE + MENU_ICON_GAP : 0
      const lines = wrap(text, maxWidth - before, room(), advance)
      left -= lines.length
      return lines.map((line, i): MenuLine => (icon && i === 0 ? { icon, text: line } : { text: line }))
    })
    const reasonLines = wrap(reason, maxWidth, left, advance)
    const text = (labelLines.length + valueLines.length + detailLines.length + reasonLines.length) * PIXEL_LINE_HEIGHT
    const height = Math.max(target, text + 2 * MENU_ROW_PADDING_Y)
    const row = { label: labelLines, details: [...valueLines, ...detailLines], reason: reasonLines, top, height }
    top += row.height + MENU_ROW_GAP
    return row
  })
}

/** `rows` with the square in its row, which has all that the others leave: once all of them, else those above it. */
function withSquare(
  rows: readonly MenuRowLayout[],
  { rows: words }: MenuWords,
  width: number,
  room: number,
  advance: AdvanceFn,
): readonly MenuRowLayout[] {
  const at = words.findIndex(({ square }) => square)
  const { label, details = [], square } = words[at]
  if (!square) return rows
  const { top, height } = rows[at]
  const row = menuSquareRow({
    fields: square.fields,
    words: [label, ...details.map(({ text }) => text)],
    width,
    room: { withAll: room - (end(rows) - height), alone: room - top },
    wrap: (text, most) => wrap(text, most, 9, advance),
  })
  if (!row) return rows
  const drawn = { ...rows[at], label: row.lines, details: [], reason: [], height: row.height, square: row.square }
  const moved = row.height - height
  return rows.map((one, i) => (i < at ? one : i === at ? drawn : { ...one, top: one.top + moved }))
}

const bottom = ({ top, height }: MenuRowLayout): number => top + height
const end = (rows: readonly MenuRowLayout[]): number => (rows.length > 0 ? bottom(rows[rows.length - 1]) : 0)
const widest = (lines: readonly string[], advance: AdvanceFn): number =>
  Math.ceil(lines.reduce((width, line) => Math.max(width, measureText(line, advance)), 0))
const widestLine = (lines: readonly MenuLine[], advance: AdvanceFn): number =>
  lines.reduce((width, line) => Math.max(width, menuLineWidth(line, advance)), 0)

/** Every line of a row from the top. */
export function menuRowLines({ label, details, reason }: MenuRowLayout): readonly MenuLine[] {
  return [...label.map((text) => ({ text })), ...details, ...reason.map((text) => ({ text }))]
}

/** UI pixels, with the icon. */
export function menuLineWidth({ icon, text, value }: MenuLine, advance: AdvanceFn): number {
  if (value) {
    const inner =
      'text' in value
        ? Math.ceil(measureText(value.text, advance))
        : value.of * (MENU_BLOCK_SIZE + MENU_BLOCK_GAP) - MENU_BLOCK_GAP
    return inner + 2 * (MENU_STEP_ARROW.width + MENU_STEP_GAP)
  }
  return (icon ? SKIN_ICON_SIZE + MENU_ICON_GAP : 0) + Math.ceil(measureText(text, advance))
}
