import { DIALOGUE_TAB_HEIGHT, type DialogueGeometry } from './dialogue-layout.ts'
import { PIXEL_LINE_HEIGHT } from './pixel-text.ts'
import { type AdvanceFn, layoutText, measureText } from './text-layout.ts'
import { overlaps, type UiRect } from './ui-anchor.ts'

/**
 * Where the `ask` rows sit: a stack under the text box, or on it where the box
 * has no room under it, as wide as the box or a column at one side, and less beside the
 * pause button. Sizes are UI pixels (× `k` for device pixels); the position of the
 * stack follows the box, so it clears the same bottom inset. Pure.
 */

/** A row is this tall wherever there is room: a finger-sized target at every `k`. */
const ASK_ROW_MIN_HEIGHT = 44
export const ASK_ROW_PADDING_X = 14
const ASK_ROW_PADDING_Y = 6
const ASK_ROW_GAP = 6
/** Gap between the stack and the box. */
export const ASK_STACK_GAP = 4
/** A label longer than this many lines is cut, so four rows always fit a phone. Not the chosen one. */
const ASK_ROW_MAX_LINES = 3
/** Between the rows and what they stand beside. */
const BESIDE_GAP = 4
/** Narrower rows than this hold hardly a word; better to cover what is in the way. */
const MIN_BESIDE_WIDTH = 96
/** Rows of at least so much of the width of the box hide it; beside a column one still reads the question. */
const HIDING_SHARE = 0.6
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
  /** The rows lie over the question and leave nothing of it to read, so nothing of its box is drawn. */
  readonly hidesBox: boolean
  /** How many letters of the chosen one are read with these rows; `null` = to its end. */
  readonly next: number | null
}

/**
 * Rows for `labels`, stacked from the box `geometry` describes towards the middle. Where
 * the full-sized stack would leave the safe area, in a low window or a small
 * fixed picture, the rows get smaller and lose lines instead, down to one
 * line each; a stack without room even for that covers the box. A label that
 * lost lines ends in "…". The `chosen` row is the last to lose any: it takes the
 * lines the others give up, to be read in full before it is picked.
 *
 * Where even that leaves it cut, `read` (how many of its letters were read, so
 * 0 to begin with) opens the chosen row: the stack grows from its outer edge
 * over the question. In the lowest pictures it still ends in "…" then, and goes
 * on after {@link AskLayout.next}.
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
  read: number | null = null,
): AskLayout {
  const { k, rowsX: originX, rowsWidth } = geometry
  let left = 0
  let right = rowsWidth
  let inTheWay = keepOff
  for (;;) {
    const layout = stack(geometry, labels, advance, { x: originX + left * k, width: right - left }, chosen, read)
    const hit = inTheWay.find((rect) => layout.rows.some((row) => overlaps(row, rect)))
    if (!hit) {
      if (read === null || layout.next === null || rowsWidth >= geometry.boxWidth) return layout
      // A narrow column is too little even from top to bottom: as wide as the question then.
      const wide = { ...geometry, rowsX: geometry.originX, rowsWidth: geometry.boxWidth }
      return askLayout(wide, labels, advance, keepOff, chosen, read)
    }
    const before = Math.floor((hit.x - originX) / k) - BESIDE_GAP
    const after = Math.ceil((hit.x + hit.width - originX) / k) + BESIDE_GAP
    if (Math.max(before - left, right - after) < MIN_BESIDE_WIDTH) {
      // No room beside it. Clear of it in height, if that leaves a line for each; else over it.
      const clear = clearOf(geometry, hit)
      if (roomOf(clear) >= lowestStack(labels.length)) return askLayout(clear, labels, advance, inTheWay, chosen, read)
      inTheWay = inTheWay.filter((rect) => rect !== hit)
    } else if (before - left >= right - after) right = before
    else left = after
  }
}

/** `geometry` with its outer edge on this side of `rect`. */
function clearOf(geometry: DialogueGeometry, { y, height }: UiRect): DialogueGeometry {
  const gap = BESIDE_GAP * geometry.k
  return geometry.rowsBelow ? { ...geometry, safeBottom: y - gap } : { ...geometry, safeTop: y + height + gap }
}

/** UI pixels between the box and the outer edge. */
function roomOf(geometry: DialogueGeometry): number {
  const { k, safeTop, safeBottom, originY, boxHeight, rowsBelow } = geometry
  const free = rowsBelow ? safeBottom - originY - (DIALOGUE_TAB_HEIGHT + boxHeight) * k : originY - safeTop
  return Math.floor(free / k) - ASK_STACK_GAP
}

/** So high are `count` rows of a line each. */
const lowestStack = (count: number): number => count * PIXEL_LINE_HEIGHT + Math.max(0, count - 1) * TIGHT_GAP

