// Pictures for the guessing specs: painted in code, or read from the
// projects this repo ships.

import { readFileSync } from 'node:fs'
import { inflateSync } from 'node:zlib'

import type { SheetPicture } from './sheet-profile.ts'

export type Colour = readonly [red: number, green: number, blue: number, alpha: number]
export type Paint = (x: number, y: number) => Colour

export const CLEAR: Colour = [0, 0, 0, 0]

export function paintPicture(width: number, height: number, paint: Paint): SheetPicture {
  const data = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(paint(x, y), (y * width + x) * 4)
  return { data, width, height }
}

/** The same whole number below `below` for the same `values`, on every run. */
export function scatter(below: number, ...values: number[]): number {
  let hash = 2166136261
  for (const value of values) {
    hash = Math.imul(hash ^ value, 16777619)
    hash ^= hash >>> 13
  }
  hash = Math.imul(hash ^ (hash >>> 16), 2246822507)
  return ((hash ^ (hash >>> 15)) >>> 0) % below
}

export interface TileSheet {
  readonly size: number
  readonly columns: number
  readonly rows: number
  readonly spacingX?: number
  readonly spacingY?: number
  readonly margin?: number
  readonly gutter?: Colour
  /** Empty pixels at every edge inside a tile. */
  readonly padding?: number
  /** Lines and columns added right and below, as in a sheet with a cut-off rest. */
  readonly rest?: number
}

/** Tiles of one base colour each, with a few darker specks: pixel art, roughly. */
export function tileSheet(sheet: TileSheet): SheetPicture {
  const { size, columns, rows, spacingX = 0, spacingY = 0, margin = 0, gutter = CLEAR, padding = 0, rest = 0 } = sheet
  const width = 2 * margin + columns * (size + spacingX) - spacingX + rest
  const height = 2 * margin + rows * (size + spacingY) - spacingY + rest
  return paintPicture(width, height, (x, y) => {
    const [column, row] = [Math.floor((x - margin) / (size + spacingX)), Math.floor((y - margin) / (size + spacingY))]
    const [inX, inY] = [x - margin - column * (size + spacingX), y - margin - row * (size + spacingY)]
    if (column < 0 || row < 0 || column >= columns || row >= rows || inX >= size || inY >= size) return gutter
    if (Math.min(inX, inY) < padding || Math.max(inX, inY) >= size - padding) return CLEAR
    const shade = scatter(8, x, y, 7) === 0 ? 40 : 0
    const channel = (salt: number) => 50 + scatter(200, column, row, salt) - shade
    return [channel(1), channel(2), channel(3), 255]
  })
}

/**
 * Tiles of 16 px, most of them made of four quarters, as windows and stones are:
 * a tile of 8 px fits almost as well.
 */
export function quarteredTiles(): SheetPicture {
  return paintPicture(8 * 16, 6 * 16, (x, y) => {
    const tile = [Math.floor(x / 16), Math.floor(y / 16)]
    const isWhole = scatter(8, ...tile, 9) === 0
    const part = isWhole ? tile : [Math.floor(x / 8), Math.floor(y / 8), 5]
    const shade = scatter(8, x, y, 7) === 0 ? 40 : 0
    const channel = (salt: number) => 50 + scatter(200, ...part, salt) - shade
    return [channel(1), channel(2), channel(3), 255]
  })
}

/** Figures with air around them, each a head on a body. */
export function figureSheet(
  columns: number,
  rows: number,
  width: number,
  height: number,
  ground: Colour = CLEAR,
): SheetPicture {
  return paintPicture(columns * width, rows * height, (x, y) => {
    const [inX, inY] = [(x % width) / width, (y % height) / height]
    const isHead = inY >= 0.1 && inY < 0.5 && Math.abs(inX - 0.5) < 0.35
    const isBody = inY >= 0.5 && inY < 0.95 && Math.abs(inX - 0.5) < 0.25
    if (!isHead && !isBody) return ground
    const shade = scatter(5, x, y) * 10
    return isHead ? [200 - shade, 160, 120, 255] : [40, 80 + shade, 160, 255]
  })
}

