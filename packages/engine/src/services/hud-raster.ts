import { type ExcaliburGraphicsContext, Graphic } from 'excalibur'
import type { HudLine, HudPipRow, HudPips, HudPlayerCount, HudSlotValue } from '../components/hud-state.component.ts'
import type { HudSlotSpec, PipIcon } from '../game-systems/hud-slot-spec.ts'
import { playerPlateRows } from './hero-ring.ts'
import { pixelAdvance, pixelFontReady } from './pixel-font.ts'
import { paintPixels } from './pixel-picture.ts'
import { drawPixelText, PIXEL_LINE_HEIGHT } from './pixel-text.ts'
import { PLATE_SIZE } from './player-plate.ts'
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
      ? rasterLine(drawn, slot.icon, String(value), k, room)
      : null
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
export function pipRowsFit(rows: readonly HudPips[], room: number): boolean {
  const most = Math.max(...rows.map(({ total }) => total))
  return most <= PIPS_PER_ROW && pipRowWidth(most) <= room
}

const pipRowWidth = (total: number): number => 2 * PIP_EDGE + PLATE_SIZE + PLATE_GAP + total * SKIN_ICON_SIZE

/** Pips stand on the map itself: a light line runs around them, for a bed as dark as their own outline. */
function rasterPips(
  drawn: DrawnSkin,
  icon: PipIcon,
  { filled, total }: HudPips,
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
  for (let i = 0; i < total; i++) {
    const x = PIP_EDGE + (i % columns) * SKIN_ICON_SIZE
    const y = PIP_EDGE + Math.floor(i / columns) * SKIN_ICON_SIZE
    drawIcon(drawn, surface.ctx, i < filled ? icon : `${icon}-empty`, x, y, k)
  }
  return withEdge(drawn, surface, k)
}

/** The pips of everybody, a line for each behind the plate of their player. */
function rasterPipRows(drawn: DrawnSkin, icon: PipIcon, rows: readonly HudPipRow[], k: number): HudPicture | null {
  const most = Math.max(...rows.map(({ total }) => total))
  const size = { width: pipRowWidth(most), height: rows.length * SKIN_ICON_SIZE + 2 * PIP_EDGE }
  const surface = rasterGround(drawn, null, size, k)
  if (!surface) return null
  rows.forEach(({ number, filled, total }, line) => {
    const y = PIP_EDGE + line * SKIN_ICON_SIZE
    drawPlate(surface.ctx, number, PIP_EDGE, y, k)
    for (let i = 0; i < total; i++) {
      const x = PIP_EDGE + PLATE_SIZE + PLATE_GAP + i * SKIN_ICON_SIZE
      drawIcon(drawn, surface.ctx, i < filled ? icon : `${icon}-empty`, x, y, k)
    }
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
  const wide = Math.ceil(Math.max(...rows.map(({ filled }) => measureText(String(filled), pixelAdvance))))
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
  rows.forEach(({ number, filled }, i) => {
    const x = PADDING + (i % columns) * (cell + CELL_GAP)
    const y = PADDING + Math.floor(i / columns) * (SKIN_ICON_SIZE + PLATE_GAP)
    drawPlate(plate.ctx, number, x, y, k)
    drawIcon(drawn, plate.ctx, filled > 0 ? icon : `${icon}-empty`, x + PLATE_SIZE + PLATE_GAP, y, k)
    plate.ctx.fillStyle = drawn.skin.palette.text
    const top = y + Math.floor((SKIN_ICON_SIZE - PIXEL_LINE_HEIGHT) / 2)
    drawPixelText(plate.ctx, String(filled), x + left, top, k, wide)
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
  return rasterLine(drawn, icon, String(count), k, room, player)
}

function rasterLine(
  drawn: DrawnSkin,
  icon: SkinIcon,
  text: string,
  k: number,
  room: number,
  player?: number,
): HudPicture | null {
  if (!text || !pixelFontReady()) return null
  const iconAt = PADDING + (player === undefined ? 0 : PLATE_SIZE + PLATE_GAP)
  const left = iconAt - PADDING + SKIN_ICON_SIZE + TEXT_GAP
  const wanted = Math.ceil([...text].reduce((sum, char) => sum + pixelAdvance(char), 0))
  const width = Math.max(1, Math.min(wanted, room - 2 * PADDING - left))
  const size = { width: left + width + 2 * PADDING, height: SKIN_ICON_SIZE + 2 * PADDING }
  const plate = rasterGround(drawn, 'plate', size, k)
  if (!plate) return null
  if (player !== undefined) drawPlate(plate.ctx, player, PADDING, PADDING, k)
  drawIcon(drawn, plate.ctx, icon, iconAt, PADDING, k)
  plate.ctx.fillStyle = drawn.skin.palette.text
  const top = Math.floor((plate.height - PIXEL_LINE_HEIGHT) / 2)
  drawPixelText(plate.ctx, text, PADDING + left, top, k, width)
  return plate
}

/** Words in as many lines as they need, up to {@link MAX_LINES}: nothing is squeezed on a phone. */
function rasterWords(drawn: DrawnSkin, { icon, text }: HudLine, k: number, room: number): HudPicture | null {
  if (!pixelFontReady()) return null
  const left = icon ? SKIN_ICON_SIZE + TEXT_GAP : 0
  const maxWidth = Math.max(1, Math.min(room, LINE_WIDTH) - 2 * PADDING - left)
  const lines = layoutText(text, { maxWidth, maxLines: MAX_LINES, advance: pixelAdvance })[0]?.lines ?? []
  if (lines.length === 0) return null
  const wide = Math.ceil(Math.max(...lines.map((line) => measureText(line, pixelAdvance))))
  const high = Math.max(icon ? SKIN_ICON_SIZE : 0, lines.length * PIXEL_LINE_HEIGHT)
  const plate = rasterGround(drawn, 'plate', { width: left + wide + 2 * PADDING, height: high + 2 * PADDING }, k)
  if (!plate) return null
  if (icon) drawIcon(drawn, plate.ctx, icon, PADDING, PADDING, k)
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

/** The plate of player `number`, in the middle of a line as high as an icon. */
function drawPlate(ctx: CanvasRenderingContext2D, number: number, x: number, y: number, k: number): void {
  const plate = playerPlateRows(number)
  const top = y + (SKIN_ICON_SIZE - PLATE_SIZE) / 2
  paintPixels(ctx, plate, { x: x * k, y: top * k, size: (PLATE_SIZE / plate.rows.length) * k })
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
