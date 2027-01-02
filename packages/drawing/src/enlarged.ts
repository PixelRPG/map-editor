import { DIGIT_HEIGHT, DIGIT_WIDTH, digitRows } from './digits.ts'
import { checkSameSize, type Drawing, type Place, type Size, sizeOf } from './drawing.ts'
import { type Rgba, rgbaOf } from './colour.ts'
import { scaledUp, sideBySide, withLaidOn } from './montage.ts'
import type { Picture } from './picture.ts'

export interface EnlargedOptions {
  /** Edge of one pixel, in pixels of the answer. Without it as large as fits well. */
  readonly scale?: number
  /** Lines between the pixels and numbers at the top and the left. Default yes. */
  readonly hasGrid?: boolean
  /** Shown faintly below it, as through thin paper: the figure a coat is drawn for, the step before this one. */
  readonly under?: Drawing
}

/** The longest edge that is asked for. Whoever looks at larger ones gets them made smaller, and the numbers with them. */
const LONGEST = 768
const LARGEST_SCALE = 24
/** Below this there is no room for a line and for numbers. */
const GRID_SCALE = 8
const DOUBLE_LINE_SCALE = 16

const PAPER: Rgba = [250, 250, 250, 255]
const INK: Rgba = [40, 40, 40, 255]
/** Where nothing is drawn: two greys in turn, which no picture is mistaken for. */
const CHECKS: readonly [Rgba, Rgba] = [
  [226, 226, 230, 255],
  [206, 206, 212, 255],
]
/** So much of a picture underneath is seen. */
const FAINT = 0.35
const LINE: Rgba = [120, 120, 130, 255]
const EIGHTH_LINE: Rgba = [230, 40, 160, 255]

/** The picture large enough to count its pixels, with the same numbers as {@link withRulers}. */
export function enlarged(drawing: Drawing, { scale, hasGrid = true, under }: EnlargedOptions = {}): Picture {
  const { width, height } = sizeOf(drawing)
  if (under) checkSameSize(sizeOf(drawing), sizeOf(under))
  const fitting = Math.min(LARGEST_SCALE, Math.floor(LONGEST / Math.max(width, height)))
  const size = Math.max(1, Math.floor(scale ?? fitting))
  const isRuled = hasGrid && size >= GRID_SCALE
  const digit = isRuled ? Math.max(1, Math.floor((size - 2) / (2 * DIGIT_WIDTH + 1))) : 0
  const margin = isRuled
    ? { left: textWidth(height - 1, digit) + 2 * digit, top: (DIGIT_HEIGHT + 2) * digit }
    : { left: 0, top: 0 }
  const rim = isRuled ? 2 : 0
  const canvas = new Canvas(margin.left + width * size + rim, margin.top + height * size + rim)
  canvas.fill({ x: 0, y: 0, width: canvas.width, height: canvas.height }, PAPER)
  paintChecks(canvas, sizeOf(drawing), { ...margin, size })
  if (under) paintPixels(canvas, under, { ...margin, size }, FAINT)
  paintPixels(canvas, drawing, { ...margin, size })
  if (isRuled) {
    paintLines(canvas, sizeOf(drawing), { ...margin, size })
    paintNumbers(canvas, sizeOf(drawing), { ...margin, size, digit })
  }
  return canvas
}

/**
 * A picture made of tiles with the number of every second column above and of
 * every second row at the left, and a line at every eighth: so a place on a map
 * is read off it. `first` is the tile at the top left.
 */
export function withTileNumbers(picture: Picture, tile: Size, first: Place): Picture {
  const { data, width, height, stride = width * 4 } = picture
  const [columns, rows] = [Math.floor(width / tile.width), Math.floor(height / tile.height)]
  const wordsOf = (from: number, count: number) => Array.from({ length: count }, (_, i) => String(from + i))
  const [above, beside] = [wordsOf(first.column, columns), wordsOf(first.row, rows)]
  const wide = (text: string) => (text.length * (DIGIT_WIDTH + 1) - 1) * NUMBER_DOT
  const [left, top] = [Math.max(...beside.map(wide)) + 2 * NUMBER_DOT, (DIGIT_HEIGHT + 2) * NUMBER_DOT]
  const canvas = new Canvas(left + width, top + height)
  canvas.fill({ x: 0, y: 0, width: canvas.width, height: canvas.height }, PAPER)
  for (let y = 0; y < height; y++) {
    canvas.data.set(data.subarray(y * stride, y * stride + width * 4), ((top + y) * canvas.width + left) * 4)
  }
  above.forEach((text, i) => {
    const x = left + i * tile.width
    if ((first.column + i) % 8 === 0) canvas.fill({ x, y: top, width: 1, height }, EIGHTH_LINE)
    if ((first.column + i) % 2 === 0)
      canvas.write(text, x + Math.floor((tile.width - wide(text)) / 2), NUMBER_DOT, NUMBER_DOT)
  })
  beside.forEach((text, i) => {
    const y = top + i * tile.height
    if ((first.row + i) % 8 === 0) canvas.fill({ x: left, y, width, height: 1 }, EIGHTH_LINE)
    const middle = y + Math.floor((tile.height - DIGIT_HEIGHT * NUMBER_DOT) / 2)
    if ((first.row + i) % 2 === 0) canvas.write(text, left - wide(text) - NUMBER_DOT, middle, NUMBER_DOT)
  })
  return canvas
}

export interface NumberedPicture {
  readonly picture: Picture
  readonly number: number
  readonly isFramed: boolean
}

