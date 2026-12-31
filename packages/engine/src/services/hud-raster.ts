import { type ExcaliburGraphicsContext, Graphic } from 'excalibur'
import type {
  HudLine,
  HudLines,
  HudPipRow,
  HudPips,
  HudPlayerCount,
  HudSlotValue,
} from '../components/hud-state.component.ts'
import type { HudSlotSpec, PipIcon } from '../game-systems/hud-slot-spec.ts'
import { pixelAdvance, pixelFontReady } from './pixel-font.ts'
import { type PixelRows, paintPixels } from './pixel-picture.ts'
import { drawPixelText, PIXEL_LINE_HEIGHT } from './pixel-text.ts'
import { PLATE_SIZE, playerPlateRows } from './player-plate.ts'
import { type DrawnSkin, skinWindow, windowSurface } from './scene-skin.ts'
import { SKIN_ICON_SIZE, type SkinIcon } from './skin-sheet.ts'
import { layoutText, measureText } from './text-layout.ts'

/** Sizes in UI pixels; the padding is the plate's. */
const PADDING = 4
const TEXT_GAP = 3
/** Ten are counted at a glance, and twenty are two even rows. */
const PIPS_PER_ROW = 10
/** What the eye takes in at a glance, however wide the screen is. */
const LINE_WIDTH = 240
const MAX_LINES = 3
/** Around the dark line of the icons, whatever the skin: one of the two is seen on any ground. */
const PIP_EDGE = 1
const PIP_EDGE_COLOUR = '#ece6d8'
/** Between the plate of a player and what is theirs, and between two of them in one frame. */
const PLATE_GAP = 2
const CELL_GAP = 6
/** Between two lines of a prompt. */
const LINE_GAP = 2

/** As faint as a hero is in the same half of a blink. */
const FAINT = 0.35
/** Somebody rests, as every comic says it. Its own dark line and light letters are seen on any ground, and it is no pip. */
const RESTS: PixelRows = {
  rows: [
    '................',
    '................',
    '........ooooooo.',
    '........o#####o.',
    '........ooo##oo.',
    '.........o##oo..',
    '........o##oooo.',
    '........o#####o.',
    '..oooooooooooo..',
    '..o####o........',
    '..ooo#oo........',
    '..oo#ooo........',
    '..o####o........',
    '..oooooo........',
    '................',
    '................',
  ],
  colours: { '#': '#ffffff', o: '#1d1a33' },
}

/** A slot drawn once: a canvas of `width × height` UI pixels. */
export interface HudPicture {
  readonly canvas: HTMLCanvasElement
  readonly width: number
  readonly height: number
}

/** One pre-drawn picture, one device pixel to one device pixel. */
export class HudGraphic extends Graphic {
  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly ratio: number,
  ) {
    super({ width: canvas.width / ratio, height: canvas.height / ratio })
  }

  /** Whether this is what a new one of `canvas` would be. */
  public shows(canvas: HTMLCanvasElement, ratio: number): boolean {
    return canvas === this.canvas && ratio === this.ratio
  }

  protected _drawImage(ctx: ExcaliburGraphicsContext, x: number, y: number): void {
    const { width, height } = this.canvas
    ctx.drawImage(this.canvas, 0, 0, width, height, x, y, width / this.ratio, height / this.ratio)
  }

  clone(): HudGraphic {
    return new HudGraphic(this.canvas, this.ratio)
  }
}

/** How many of `total` pips go in one row no wider than `room` UI pixels; rows are as even as they can be. */
export function pipColumns(total: number, room: number): number {
  const fit = Math.max(1, Math.floor(room / SKIN_ICON_SIZE))
  const rows = Math.ceil(total / Math.min(PIPS_PER_ROW, fit))
  return Math.ceil(total / rows)
}

/**
 * Draw a slot at `k` device pixels per UI pixel, no wider than `room` UI
 * pixels. `null` while there is nothing to show: no pips, no text, no font yet.
 */
export function rasterHudSlot(
  drawn: DrawnSkin,
  slot: HudSlotSpec,
  value: HudSlotValue,
  k: number,
  room: number,
): HudPicture | null {
  if (typeof value !== 'object')
    return slot.kind === 'counter' || slot.kind === 'prompt'
      ? rasterLines(drawn, slot.icon, [{ text: String(value), players: [] }], k, room)
      : null
  if ('lines' in value)
    return slot.kind === 'prompt' ? rasterLines(drawn, value.icon ?? slot.icon, value.lines, k, room) : null
  if ('text' in value) return slot.kind === 'line' ? rasterWords(drawn, value, k, room) : null
  if ('count' in value) return slot.kind === 'counter' ? rasterCount(drawn, slot.icon, value, k, room) : null
  if (slot.kind !== 'pips') return null
  if (!('rows' in value)) return rasterPips(drawn, slot.icon, value, k, room)
  if (value.rows.length === 0) return null
  return pipRowsFit(value.rows, room)
    ? rasterPipRows(drawn, slot.icon, value.rows, k)
    : rasterPipCells(drawn, slot.icon, value.rows, k, room)
}

