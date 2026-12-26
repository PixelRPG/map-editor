// A picture somebody drew: is it one, how much of its pixels stays, and how
// large does it stand in the game. GTK-free, unit-tested.

import type { SpriteSetData } from '@pixelrpg/engine'

import { pixelAt, type SheetPicture } from './sheet-profile.ts'

/**
 * The longest edge a drawing keeps. Three times as tall as a hero of 24 px it
 * is still sharp on a screen that shows every pixel of the map twice as large,
 * and it is 20 kB in the file two people exchange, not 2 MB. The graphics card
 * of a phone holds 150 kB of it instead of 6 MB.
 */
export const DRAWING_EDGE = 192

/** No picture of pixel art is larger; one that is not is never made smaller. */
const PIXEL_ART_EDGE = 64

interface Box {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/** Whether a figure cut to this size is a drawing: far more pixels than any pixel art has. */
export function isLargePicture(width: number, height: number): boolean {
  return Math.max(width, height) > PIXEL_ART_EDGE
}

// --- One drawing, or a sheet of several pictures? --------------------------

/** Of 255 per colour, summed: paper in a photo is never quite even. */
export const PAPER_TOLERANCE = 72
/** So much of the border has to be paper. A drawing may touch the edge. */
const PAPER_SHARE = 0.9
/** The search runs on this many squares along the longer edge. */
const SQUARES = 96
/** In ONE drawing the largest connected piece has this much of the room all pieces take. A speck on the paper is nothing then. */
const ONE_PIECE = 0.6
/** With no paper at all, a picture from here on is a photo or a filled drawing. No sheet without gaps gets here unasked. */
const PHOTO_EDGE = 256

function differs(p: number, q: number): boolean {
  const [pa, qa] = [p >>> 24, q >>> 24]
  if (pa < 16 && qa < 16) return false
  if (Math.abs(pa - qa) > 64) return true
  return colourDistance(p, q) > PAPER_TOLERANCE
}

/** How far apart two packed colours are, whatever their opacity: 0 to 765. */
export function colourDistance(p: number, q: number): number {
  const channel = (shift: number) => Math.abs(((p >> shift) & 255) - ((q >> shift) & 255))
  return channel(0) + channel(8) + channel(16)
}

/** The colour all four edges of the picture have, `null` when they have none in common. */
export function paperOf(picture: SheetPicture): number | null {
  const { width, height } = picture
  const border: number[] = []
  const step = Math.max(1, Math.floor(Math.max(width, height) / 512))
  for (let x = 0; x < width; x += step) border.push(pixelAt(picture, x, 0), pixelAt(picture, x, height - 1))
  for (let y = 0; y < height; y += step) border.push(pixelAt(picture, 0, y), pixelAt(picture, width - 1, y))
  // Any corner may be drawn on, so each of them is asked.
  const corners = [
    [0, 0],
    [width - 1, 0],
    [0, height - 1],
    [width - 1, height - 1],
  ].map(([x, y]) => pixelAt(picture, x, y))
  const shares = corners.map((colour) => border.filter((p) => !differs(p, colour)).length / border.length)
  const best = shares.indexOf(Math.max(...shares))
  return shares[best] >= PAPER_SHARE ? corners[best] : null
}

/** Whether the picture shows one thing, not several in rows. A guess: the person has the last word. */
export function isOneDrawing(picture: SheetPicture): boolean {
  const { width, height } = picture
  const paper = paperOf(picture)
  if (paper === null) return Math.max(width, height) >= PHOTO_EDGE
  const size = Math.max(1, Math.ceil(Math.max(width, height) / SQUARES))
  const [columns, rows] = [Math.ceil(width / size), Math.ceil(height / size)]
  const drawn = new Uint8Array(columns * rows)
  const step = Math.max(1, Math.floor(size / 4))
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      if (differs(pixelAt(picture, x, y), paper)) drawn[Math.floor(y / size) * columns + Math.floor(x / size)] = 1
    }
  }
  const pieces = piecesOf(drawn, columns)
  if (pieces.length === 0) return false
  const areas = pieces.map((piece) => piece.width * piece.height)
  return Math.max(...areas) >= ONE_PIECE * areas.reduce((sum, area) => sum + area, 0)
}

/** The box around each connected piece of `drawn`; a corner touching a corner connects. */
function piecesOf(drawn: Uint8Array, columns: number): Box[] {
  const left = Uint8Array.from(drawn)
  const pieces: Box[] = []
  for (let start = 0; start < left.length; start++) {
    if (!left[start]) continue
    left[start] = 0
    const open = [start]
    let [x0, x1, y0, y1] = [columns, 0, left.length, 0]
    for (let at = open.pop(); at !== undefined; at = open.pop()) {
      const [x, y] = [at % columns, Math.floor(at / columns)]
      ;[x0, x1, y0, y1] = [Math.min(x0, x), Math.max(x1, x), Math.min(y0, y), Math.max(y1, y)]
      for (let ny = Math.max(0, y - 1); ny <= y + 1; ny++) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(columns - 1, x + 1); nx++) {
          if (!left[ny * columns + nx]) continue
          left[ny * columns + nx] = 0
          open.push(ny * columns + nx)
        }
      }
    }
    pieces.push({ x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 })
  }
  return pieces
}

// --- Fewer pixels ----------------------------------------------------------

