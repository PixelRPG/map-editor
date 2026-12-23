import type { Scene } from 'excalibur'
import type { HudSlotValue } from '../components/hud-state.component.ts'
import type { HudSlotSpec } from '../game-systems/hud-slot-spec.ts'
import { pixelAdvance, pixelFontReady } from './pixel-font.ts'
import { drawPixelText, PIXEL_LINE_HEIGHT } from './pixel-text.ts'
import { type DrawnSkin, sceneSkin, skinWindow, windowSurface } from './scene-skin.ts'
import { SKIN_ICON_SIZE, type SkinIcon } from './skin-sheet.ts'

/** Sizes in UI pixels. */
const PADDING = 4
const TEXT_GAP = 3
/** Ten are counted at a glance, and twenty are two even rows. */
const PIPS_PER_ROW = 10

/** A slot drawn once: a canvas of `width × height` UI pixels. */
export interface HudPicture {
  readonly canvas: HTMLCanvasElement
  readonly width: number
  readonly height: number
}

/** How many of `total` pips go in one row of a plate no wider than `room` UI pixels; rows are as even as they can be. */
export function pipColumns(total: number, room: number): number {
  const fit = Math.max(1, Math.floor((room - 2 * PADDING) / SKIN_ICON_SIZE))
  const rows = Math.ceil(total / Math.min(PIPS_PER_ROW, fit))
  return Math.ceil(total / rows)
}

/**
 * Draw a slot at `k` device pixels per UI pixel, no wider than `room` UI
 * pixels. `null` while there is nothing to show: no pips, no text, no font yet.
 */
export function rasterHudSlot(
  scene: Scene,
  slot: HudSlotSpec,
  value: HudSlotValue,
  k: number,
  room: number,
): HudPicture | null {
  return rasterSkinHudSlot(sceneSkin(scene), slot, value, k, room)
}

/** {@link rasterHudSlot} in a given skin. */
export function rasterSkinHudSlot(
  drawn: DrawnSkin,
  slot: HudSlotSpec,
  value: HudSlotValue,
  k: number,
  room: number,
): HudPicture | null {
  if (slot.kind === 'pips') {
    return typeof value === 'object' ? rasterPips(drawn, slot.icon, value.filled, value.total, k, room) : null
  }
  return typeof value === 'object' ? null : rasterLine(drawn, slot.icon, String(value), k, room)
}

function rasterPips(
  drawn: DrawnSkin,
  icon: Extract<HudSlotSpec, { kind: 'pips' }>['icon'],
  filled: number,
  total: number,
  k: number,
  room: number,
): HudPicture | null {
  if (total < 1) return null
  const columns = pipColumns(total, room)
  const plate = rasterPlate(drawn, columns * SKIN_ICON_SIZE, Math.ceil(total / columns) * SKIN_ICON_SIZE, k)
  if (!plate) return null
  for (let i = 0; i < total; i++) {
    const x = PADDING + (i % columns) * SKIN_ICON_SIZE
    const y = PADDING + Math.floor(i / columns) * SKIN_ICON_SIZE
    drawIcon(drawn, plate.ctx, i < filled ? icon : `${icon}-empty`, x, y, k)
  }
  return plate
}

function rasterLine(drawn: DrawnSkin, icon: SkinIcon, text: string, k: number, room: number): HudPicture | null {
  if (!text || !pixelFontReady()) return null
  const left = SKIN_ICON_SIZE + TEXT_GAP
  const wanted = Math.ceil([...text].reduce((sum, char) => sum + pixelAdvance(char), 0))
  const width = Math.max(1, Math.min(wanted, room - 2 * PADDING - left))
  const plate = rasterPlate(drawn, left + width, SKIN_ICON_SIZE, k)
  if (!plate) return null
  drawIcon(drawn, plate.ctx, icon, PADDING, PADDING, k)
  plate.ctx.fillStyle = drawn.skin.palette.text
  const top = Math.floor((plate.height - PIXEL_LINE_HEIGHT) / 2)
  drawPixelText(plate.ctx, text, PADDING + left, top, k, width)
  return plate
}

/** The skin's plate around content of `width × height` UI pixels, ready to be drawn on. */
function rasterPlate(
  drawn: DrawnSkin,
  width: number,
  height: number,
  k: number,
): (HudPicture & { ctx: CanvasRenderingContext2D }) | null {
  const size = { width: width + 2 * PADDING, height: height + 2 * PADDING }
  const surface = windowSurface(drawn, 'plate', { width: size.width * k, height: size.height * k }, k)
  return surface && { ...surface, ...size }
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
