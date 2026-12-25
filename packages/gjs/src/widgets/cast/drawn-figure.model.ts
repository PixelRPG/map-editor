// The drawings of ONE figure: several on one page side by side, or each in a
// file of its own. They become the pictures of one sheet, as large as each
// other and with their feet on one line. GTK-free, unit-tested.

import { averaged, DRAWING_EDGE, isLargePicture, shrunkPicture, visibleBox } from './drawing.model.ts'
import { withoutPaper } from './paper.model.ts'
import { pixelAt, type SheetPicture } from './sheet-profile.ts'
import { gridDimensions, type SheetSlicing } from './sprite-set-import.model.ts'

export interface Box {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/** Paper is taken away at this size: every pixel of a photo would take seconds, and a drawing gets smaller anyway. */
export const PAPER_EDGE = 1024

// --- Several figures on one page --------------------------------------------

/** Fainter than this is no line of a drawing. */
const DRAWN_ALPHA = 64
/** This much of the page has to be empty between two figures. */
const GAP_SHARE = 0.01
/** Pictures of one figure are about as tall as each other, and not of quite another width. */
const SAME_HEIGHT = 0.7
const SAME_WIDTH = 0.4
/** Smaller than this it is a dot or a drop that belongs to whoever is nearest. */
const SPECK = 0.25
const MOST_FIGURES = 8

/** The stretches of `drawn` with something in them, a gap below `gap` being none. */
function stretches(drawn: Uint8Array, gap: number): [from: number, to: number][] {
  const found: [number, number][] = []
  for (let i = 0; i < drawn.length; i++) {
    if (!drawn[i]) continue
    const last = found.at(-1)
    if (last && i - last[1] < gap) last[1] = i + 1
    else found.push([i, i + 1])
  }
  return found
}

function drawnLines(picture: SheetPicture, area: Box): { columns: Uint8Array; rows: Uint8Array } {
  const [columns, rows] = [new Uint8Array(area.width), new Uint8Array(area.height)]
  const stride = picture.stride ?? picture.width * 4
  for (let y = 0; y < area.height; y++) {
    for (let x = 0, at = (area.y + y) * stride + area.x * 4 + 3; x < area.width; x++, at += 4) {
      if (picture.data[at] >= DRAWN_ALPHA) columns[x] = rows[y] = 1
    }
  }
  return { columns, rows }
}

/**
 * The figures that stand side by side on a page without paper, from left to
 * right. `null` when they are not clearly several of the same: a house with a
 * sun above it is one drawing, and figures in rows are a sheet.
 */
export function figuresIn(picture: SheetPicture): Box[] | null {
  const page = { x: 0, y: 0, width: picture.width, height: picture.height }
  const gap = Math.max(2, Math.round(Math.max(page.width, page.height) * GAP_SHARE))
  const parts = stretches(drawnLines(picture, page).columns, gap).map(([from, to]) =>
    visibleBox(picture, { ...page, x: from, width: to - from }),
  )
  const [tallest, widest] = [Math.max(...parts.map((p) => p.height)), Math.max(...parts.map((p) => p.width))]
  const isSpeck = (part: Box) => part.height < tallest * SPECK && part.width < widest * SPECK
  const figures = parts.filter((part) => !isSpeck(part))
  if (figures.length < 2 || figures.length > MOST_FIGURES || !isLargePicture(widest, tallest)) return null
  if (figures.some(({ width, height }) => height < tallest * SAME_HEIGHT || width < widest * SAME_WIDTH)) return null
  const isBeside = (a: Box, b: Box) => Math.abs(a.y + a.height / 2 - b.y - b.height / 2) < tallest / 2
  if (!figures.every((figure) => isBeside(figure, figures[0]) && !isStack(picture, figure, gap))) return null
  for (const speck of parts.filter(isSpeck)) {
    const off = (figure: Box) => Math.max(figure.x - speck.x, speck.x - figure.x - figure.width)
    const nearest = figures.reduce((best, figure) => (off(figure) < off(best) ? figure : best))
    figures[figures.indexOf(nearest)] = around(nearest, speck)
  }
  return figures
}

/** Whether a column holds two figures or more, one above the other. */
function isStack(picture: SheetPicture, figure: Box, gap: number): boolean {
  const heights = stretches(drawnLines(picture, figure).rows, gap).map(([from, to]) => to - from)
  return heights.filter((height) => height > Math.max(...heights) / 2).length > 1
}

function around(a: Box, b: Box): Box {
  const [x, y] = [Math.min(a.x, b.x), Math.min(a.y, b.y)]
  const [right, bottom] = [Math.max(a.x + a.width, b.x + b.width), Math.max(a.y + a.height, b.y + b.height)]
  return { x, y, width: right - x, height: bottom - y }
}

// --- One file ---------------------------------------------------------------

/** What is in a picture file that shows a figure. */
export interface FigurePage {
  readonly picked: SheetPicture
  /** The same without its paper, `null` when it has none. */
  readonly cut: SheetPicture | null
  readonly figures: readonly Box[]
}

/** Read a page with one figure on it, or with several beside each other. */
export function figurePage(picture: SheetPicture): FigurePage {
  const picked = shrunkPicture(picture, PAPER_EDGE)
  const cut = withoutPaper(picked)
  const page = cut ?? picked
  const whole = { x: 0, y: 0, width: page.width, height: page.height }
  const isDrawn = cut !== null || isLargePicture(page.width, page.height)
  return { picked, cut, figures: figuresIn(page) ?? [isDrawn ? visibleBox(page, whole) : whole] }
}

/** The page with its figures cut apart, `null` when it is one drawing, or something else. */
export function severalFigures(picture: SheetPicture): FigurePage | null {
  if (!isLargePicture(picture.width, picture.height)) return null
  const page = figurePage(picture)
  return page.figures.length > 1 ? page : null
}

// --- One sheet of all of them ------------------------------------------------

/** The part `box` of a picture. */
export interface Cutting {
  readonly picture: SheetPicture
  readonly box: Box
}

/** Pictures in cells of one size. */
export interface Strip {
  readonly picture: SheetPicture
  readonly columns: number
  readonly width: number
  readonly height: number
}

/**
 * The figures of all pages in one row. Pages of one size were drawn by one
 * hand at one scale, so a figure that ducks stays small; on pages of different
 * sizes the figures are made as tall as each other.
 */
export function stripOf(pages: readonly FigurePage[], isPaperGone = true): Strip {
  const pageOf = ({ picked, cut }: FigurePage) => (isPaperGone ? (cut ?? picked) : picked)
  const sameSize = pages.every(
    ({ picked }) => picked.width === pages[0].picked.width && picked.height === pages[0].picked.height,
  )
  const tall = ({ figures }: FigurePage) => Math.max(...figures.map(({ height }) => height))
  const tallest = Math.max(...pages.map(tall))
  const cuttings = pages.flatMap((page) =>
    page.figures.map((box) => {
      const cutting = { picture: pageOf(page), box }
      return sameSize ? cutting : resized(cutting, tallest / tall(page))
    }),
  )
  const width = Math.max(...cuttings.map(({ box }) => box.width))
  const height = Math.max(...cuttings.map(({ box }) => box.height))
  const picture = blank(width * cuttings.length, height)
  cuttings.forEach((cutting, i) => {
    paste(picture, cutting, centred(cutting.box, width, height, i * width, 0))
  })
  return { picture, columns: cuttings.length, width, height }
}

function cellsOf(picture: SheetPicture, slicing: Required<SheetSlicing>): Box[] {
  const { columns, rows } = gridDimensions(picture.width, picture.height, slicing)
  const { spriteWidth: width, spriteHeight: height, spacing, margin } = slicing
  return Array.from({ length: columns * rows }, (_, i) => ({
    x: margin + (i % columns) * (width + spacing),
    y: margin + Math.floor(i / columns) * (height + spacing),
    width,
    height,
  }))
}

/** The part of a cell that is drawn on in any of them, measured from the corner of the cell. */
export function drawnArea(picture: SheetPicture, slicing: Required<SheetSlicing>): Box {
  return cellsOf(picture, slicing)
    .map((cell) => {
      const box = visibleBox(picture, cell)
      return { ...box, x: box.x - cell.x, y: box.y - cell.y }
    })
    .reduce(around)
}

/** Whether every cell has something in it and no line goes through a drawing: any other cut of a page is mush. */
export function isCleanCut(picture: SheetPicture, slicing: Required<SheetSlicing>): boolean {
  const { width, height } = picture
  return cellsOf(picture, slicing).every((cell) => {
    const [right, bottom] = [cell.x + cell.width - 1, cell.y + cell.height - 1]
    const isInk = (x: number, y: number) => pixelAt(picture, x, y) >>> 24 >= DRAWN_ALPHA
    for (let y = cell.y; y <= bottom; y++) {
      if ((cell.x > 0 && isInk(cell.x, y)) || (right < width - 1 && isInk(right, y))) return false
    }
    for (let x = cell.x; x <= right; x++) {
      if ((cell.y > 0 && isInk(x, cell.y)) || (bottom < height - 1 && isInk(x, bottom))) return false
    }
    const { columns } = drawnLines(picture, cell)
    return columns.includes(1)
  })
}

/**
 * The cells of a drawn sheet without the air all of them have around the
 * figure, and with no more pixels than one drawing keeps. The grid stays.
 */
export function tidySheet(picture: SheetPicture, slicing: Required<SheetSlicing>): Strip {
  const cells = cellsOf(picture, slicing)
  const { columns, rows } = gridDimensions(picture.width, picture.height, slicing)
  const area = drawnArea(picture, slicing)
  const small = cells.map(({ x, y }) => {
    const box = { ...area, x: x + area.x, y: y + area.y }
    return resized({ picture, box }, Math.min(1, DRAWING_EDGE / Math.max(area.width, area.height)))
  })
  const { width: cellWidth, height: cellHeight } = small[0].box
  const sheet = blank(cellWidth * columns, cellHeight * rows)
  small.forEach((cell, i) => {
    paste(sheet, cell, { x: (i % columns) * cellWidth, y: Math.floor(i / columns) * cellHeight })
  })
  return { picture: sheet, columns, width: cellWidth, height: cellHeight }
}

// --- One more picture for a sheet that is there --------------------------------

/** The cells new pictures have to fit in, and where the figure stands in them. */
export interface FigureCell {
  readonly width: number
  readonly height: number
  /** The part of the cell the figure takes. */
  readonly stands: Box
  /** Boxes that block are measured in the cell, so it cannot get wider under them. */
  readonly isFixed: boolean
}

/** No figure gets wider than this many of its cells' heights. */
const WIDEST_CELL = 2

/**
 * The figures of `pages` as pictures for a cell: as tall as the figure in it,
 * and on the ground it stands on. Each is as high as the cell, and may be wider.
 * Pixel art that fits keeps its pixels.
 */
export function picturesForCell(pages: readonly FigurePage[], cell: FigureCell): SheetPicture[] {
  const strip = stripOf(pages)
  const isPixelArt = !isLargePicture(strip.width, strip.height) && !isLargePicture(cell.width, cell.height)
  const widest = cell.isFixed ? cell.width : Math.max(cell.width, cell.height * WIDEST_CELL)
  const own = isPixelArt && strip.height <= cell.height ? 1 : cell.stands.height / strip.height
  const scale = Math.min(own, widest / strip.width)
  return Array.from({ length: strip.columns }, (_, i) => {
    const box = { x: i * strip.width, y: 0, width: strip.width, height: strip.height }
    const figure = resized({ picture: strip.picture, box }, scale)
    const { x, width } = visibleBox(figure.picture, figure.box)
    const lean = { ...figure.box, x, width }
    const picture = blank(width, cell.height)
    // A picture as high as the cell brings its own ground.
    const ground = strip.height === cell.height ? cell.height : cell.stands.y + cell.stands.height
    paste(picture, { picture: figure.picture, box: lean }, { x: 0, y: Math.max(0, ground - lean.height) })
    return picture
  })
}

// --- Pixels -------------------------------------------------------------------

export function blank(width: number, height: number): SheetPicture {
  return { data: new Uint8Array(width * height * 4), width, height }
}

/** Copy the cutting to `x`, `y`; what lies outside of `onto` is left out. */
export function paste(onto: SheetPicture, { picture, box }: Cutting, { x, y }: { x: number; y: number }): void {
  const stride = picture.stride ?? picture.width * 4
  const width = Math.min(box.width, onto.width - x, picture.width - box.x)
  if (width <= 0) return
  for (let row = 0; row < box.height; row++) {
    if (y + row >= onto.height || box.y + row >= picture.height) break
    const from = (box.y + row) * stride + box.x * 4
    ;(onto.data as Uint8Array).set(picture.data.subarray(from, from + width * 4), ((y + row) * onto.width + x) * 4)
  }
}

/** Where a picture stands in its cell: in the middle, on the lower edge. */
export function centred(
  size: { width: number; height: number },
  width: number,
  height: number,
  x: number,
  y: number,
): { x: number; y: number } {
  return { x: x + Math.floor((width - size.width) / 2), y: y + height - size.height }
}

/** The cutting `scale` times as large, as a picture of its own. */
function resized({ picture, box }: Cutting, scale: number): Cutting {
  const [width, height] = [box.width, box.height].map((edge) => Math.max(1, Math.round(edge * scale)))
  const stride = picture.stride ?? picture.width * 4
  const own = { data: picture.data.subarray(box.y * stride + box.x * 4), width: box.width, height: box.height, stride }
  if (scale < 1) return { picture: averaged(own, width, height), box: { x: 0, y: 0, width, height } }
  const larger = blank(width, height)
  const data = larger.data as Uint8Array
  for (let y = 0; y < height; y++) {
    const row = Math.floor((y * box.height) / height) * stride
    for (let x = 0; x < width; x++) {
      const from = row + Math.floor((x * box.width) / width) * 4
      data.set(own.data.subarray(from, from + 4), (y * width + x) * 4)
    }
  }
  return { picture: larger, box: { x: 0, y: 0, width, height } }
}