/** So thick is the frame around a picture, and the room around one without. */
const RIM = 2

/** Pictures side by side with its number below each, some of them in a frame, in rows no wider than `widest`. */
export function withNumbersBelow(
  pictures: readonly NumberedPicture[],
  { scale, widest }: { readonly scale: number; readonly widest: number },
): Picture {
  const cells = pictures.map(({ picture, number, isFramed }) => {
    const text = textWidth(number, NUMBER_DOT)
    const [wide, high] = [picture.width * scale + 2 * RIM, picture.height * scale + 2 * RIM]
    const canvas = new Canvas(Math.max(wide, text), high + (DIGIT_HEIGHT + 1) * NUMBER_DOT)
    canvas.fill({ x: 0, y: 0, width: canvas.width, height: canvas.height }, PAPER)
    const left = Math.floor((canvas.width - wide) / 2)
    if (isFramed) canvas.fill({ x: left, y: 0, width: wide, height: high }, EIGHTH_LINE)
    paintChecks(canvas, picture, { left: left + RIM, top: RIM, size: scale })
    canvas.write(String(number), Math.floor((canvas.width - text) / 2), high + NUMBER_DOT, NUMBER_DOT)
    return withLaidOn(canvas, [{ place: { row: RIM, column: left + RIM }, picture: scaledUp(picture, scale) }])
  })
  return sideBySide(cells, widest)
}

/** How large a dot of the numbers beside a map, or below a picture, is. */
const NUMBER_DOT = 2

interface Frame {
  readonly left: number
  readonly top: number
  readonly size: number
}

function paintChecks(canvas: Canvas, { width, height }: Size, { left, top, size }: Frame): void {
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      canvas.fill({ x: left + x * size, y: top + y * size, width: size, height: size }, CHECKS[(x + y) % 2])
    }
  }
}

function paintPixels(canvas: Canvas, drawing: Drawing, { left, top, size }: Frame, share = 1): void {
  drawing.rows.forEach((row, y) => {
    ;[...row].forEach((letter, x) => {
      const colour = drawing.colours[letter]
      if (!colour) return
      const [red, green, blue, alpha] = rgbaOf(colour)
      const square = { x: left + x * size, y: top + y * size, width: size, height: size }
      canvas.fill(square, [red, green, blue, alpha * share])
    })
  })
}

function paintLines(canvas: Canvas, { width, height }: Size, { left, top, size }: Frame): void {
  const lines = (isEighth: boolean, length: number) =>
    Array.from({ length: length + 1 }, (_, at) => at).filter((at) => (at % 8 === 0) === isEighth)
  // The eighths last, or the others would cut through them. One pixel of them is lost among large ones.
  for (const [isEighth, colour, thick] of [
    [false, LINE, 1],
    [true, EIGHTH_LINE, size < DOUBLE_LINE_SCALE ? 1 : 2],
  ] as const) {
    for (const x of lines(isEighth, width)) {
      canvas.fill({ x: left + x * size, y: top, width: thick, height: height * size }, colour)
    }
    for (const y of lines(isEighth, height)) {
      canvas.fill({ x: left, y: top + y * size, width: width * size, height: thick }, colour)
    }
  }
}

/** How wide a number is, written with dots of `digit` px. */
const textWidth = (number: number, digit: number) => (String(number).length * (DIGIT_WIDTH + 1) - 1) * digit

function paintNumbers(canvas: Canvas, { width, height }: Size, frame: Frame & { digit: number }): void {
  const { left, top, size, digit } = frame
  // Two numbers side by side must not run into each other.
  const room = textWidth(width - 1, digit) + 2 * digit
  const step = [1, 2, 4, 8].find((columns) => columns * size >= room) ?? 8
  for (let x = 0; x < width; x += step) {
    const middle = left + x * size + Math.floor((size - textWidth(x, digit)) / 2) + 1
    canvas.write(String(x), Math.max(0, middle), digit, digit)
  }
  for (let y = 0; y < height; y++) {
    const middle = top + y * size + Math.floor((size - DIGIT_HEIGHT * digit) / 2) + 1
    canvas.write(String(y), left - textWidth(y, digit) - digit, middle, digit)
  }
}

interface Square {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/** A digit, or the minus of a map that goes on to the left of its first column. */
const rowsOfSign = (sign: string) => (sign === '-' ? ['', '', '###'] : digitRows(Number(sign)))

class Canvas implements Picture {
  readonly data: Uint8Array

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.data = new Uint8Array(width * height * 4)
  }

  fill(square: Square, [red, green, blue, alpha]: Rgba): void {
    const share = alpha / 255
    for (let y = square.y; y < square.y + square.height; y++) {
      for (let x = square.x; x < square.x + square.width; x++) {
        const at = (y * this.width + x) * 4
        this.data[at] = Math.round(red * share + this.data[at] * (1 - share))
        this.data[at + 1] = Math.round(green * share + this.data[at + 1] * (1 - share))
        this.data[at + 2] = Math.round(blue * share + this.data[at + 2] * (1 - share))
        this.data[at + 3] = 255
      }
    }
  }

  write(text: string, x: number, y: number, size: number): void {
    ;[...text].forEach((digit, i) => {
      rowsOfSign(digit).forEach((row, dy) => {
        ;[...row].forEach((mark, dx) => {
          const left = x + (i * (DIGIT_WIDTH + 1) + dx) * size
          if (mark === '#') this.fill({ x: left, y: y + dy * size, width: size, height: size }, INK)
        })
      })
    })
  }
}