/** Whether the pips of everybody go in one line each. Else all are told in short: a mix would not compare. */
export function pipRowsFit(rows: readonly HudPipRow[], room: number): boolean {
  const most = Math.max(...rows.map(({ total }) => total))
  return most <= PIPS_PER_ROW && pipRowWidth(widest(rows)) <= room
}

/** The most icons in one of the lines. For whoever sits out the sign of it is one more. */
const widest = (rows: readonly HudPipRow[]): number =>
  Math.max(...rows.map(({ total, rests }) => Math.max(total, rests === undefined ? 0 : rests + 1)))

const pipRowWidth = (total: number): number => 2 * PIP_EDGE + PLATE_SIZE + PLATE_GAP + total * SKIN_ICON_SIZE

/** Pips stand on the map itself: a light line runs around them, for a bed as dark as their own outline. */
function rasterPips(
  drawn: DrawnSkin,
  icon: PipIcon,
  { filled, total, isFaint }: HudPips,
  k: number,
  room: number,
): HudPicture | null {
  if (total < 1) return null
  const columns = pipColumns(total, room - 2 * PIP_EDGE)
  const size = {
    width: columns * SKIN_ICON_SIZE + 2 * PIP_EDGE,
    height: Math.ceil(total / columns) * SKIN_ICON_SIZE + 2 * PIP_EDGE,
  }
  const surface = rasterGround(drawn, null, size, k)
  if (!surface) return null
  if (isFaint) surface.ctx.globalAlpha = FAINT
  for (let i = 0; i < total; i++) {
    const x = PIP_EDGE + (i % columns) * SKIN_ICON_SIZE
    const y = PIP_EDGE + Math.floor(i / columns) * SKIN_ICON_SIZE
    drawIcon(drawn, surface.ctx, i < filled ? icon : `${icon}-empty`, x, y, k)
  }
  surface.ctx.globalAlpha = 1
  return withEdge(drawn, surface, k)
}

/** The pips of everybody, a line for each behind the plate of their player. */
function rasterPipRows(drawn: DrawnSkin, icon: PipIcon, rows: readonly HudPipRow[], k: number): HudPicture | null {
  const size = { width: pipRowWidth(widest(rows)), height: rows.length * SKIN_ICON_SIZE + 2 * PIP_EDGE }
  const surface = rasterGround(drawn, null, size, k)
  if (!surface) return null
  rows.forEach(({ number, filled, total, rests, isFaint }, line) => {
    const y = PIP_EDGE + line * SKIN_ICON_SIZE
    const at = (i: number) => PIP_EDGE + PLATE_SIZE + PLATE_GAP + i * SKIN_ICON_SIZE
    drawPlate(surface.ctx, number, PIP_EDGE, y, k)
    if (rests === undefined) {
      if (isFaint) surface.ctx.globalAlpha = FAINT
      for (let i = 0; i < total; i++) drawIcon(drawn, surface.ctx, i < filled ? icon : `${icon}-empty`, at(i), y, k)
      surface.ctx.globalAlpha = 1
      return
    }
    paintPixels(surface.ctx, RESTS, { x: at(0) * k, y: y * k, size: k })
    for (let i = 0; i < rests; i++) drawFilling(drawn, surface.ctx, icon, filled - i, at(i + 1), y, k)
  })
  return withEdge(drawn, surface, k)
}