/** The part of `area` with something in it: air around a figure is not part of how tall it is. */
export function visibleBox(picture: SheetPicture, area: Box): Box {
  let [x0, x1, y0, y1] = [area.width, -1, area.height, -1]
  for (let y = 0; y < area.height; y++) {
    for (let x = 0; x < area.width; x++) {
      if (pixelAt(picture, area.x + x, area.y + y) >>> 24 < 16) continue
      ;[x0, x1, y0, y1] = [Math.min(x0, x), Math.max(x1, x), Math.min(y0, y), Math.max(y1, y)]
    }
  }
  if (x1 < 0) return area
  return { x: area.x + x0, y: area.y + y0, width: x1 - x0 + 1, height: y1 - y0 + 1 }
}

/** Only `area` of `picture`, without a copy of its pixels. */
export function cutOut(picture: SheetPicture, area: Box): SheetPicture {
  const stride = picture.stride ?? picture.width * 4
  const start = area.y * stride + area.x * 4
  return { data: picture.data.subarray(start), width: area.width, height: area.height, stride }
}

/**
 * `picture` with no edge longer than `edge`. Every new pixel is the average of
 * all it stands for, so no thin line gets lost, and a clear pixel lends it no
 * colour, so no light rim appears.
 */
export function shrunkPicture(picture: SheetPicture, edge = DRAWING_EDGE): SheetPicture {
  const scale = Math.max(picture.width, picture.height) / edge
  if (scale <= 1) return picture
  const [width, height] = [picture.width, picture.height].map((length) => Math.max(1, Math.round(length / scale)))
  return averaged(picture, width, height)
}

/** The picture in `width` × `height` px, which may not be more than it has. */
export function averaged(picture: SheetPicture, width: number, height: number): SheetPicture {
  const stride = picture.stride ?? picture.width * 4
  const from = (at: number, count: number, length: number) => Math.floor((at * length) / count)
  const data = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) {
    const [top, bottom] = [from(y, height, picture.height), from(y + 1, height, picture.height)]
    for (let x = 0; x < width; x++) {
      const [left, right] = [from(x, width, picture.width), from(x + 1, width, picture.width)]
      let [red, green, blue, alpha] = [0, 0, 0, 0]
      for (let sy = top; sy < bottom; sy++) {
        for (let at = sy * stride + left * 4, end = sy * stride + right * 4; at < end; at += 4) {
          const a = picture.data[at + 3]
          red += picture.data[at] * a
          green += picture.data[at + 1] * a
          blue += picture.data[at + 2] * a
          alpha += a
        }
      }
      if (alpha === 0) continue
      const to = (y * width + x) * 4
      data[to] = Math.round(red / alpha)
      data[to + 1] = Math.round(green / alpha)
      data[to + 2] = Math.round(blue / alpha)
      data[to + 3] = Math.round(alpha / ((bottom - top) * (right - left)))
    }
  }
  return { data, width, height }
}

/** The picture of a sheet that stands for all of it: looking down where somebody walks, else the first. */
export function firstSpriteId({ characterAnimations, sprites }: SpriteSetData): number {
  const down = characterAnimations?.find(({ id }) => id === 'idle-down')
  return down?.frames[0]?.spriteId ?? sprites[0]?.id ?? 0
}

// --- How large it stands ---------------------------------------------------

/** The sizes to choose from, as so many heroes on top of each other. */
export const DRAWING_SIZES = [0.5, 1, 2, 3] as const
export type DrawingSize = (typeof DRAWING_SIZES)[number]

/** A hero without a picture to measure, in map pixels. */
export const USUAL_HERO_HEIGHT = 24
/** A snake as tall as the hero would be as long as a street: it gets no wider than this many of its heights. */
const WIDEST = 2

/** How tall a picture of `width` × `height` px stands at `size`, in map pixels. */
export function worldHeightAt(size: DrawingSize, heroHeight: number, width: number, height: number): number {
  const tall = size * heroHeight
  return Math.max(1, Math.round(Math.min(tall, (tall * WIDEST * height) / width)))
}

/**
 * Whether it is worth asking how large the pictures of a sheet stand: one
 * single picture, or cells no map was drawn for. A sheet with somebody who
 * walks has the size its maker gave it.
 */
export function isSizedSheet(sheet: SpriteSetData): boolean {
  if (sheet.kind !== 'character') return false
  const isAnswered = sheet.worldHeight !== undefined
  return isAnswered || sheet.columns * sheet.rows === 1 || isLargePicture(sheet.spriteWidth, sheet.spriteHeight)
}

/** One entry of the list of sizes: so many heroes, as the picture was drawn, or as it stands now. */
export interface SizeChoice {
  readonly size: DrawingSize | 'drawn' | 'now'
  /** In map pixels. */
  readonly height: number
}

/**
 * The sizes to choose from for a picture. As it was drawn and as it stands now
 * come first where neither is one of the usual sizes: the nearest of those
 * would show a picture of 16 px as large as a hero of 21.
 */
export function sizeChoices(picture: {
  readonly heroHeight: number
  readonly area: Pick<Box, 'width' | 'height'>
  readonly now?: number
  readonly drawn?: number
}): SizeChoice[] {
  const { heroHeight, area, now, drawn } = picture
  const choices: SizeChoice[] = DRAWING_SIZES.map((size) => ({
    size,
    height: worldHeightAt(size, heroHeight, area.width, area.height),
  }))
  const more: SizeChoice[] = []
  for (const [size, height] of [
    ['drawn', drawn],
    ['now', now],
  ] as const) {
    if (height !== undefined && ![...more, ...choices].some((other) => other.height === height)) {
      more.push({ size, height })
    }
  }
  return [...more, ...choices]
}
