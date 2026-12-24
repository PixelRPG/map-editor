import { DIALOGUE_TAB_HEIGHT, type DialogueGeometry } from './dialogue-layout.ts'
import { PIXEL_LINE_HEIGHT } from './pixel-text.ts'
import { type AdvanceFn, layoutText, measureText } from './text-layout.ts'
import { overlaps, type UiRect } from './ui-anchor.ts'

/**
 * Where the `ask` rows sit: a stack above the text box (below one that hangs
 * at the top), as wide as the box or a column at one side, and less beside the
 * pause button. Sizes are UI pixels (× `k` for device pixels); the position of the
 * stack follows the box, so it clears the same bottom inset. Pure.
 */

/** A row is this tall wherever there is room: a finger-sized target at every `k`. */
export const ASK_ROW_MIN_HEIGHT = 44
export const ASK_ROW_PADDING_X = 14
export const ASK_ROW_PADDING_Y = 6
export const ASK_ROW_GAP = 6
/** Gap between the stack and the box under it. */
export const ASK_STACK_GAP = 4
/** A label longer than this many lines is cut, so four rows always fit a phone. Not the chosen one. */
export const ASK_ROW_MAX_LINES = 3
/** Between the rows and what they stand beside. */
const BESIDE_GAP = 4
/** Narrower rows than this hold hardly a word; better to cover what is in the way. */
const MIN_BESIDE_WIDTH = 96
/** Gap between rows that had to be made smaller. */
const TIGHT_GAP = 2
/** Over and under the words of a low row. */
const LOW_PADDING_Y = 2
/** What a cut label ends in; the built-in font, which draws every row, has it. */
const CUT_MARK = '…'

export interface AskRowLayout {
  readonly index: number
  readonly lines: readonly string[]
  /** Device pixels, top-left of the row on the drawing surface. */
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface AskLayout {
  readonly rows: readonly AskRowLayout[]
  /** Bounding rectangle of the stack, device pixels. */
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  /** False when even the smallest rows have no room beside the box's edge and cover it. */
  readonly fits: boolean
  /** How many answers end in "…". */
  readonly cut: number
}

/**
 * Rows for `labels`, stacked from the box `geometry` describes towards the middle. Where
 * the full-sized stack would leave the safe area, in a low window or a small
 * fixed picture, the rows get smaller and lose lines instead, down to one
 * line each; a stack without room even for that covers the box. A label that
 * lost lines ends in "…". The `chosen` row is the last to lose any: it takes the
 * lines the others give up, to be read in full before it is picked.
 *
 * A stack that would reach one of `keepOff` (device pixels: the pause button,
 * the coin counter and the other HUD slots) stands beside it, all rows equally
 * narrow, so that every tap means one thing.
 */
export function askLayout(
  geometry: DialogueGeometry,
  labels: readonly string[],
  advance: (char: string) => number,
  keepOff: readonly UiRect[] = [],
  chosen: number | null = null,
): AskLayout {
  const { k, rowsX: originX, rowsWidth } = geometry
  let left = 0
  let right = rowsWidth
  let inTheWay = keepOff
  for (;;) {
    const layout = stack(geometry, labels, advance, { x: originX + left * k, width: right - left }, chosen)
    const hit = inTheWay.find((rect) => layout.rows.some((row) => overlaps(row, rect)))
    if (!hit) return layout
    const before = Math.floor((hit.x - originX) / k) - BESIDE_GAP
    const after = Math.ceil((hit.x + hit.width - originX) / k) + BESIDE_GAP
    if (Math.max(before - left, right - after) < MIN_BESIDE_WIDTH) inTheWay = inTheWay.filter((rect) => rect !== hit)
    else if (before - left >= right - after) right = before
    else left = after
  }
}

/** The rows in `span`: its left edge in device pixels, its width in UI pixels. */
function stack(
  geometry: DialogueGeometry,
  labels: readonly string[],
  advance: (char: string) => number,
  span: { readonly x: number; readonly width: number },
  chosen: number | null,
): AskLayout {
  const k = geometry.k
  const maxWidth = span.width - 2 * ASK_ROW_PADDING_X
  const whole = labels.map((label) => {
    const page = layoutText(label, { maxWidth, maxLines: Number.MAX_SAFE_INTEGER, advance })[0]
    return page?.lines ?? ['']
  })
  const wrapped = whole.map((lines, i) => (i === chosen ? [...lines] : lines.slice(0, ASK_ROW_MAX_LINES)))
  const heights = wrapped.map((lines) =>
    geometry.rowsLow
      ? lines.length * PIXEL_LINE_HEIGHT + 2 * LOW_PADDING_Y
      : Math.max(ASK_ROW_MIN_HEIGHT, lines.length * PIXEL_LINE_HEIGHT + 2 * ASK_ROW_PADDING_Y),
  )
  const gaps = Math.max(0, labels.length - 1)
  const roomyGap = geometry.rowsLow ? TIGHT_GAP : ASK_ROW_GAP
  const below = geometry.edge === 'top'
  const boxBottom = geometry.originY + (DIALOGUE_TAB_HEIGHT + geometry.boxHeight) * k
  const free = below ? geometry.safeBottom - boxBottom : geometry.originY - geometry.safeTop
  const room = Math.floor(free / k) - ASK_STACK_GAP
  const roomy = sum(heights) + gaps * roomyGap <= room
  const fits = roomy || labels.length * PIXEL_LINE_HEIGHT + gaps * TIGHT_GAP <= room
  const covered = ASK_STACK_GAP + DIALOGUE_TAB_HEIGHT + geometry.boxHeight
  const gap = roomy ? roomyGap : TIGHT_GAP
  if (!roomy) tighten(wrapped, heights, (fits ? room : room + covered) - gaps * TIGHT_GAP, chosen)
  const cut = wrapped.filter((lines, i) => lines.length < whole[i].length)
  for (const lines of cut) lines.push(marked(lines.pop() ?? '', maxWidth, advance))
  const total = sum(heights) + gaps * gap
  const gapToBox = (fits ? ASK_STACK_GAP : ASK_STACK_GAP - covered) * k
  const top = below ? boxBottom + gapToBox : geometry.originY - gapToBox - total * k
  let y = top
  const rows = wrapped.map((lines, index): AskRowLayout => {
    const row = { index, lines, x: span.x, y, width: span.width * k, height: heights[index] * k }
    y += (heights[index] + gap) * k
    return row
  })
  return {
    rows,
    x: span.x,
    y: top,
    width: span.width * k,
    height: total * k,
    fits,
    cut: cut.length,
  }
}

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0)

