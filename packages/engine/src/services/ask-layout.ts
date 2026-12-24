import { DIALOGUE_TAB_HEIGHT, type DialogueGeometry } from './dialogue-layout.ts'
import { PIXEL_LINE_HEIGHT } from './pixel-text.ts'
import { layoutText } from './text-layout.ts'
import { overlaps, type UiRect } from './ui-anchor.ts'

/**
 * Where the `ask` rows sit: a stack above the text box, as wide as the
 * box, or less beside the pause button. Sizes are UI pixels (× `k` for device pixels); the position of the
 * stack follows the box, so it clears the same bottom inset. Pure.
 */

/** A row is this tall wherever there is room: a finger-sized target at every `k`. */
export const ASK_ROW_MIN_HEIGHT = 44
export const ASK_ROW_PADDING_X = 14
export const ASK_ROW_PADDING_Y = 6
export const ASK_ROW_GAP = 6
/** Gap between the stack and the box under it. */
export const ASK_STACK_GAP = 4
/** A label longer than this many lines is cut, so four rows always fit a phone. */
export const ASK_ROW_MAX_LINES = 3
/** Between the rows and what they stand beside. */
const BESIDE_GAP = 4
/** Narrower rows than this hold hardly a word; better to cover what is in the way. */
const MIN_BESIDE_WIDTH = 96
/** Gap between rows that had to be made smaller. */
const TIGHT_GAP = 2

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
  /** False when even the smallest rows have no room above the box and cover it. */
  readonly fits: boolean
}

/**
 * Rows for `labels`, stacked upwards from the box `geometry` describes. Where
 * the full-sized stack would leave the safe area, in a low window or a small
 * fixed picture, the rows get smaller and lose lines instead, down to one
 * line each; a stack without room even for that covers the box.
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
): AskLayout {
  const { k, originX, boxWidth } = geometry
  let left = 0
  let right = boxWidth
  let inTheWay = keepOff
  for (;;) {
    const layout = stack(geometry, labels, advance, { x: originX + left * k, width: right - left })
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
): AskLayout {
  const k = geometry.k
  const maxWidth = span.width - 2 * ASK_ROW_PADDING_X
  const wrapped = labels.map((label) => {
    const page = layoutText(label, { maxWidth, maxLines: ASK_ROW_MAX_LINES, advance })[0]
    return [...(page?.lines ?? [''])]
  })
  const heights = wrapped.map((lines) =>
    Math.max(ASK_ROW_MIN_HEIGHT, lines.length * PIXEL_LINE_HEIGHT + 2 * ASK_ROW_PADDING_Y),
  )
  const gaps = Math.max(0, labels.length - 1)
  const above = Math.floor((geometry.originY - geometry.safeTop) / k) - ASK_STACK_GAP
  const roomy = sum(heights) + gaps * ASK_ROW_GAP <= above
  const fits = roomy || labels.length * PIXEL_LINE_HEIGHT + gaps * TIGHT_GAP <= above
  const covered = ASK_STACK_GAP + DIALOGUE_TAB_HEIGHT + geometry.boxHeight
  const gap = roomy ? ASK_ROW_GAP : TIGHT_GAP
  if (!roomy) tighten(wrapped, heights, (fits ? above : above + covered) - gaps * TIGHT_GAP)
  const total = sum(heights) + gaps * gap
  const top = geometry.originY - ((fits ? ASK_STACK_GAP : ASK_STACK_GAP - covered) + total) * k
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
  }
}

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0)

/** Cut `lines` and `heights` down in place until the rows together are at most `room` UI pixels high. */
function tighten(lines: string[][], heights: number[], room: number): void {
  const text = () => lines.reduce((total, row) => total + row.length, 0) * PIXEL_LINE_HEIGHT
  while (text() > room) {
    const longest = lines.reduce((a, b) => (b.length > a.length ? b : a), [])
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
