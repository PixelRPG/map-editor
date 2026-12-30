import { PIXEL_LINE_HEIGHT } from './pixel-text.ts'

/*
 * A row with a picture for the camera of a phone: a square of dark and light
 * fields. A camera needs all of it and the light edge around it, so where the
 * room is short the words go first, and then it gets smaller, but nothing of
 * it is ever cut.
 */

/** Light fields on every side; a camera does not find the square without them. */
const EDGE = 4
/** UI pixels a field is wide at most. Larger is read from farther away. */
const LARGEST_FIELD = 6
/** Between the picture and its words. */
const GAP = 12
/** Beside the picture words need this much, or every line is one word. */
const LEAST_BESIDE = 140

/** All in UI pixels, from the corner of the row. */
export interface MenuSquareLayout {
  /** How wide one field is. */
  readonly field: number
  readonly x: number
  readonly y: number
  /** With the light edge. */
  readonly size: number
  /** Where the words begin, and how wide they are; in the middle of that when they are below the picture. */
  readonly words: { readonly x: number; readonly y: number; readonly width: number; readonly isBeside: boolean }
}

export interface MenuSquareRow {
  readonly square: MenuSquareLayout
  readonly lines: readonly string[]
  readonly height: number
  readonly width: number
}

export interface MenuSquareRequest {
  /** Fields of a side, without the edge. */
  readonly fields: number
  /** The most important one first; an empty one leaves a line free. */
  readonly words: readonly string[]
  readonly width: number
  /** How high the row may be for the whole page to be on screen, and for it to be there with the first rows only. */
  readonly room: { readonly withAll: number; readonly alone: number }
  readonly wrap: (text: string, width: number) => readonly string[]
}

/** The largest square there is room for; `null` where even a small one is not. Pure. */
export function menuSquareRow(request: MenuSquareRequest): MenuSquareRow | null {
  const { words, room } = request
  const tries = [
    { words, height: room.withAll, least: 4 },
    { words, height: room.alone, least: 4 },
    { words: words.slice(0, 1), height: room.alone, least: 3 },
    { words: [], height: room.alone, least: 2 },
  ]
  for (const { least, ...one } of tries)
    for (let field = LARGEST_FIELD; field >= least; field--) {
      const row = beside(request, one.words, field) ?? below(request, one.words, field)
      if (row && row.height <= one.height) return row
      // Next to each other it may be too high as well: then a smaller one.
    }
  return null
}

function beside(
  { fields, width, wrap }: MenuSquareRequest,
  words: readonly string[],
  field: number,
): MenuSquareRow | null {
  const size = (fields + 2 * EDGE) * field
  const left = width - size - GAP
  if (words.length === 0 || left < LEAST_BESIDE) return null
  const lines = linesOf(words, left, wrap)
  const text = lines.length * PIXEL_LINE_HEIGHT
  const height = Math.max(size, text)
  const middle = (part: number) => Math.floor((height - part) / 2)
  return {
    square: {
      field,
      size,
      x: 0,
      y: middle(size),
      words: { x: size + GAP, y: middle(text), width: left, isBeside: true },
    },
    lines,
    height,
    width,
  }
}

function below(
  { fields, width, wrap }: MenuSquareRequest,
  words: readonly string[],
  field: number,
): MenuSquareRow | null {
  const size = (fields + 2 * EDGE) * field
  if (size > width) return null
  const lines = linesOf(words, width, wrap)
  const text = lines.length > 0 ? GAP + lines.length * PIXEL_LINE_HEIGHT : 0
  return {
    square: {
      field,
      size,
      x: Math.floor((width - size) / 2),
      y: 0,
      words: { x: 0, y: size + GAP, width, isBeside: false },
    },
    lines,
    height: size + text,
    width,
  }
}

const linesOf = (words: readonly string[], width: number, wrap: MenuSquareRequest['wrap']): readonly string[] =>
  words.flatMap((text) => (text === '' ? [''] : wrap(text, width)))

/** Black on white whatever the game looks like: other colours a camera may not read. */
export function drawMenuSquare(
  ctx: CanvasRenderingContext2D,
  fields: readonly string[],
  { field, size, x, y }: MenuSquareLayout,
  k: number,
): void {
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(x * k, y * k, size * k, size * k)
  ctx.fillStyle = '#000000'
  const side = field * k
  fields.forEach((row, down) => {
    for (const { index, 0: dark } of row.matchAll(/#+/g))
      ctx.fillRect(x * k + (index + EDGE) * side, y * k + (down + EDGE) * side, dark.length * side, side)
  })
}