/** `line` with the mark that more would follow, shortened until both fit `maxWidth`. */
function marked(line: string, maxWidth: number, advance: AdvanceFn): string {
  const letters = [...line]
  const text = () => `${letters.join('').trimEnd()}${CUT_MARK}`
  while (letters.length > 0 && measureText(text(), advance) > maxWidth) letters.pop()
  return text()
}

/** Cut `lines` and `heights` down in place until the rows together are at most `room` UI pixels high. */
function tighten(lines: string[][], heights: number[], room: number, chosen: number | null): void {
  const text = () => lines.reduce((total, row) => total + row.length, 0) * PIXEL_LINE_HEIGHT
  while (text() > room) {
    const longestOf = (rows: string[][]) => rows.reduce((a, b) => (b.length > a.length ? b : a), [])
    let longest = longestOf(lines.filter((_, i) => i !== chosen))
    if (longest.length <= 1) longest = longestOf(lines)
    if (longest.length <= 1) break
    longest.pop()
  }
  // Even, so the text stays on whole UI pixels.
  const spare = 2 * Math.floor(Math.max(0, room - text()) / lines.length / 2)
  for (const [i, row] of lines.entries()) heights[i] = Math.min(heights[i], row.length * PIXEL_LINE_HEIGHT + spare)
}

/** The row under the device-pixel point (x, y), or -1. */
export function hitRow(layout: AskLayout, x: number, y: number): number {
  for (const row of layout.rows) {
    if (x >= row.x && x < row.x + row.width && y >= row.y && y < row.y + row.height) return row.index
  }
  return -1
}

/** Y offset in UI pixels of the first text line inside a row of `lines` lines. */
export function rowTextTop(height: number, lines: number): number {
  return (height - lines * PIXEL_LINE_HEIGHT) / 2
}