/** The rows in `span`: its left edge in device pixels, its width in UI pixels. */
function stack(
  geometry: DialogueGeometry,
  labels: readonly string[],
  advance: (char: string) => number,
  span: { readonly x: number; readonly width: number },
  chosen: number | null,
  read: number | null,
): AskLayout {
  const k = geometry.k
  const maxWidth = span.width - 2 * ASK_ROW_PADDING_X
  const whole = labels.map((label, i) => {
    const text = i === chosen ? afterLetters(label, read ?? 0) : label
    const page = layoutText(text, { maxWidth, maxLines: Number.MAX_SAFE_INTEGER, advance })[0]
    return page?.lines ?? ['']
  })
  const wrapped = whole.map((lines, i) => (i === chosen ? [...lines] : lines.slice(0, ASK_ROW_MAX_LINES)))
  const least = Math.min(ASK_ROW_MIN_HEIGHT, geometry.rowsLeast)
  const heights = wrapped.map((lines) =>
    geometry.rowsLow
      ? Math.max(least, lines.length * PIXEL_LINE_HEIGHT + 2 * LOW_PADDING_Y)
      : Math.max(ASK_ROW_MIN_HEIGHT, lines.length * PIXEL_LINE_HEIGHT + 2 * ASK_ROW_PADDING_Y),
  )
  const gaps = Math.max(0, labels.length - 1)
  const roomyGap = geometry.rowsLow ? TIGHT_GAP : ASK_ROW_GAP
  const below = geometry.rowsBelow
  const safeHeight = Math.floor((geometry.safeBottom - geometry.safeTop) / k)
  const boxBottom = geometry.originY + (DIALOGUE_TAB_HEIGHT + geometry.boxHeight) * k
  const room = roomOf(geometry)
  const roomy = sum(heights) + gaps * roomyGap <= room
  const fits = roomy || lowestStack(labels.length) <= room
  const covered = ASK_STACK_GAP + DIALOGUE_TAB_HEIGHT + geometry.boxHeight
  const gap = roomy ? roomyGap : TIGHT_GAP
  const lowest = (labels.length - 1 + (whole[chosen ?? -1]?.length ?? 1)) * PIXEL_LINE_HEIGHT
  const grows = read !== null && !roomy && lowest + gaps * TIGHT_GAP > room
  // Over the whole question where that is enough, so no half of it is left; else over the picture.
  const over = lowest + gaps * TIGHT_GAP <= room + covered ? room + covered : safeHeight
  if (!roomy) tighten(wrapped, heights, (grows ? over : fits ? room : room + covered) - gaps * TIGHT_GAP, chosen)
  const cut = wrapped.filter((lines, i) => lines.length < whole[i].length)
  for (const lines of cut) lines.push(marked(lines.pop() ?? '', maxWidth, advance))
  const isChosenCut = chosen !== null && cut.includes(wrapped[chosen])
  const total = sum(heights) + gaps * gap
  const gapToBox = (fits ? ASK_STACK_GAP : ASK_STACK_GAP - covered) * k
  const atBox = below ? boxBottom + gapToBox : geometry.originY - gapToBox - total * k
  const atEdge = below ? geometry.safeBottom - total * k : geometry.safeTop
  const top = grows ? atEdge : atBox
  let y = top
  const rows = wrapped.map((lines, index): AskRowLayout => {
    const row = { index, lines, x: span.x, y, width: span.width * k, height: heights[index] * k }
    y += (heights[index] + gap) * k
    return row
  })
  const reachesBox = below ? top < boxBottom : top + total * k > geometry.originY
  return {
    rows,
    hidesBox: reachesBox && span.width >= HIDING_SHARE * geometry.boxWidth,
    x: span.x,
    y: top,
    width: span.width * k,
    height: total * k,
    fits,
    cut: cut.length,
    next: isChosenCut ? (read ?? 0) + lettersOf(wrapped[chosen]) : null,
  }
}

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0)

/** `line` with the mark that more would follow, shortened until both fit `maxWidth`: by whole words where it has several. */
function marked(line: string, maxWidth: number, advance: AdvanceFn): string {
  let text = line.trimEnd()
  while (text !== '' && measureText(text + CUT_MARK, advance) > maxWidth) {
    const word = text.lastIndexOf(' ')
    text = word > 0 ? text.slice(0, word).trimEnd() : [...text].slice(0, -1).join('')
  }
  return text + CUT_MARK
}

/** Spaces do not count: a line that was wrapped has lost one. */
const isLetter = (char: string): boolean => char.trim() !== ''

const lettersOf = (lines: readonly string[]): number =>
  [...lines.join('')].filter((char) => isLetter(char) && char !== CUT_MARK).length

/** What of `text` is left after its first `count` letters. */
function afterLetters(text: string, count: number): string {
  let left = count
  const chars = [...text]
  const from = chars.findIndex((char) => isLetter(char) && left-- <= 0)
  return from < 0 ? '' : chars.slice(from).join('')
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