/** The same in short, in one frame: a plate, one pip and how many of them are full. */
function rasterPipCells(
  drawn: DrawnSkin,
  icon: PipIcon,
  rows: readonly HudPipRow[],
  k: number,
  room: number,
): HudPicture | null {
  if (!pixelFontReady()) return null
  const wide = Math.ceil(Math.max(...rows.map(({ total }) => measureText(String(total), pixelAdvance))))
  const left = PLATE_SIZE + PLATE_GAP + SKIN_ICON_SIZE + PLATE_GAP
  const cell = left + wide
  const fit = Math.max(1, Math.floor((room - 2 * PADDING + CELL_GAP) / (cell + CELL_GAP)))
  // As even as they can be: four in twos, and not three and one.
  const columns = Math.ceil(rows.length / Math.ceil(rows.length / fit))
  const lines = Math.ceil(rows.length / columns)
  const size = {
    width: columns * (cell + CELL_GAP) - CELL_GAP + 2 * PADDING,
    height: lines * SKIN_ICON_SIZE + (lines - 1) * PLATE_GAP + 2 * PADDING,
  }
  const plate = rasterGround(drawn, 'plate', size, k)
  if (!plate) return null
  rows.forEach(({ number, filled, rests, isFaint }, i) => {
    const x = PADDING + (i % columns) * (cell + CELL_GAP)
    const y = PADDING + Math.floor(i / columns) * (SKIN_ICON_SIZE + PLATE_GAP)
    drawPlate(plate.ctx, number, x, y, k)
    const pipAt = x + PLATE_SIZE + PLATE_GAP
    if (isFaint) plate.ctx.globalAlpha = FAINT
    if (rests === undefined) drawIcon(drawn, plate.ctx, filled > 0 ? icon : `${icon}-empty`, pipAt, y, k)
    else paintPixels(plate.ctx, RESTS, { x: pipAt * k, y: y * k, size: k })
    plate.ctx.globalAlpha = 1
    plate.ctx.fillStyle = drawn.skin.palette.text
    const top = y + Math.floor((SKIN_ICON_SIZE - PIXEL_LINE_HEIGHT) / 2)
    drawPixelText(plate.ctx, String(Math.floor(filled)), x + left, top, k, wide)
  })
  return plate
}

/** The same picture with {@link PIP_EDGE} of a light colour around all that is drawn in it. */
function withEdge(drawn: DrawnSkin, picture: HudPicture, k: number): HudPicture | null {
  const { canvas, width, height } = picture
  const surface = rasterGround(drawn, null, { width, height }, k)
  if (!surface) return null
  const { ctx } = surface
  const step = PIP_EDGE * k
  for (const [x, y] of [
    [-step, 0],
    [step, 0],
    [0, -step],
    [0, step],
  ])
    ctx.drawImage(canvas, x, y)
  ctx.globalCompositeOperation = 'source-in'
  ctx.fillStyle = PIP_EDGE_COLOUR
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.globalCompositeOperation = 'source-over'
  ctx.drawImage(canvas, 0, 0)
  return surface
}

/** A counter with the plate of the player whose it is. */
function rasterCount(
  drawn: DrawnSkin,
  icon: SkinIcon,
  { count, player }: HudPlayerCount,
  k: number,
  room: number,
): HudPicture | null {
  return rasterLines(drawn, icon, [{ text: String(count), players: [player] }], k, room)
}

/**
 * One line of words after the other, each behind the plates of those it is for and the icon.
 * Words that are too long for the screen go on below, and are squeezed only where there would be too many rows.
 */
function rasterLines(
  drawn: DrawnSkin,
  icon: SkinIcon,
  lines: HudLines['lines'],
  k: number,
  room: number,
): HudPicture | null {
  if (!lines.some(({ text }) => text) || !pixelFontReady()) return null
  const iconAt = PADDING + Math.max(...lines.map(({ players }) => platesWidth(players)))
  const textAt = iconAt + SKIN_ICON_SIZE + TEXT_GAP
  const maxWidth = Math.max(1, room - PADDING - textAt)
  const wide = (text: string) => Math.ceil(measureText(text, pixelAdvance))
  let height = PADDING
  const placed = lines.map(({ text, players }) => {
    const rows = wide(text) <= maxWidth ? [text] : wrapped(text, maxWidth)
    const y = height
    height += Math.max(SKIN_ICON_SIZE, rows.length * PIXEL_LINE_HEIGHT) + LINE_GAP
    return { rows, players, y }
  })
  const width = Math.min(maxWidth, Math.max(...placed.flatMap(({ rows }) => rows.map(wide))))
  const plate = rasterGround(
    drawn,
    'plate',
    { width: textAt + width + PADDING, height: height - LINE_GAP + PADDING },
    k,
  )
  if (!plate) return null
  for (const { rows, players, y } of placed) {
    // Beside the icon, whoever else has more plates.
    drawPlates(plate.ctx, players, iconAt - platesWidth(players), y, k)
    drawIcon(drawn, plate.ctx, icon, iconAt, y, k)
    plate.ctx.fillStyle = drawn.skin.palette.text
    const top = y + (rows.length > 1 ? 0 : Math.floor((SKIN_ICON_SIZE - PIXEL_LINE_HEIGHT) / 2))
    for (const [i, row] of rows.entries()) drawPixelText(plate.ctx, row, textAt, top + i * PIXEL_LINE_HEIGHT, k, width)
  }
  return plate
}