export interface Gaps {
  readonly spacing: number
  readonly margin: number
  readonly gutter?: Colour
}

/** `picture`, cut into cells and laid out again with gaps and a border. */
export function withGaps(
  picture: SheetPicture,
  cellWidth: number,
  cellHeight: number,
  { spacing, margin, gutter = CLEAR }: Gaps,
): SheetPicture {
  const [columns, rows] = [Math.floor(picture.width / cellWidth), Math.floor(picture.height / cellHeight)]
  const [stepX, stepY] = [cellWidth + spacing, cellHeight + spacing]
  return paintPicture(2 * margin + columns * stepX - spacing, 2 * margin + rows * stepY - spacing, (x, y) => {
    const [column, row] = [Math.floor((x - margin) / stepX), Math.floor((y - margin) / stepY)]
    const [inX, inY] = [x - margin - column * stepX, y - margin - row * stepY]
    if (column < 0 || row < 0 || column >= columns || row >= rows || inX >= cellWidth || inY >= cellHeight)
      return gutter
    const at = ((row * cellHeight + inY) * picture.width + column * cellWidth + inX) * 4
    const { data } = picture
    return [data[at], data[at + 1], data[at + 2], data[at + 3]]
  })
}

/** Suites run from their package folder. */
const GAMES = '../../games/'

/** A picture from `games/`, as its bytes on disk say. */
export function shippedPicture(path: string): SheetPicture {
  return decodePng(readFileSync(`${GAMES}${path}`), path)
}

/** Just enough PNG for the shipped pictures: 8 bit, RGBA or palette, not interlaced. */
function decodePng(png: Uint8Array, name: string): SheetPicture {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
  let [width, height, colourType] = [0, 0, 0]
  let palette = new Uint8Array()
  let paletteAlpha = new Uint8Array()
  const packed: number[] = []
  for (let at = 8; at < png.length; ) {
    const length = view.getUint32(at)
    const type = String.fromCharCode(...png.subarray(at + 4, at + 8))
    const body = png.slice(at + 8, at + 8 + length)
    if (type === 'IHDR') {
      width = view.getUint32(at + 8)
      height = view.getUint32(at + 12)
      colourType = body[9]
      if (body[8] !== 8 || (colourType !== 6 && colourType !== 3) || body[12] !== 0) {
        throw new Error(`${name}: a kind of PNG this reader does not know`)
      }
    } else if (type === 'PLTE') palette = body
    else if (type === 'tRNS') paletteAlpha = body
    else if (type === 'IDAT') for (const byte of body) packed.push(byte)
    at += 12 + length
  }

  const depth = colourType === 6 ? 4 : 1
  const rows = unfilter(inflateSync(Uint8Array.from(packed)), width * depth, height, depth)
  if (colourType === 6) return { data: rows, width, height }
  return paintPicture(width, height, (x, y) => {
    const index = rows[y * width + x]
    return [palette[index * 3], palette[index * 3 + 1], palette[index * 3 + 2], paletteAlpha[index] ?? 255]
  })
}

function unfilter(raw: Uint8Array, stride: number, height: number, depth: number): Uint8Array {
  const out = new Uint8Array(stride * height)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]
    for (let x = 0; x < stride; x++) {
      const at = y * stride + x
      const left = x >= depth ? out[at - depth] : 0
      const up = y > 0 ? out[at - stride] : 0
      const corner = x >= depth && y > 0 ? out[at - stride - depth] : 0
      const guess = [0, left, up, (left + up) >> 1, paeth(left, up, corner)][filter]
      out[at] = raw[y * (stride + 1) + 1 + x] + guess
    }
  }
  return out
}

function paeth(left: number, up: number, corner: number): number {
  const [a, b, c] = [Math.abs(up - corner), Math.abs(left - corner), Math.abs(left + up - 2 * corner)]
  if (a <= b && a <= c) return left
  return b <= c ? up : corner
}