/** `text` in up to {@link MAX_LINES} rows, or in one where they do not hold it either. */
function wrapped(text: string, maxWidth: number): readonly string[] {
  const pages = layoutText(text, { maxWidth, maxLines: MAX_LINES, advance: pixelAdvance })
  return pages.length === 1 ? pages[0].lines : [text]
}

/** Words in as many lines as they need, up to {@link MAX_LINES}: nothing is squeezed on a phone. */
function rasterWords(
  drawn: DrawnSkin,
  { icon, text, players = [] }: HudLine,
  k: number,
  room: number,
): HudPicture | null {
  if (!pixelFontReady()) return null
  const plates = platesWidth(players)
  const left = plates + (icon ? SKIN_ICON_SIZE + TEXT_GAP : 0)
  const maxWidth = Math.max(1, Math.min(room, LINE_WIDTH) - 2 * PADDING - left)
  const lines = layoutText(text, { maxWidth, maxLines: MAX_LINES, advance: pixelAdvance })[0]?.lines ?? []
  if (lines.length === 0) return null
  const wide = Math.ceil(Math.max(...lines.map((line) => measureText(line, pixelAdvance))))
  const high = Math.max(icon || plates > 0 ? SKIN_ICON_SIZE : 0, lines.length * PIXEL_LINE_HEIGHT)
  const plate = rasterGround(drawn, 'plate', { width: left + wide + 2 * PADDING, height: high + 2 * PADDING }, k)
  if (!plate) return null
  drawPlates(plate.ctx, players, PADDING, PADDING, k)
  if (icon) drawIcon(drawn, plate.ctx, icon, PADDING + plates, PADDING, k)
  plate.ctx.fillStyle = drawn.skin.palette.text
  for (const [i, line] of lines.entries())
    drawPixelText(plate.ctx, line, PADDING + left, PADDING + i * PIXEL_LINE_HEIGHT, k, maxWidth)
  return plate
}

/** A short word on a plate of its own, for a place beside something else. */
export function rasterTag(drawn: DrawnSkin, text: string, k: number): HudPicture | null {
  return rasterWords(drawn, { text }, k, LINE_WIDTH)
}

/** A picture of `size` UI pixels, on the skin's plate or see-through, ready to be drawn on. */
function rasterGround(
  drawn: DrawnSkin,
  piece: 'plate' | null,
  size: { width: number; height: number },
  k: number,
): (HudPicture & { ctx: CanvasRenderingContext2D }) | null {
  const surface = windowSurface(drawn, piece, { width: size.width * k, height: size.height * k }, k)
  return surface && { ...surface, ...size }
}

/** What the plates of `players` take, with the gap behind each. */
const platesWidth = (players: readonly number[]): number => players.length * (PLATE_SIZE + PLATE_GAP)

function drawPlates(ctx: CanvasRenderingContext2D, players: readonly number[], x: number, y: number, k: number): void {
  players.forEach((number, i) => {
    drawPlate(ctx, number, x + i * (PLATE_SIZE + PLATE_GAP), y, k)
  })
}

/** The plate of player `number`, in the middle of a line as high as an icon. */
function drawPlate(ctx: CanvasRenderingContext2D, number: number, x: number, y: number, k: number): void {
  const plate = playerPlateRows(number)
  const top = y + (SKIN_ICON_SIZE - PLATE_SIZE) / 2
  paintPixels(ctx, plate, { x: x * k, y: top * k, size: (PLATE_SIZE / plate.rows.length) * k })
}

/** A pip that fills from below: `share` of it is there, from none to all. */
function drawFilling(
  drawn: DrawnSkin,
  ctx: CanvasRenderingContext2D,
  icon: PipIcon,
  share: number,
  x: number,
  y: number,
  k: number,
): void {
  drawIcon(drawn, ctx, `${icon}-empty`, x, y, k)
  const high = Math.round(Math.min(1, Math.max(0, share)) * SKIN_ICON_SIZE)
  if (high === 0) return
  ctx.save()
  ctx.beginPath()
  ctx.rect(x * k, (y + SKIN_ICON_SIZE - high) * k, SKIN_ICON_SIZE * k, high * k)
  ctx.clip()
  drawIcon(drawn, ctx, icon, x, y, k)
  ctx.restore()
}

function drawIcon(
  drawn: DrawnSkin,
  ctx: CanvasRenderingContext2D,
  icon: SkinIcon,
  x: number,
  y: number,
  k: number,
): void {
  const picture = skinWindow(drawn, icon, { width: SKIN_ICON_SIZE, height: SKIN_ICON_SIZE }, k)
  if (picture) ctx.drawImage(picture, x * k, y * k)
}
