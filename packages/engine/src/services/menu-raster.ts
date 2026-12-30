import {
  MENU_BLOCK_GAP,
  MENU_BLOCK_SIZE,
  MENU_ICON_GAP,
  MENU_PADDING,
  MENU_STEP_ARROW,
  MENU_STEP_GAP,
  type MenuLayout,
  type MenuLine,
  menuLineWidth,
  type MenuRowLayout,
  menuRowLines,
} from './menu-layout.ts'
import { drawMenuSquare } from './menu-square.ts'
import { drawPixelText, PIXEL_LINE_HEIGHT } from './pixel-text.ts'
import { type DrawnSkin, skinWindow, windowSurface } from './scene-skin.ts'
import { SKIN_ICON_SIZE } from './skin-sheet.ts'
import { type AdvanceFn, measureText } from './text-layout.ts'

/** How a row looks: at rest, under the cursor, or under a finger. */
export type MenuRowLook = 'idle' | 'selected' | 'held'

/** What a row is: to be picked, not now, or only to be read. */
export type MenuRowKind = 'button' | 'disabled' | 'text'

const PIECES = { idle: 'button', selected: 'cursor', held: 'button-down' } as const

/** Half a triangle: its rows of UI pixels from the tip, each this wide. */
const ARROW = [1, 3, 5, 7]
export const MENU_ARROW_WIDTH = 7
export const MENU_ARROW_HEIGHT = ARROW.length

/** The window with its title. Device-pixel canvas of the window's size. */
export function rasterMenuWindow(
  drawn: DrawnSkin,
  { window, title, k }: MenuLayout,
  advance: AdvanceFn,
): HTMLCanvasElement | null {
  const surface = windowSurface(drawn, 'window', window, k)
  if (!surface) return null
  surface.ctx.fillStyle = drawn.skin.palette.text
  drawCentred(
    drawn,
    surface.ctx,
    title.map((text) => ({ text })),
    window.width / k,
    MENU_PADDING,
    k,
    advance,
  )
  return surface.canvas
}

/**
 * One row, `width` device pixels wide. The cursor has a square mark, so it is
 * told by a shape too. A row that cannot be picked has no button around it
 * and a hollow mark; one that is there to be read is as bright as any.
 */
export function rasterMenuRow(
  drawn: DrawnSkin,
  row: MenuRowLayout,
  width: number,
  k: number,
  look: MenuRowLook,
  kind: MenuRowKind,
  advance: AdvanceFn,
  fields: readonly string[] = [],
): HTMLCanvasElement | null {
  const enabled = kind === 'button'
  const piece = enabled || look === 'selected' ? PIECES[look] : null
  const surface = windowSurface(drawn, piece, { width, height: row.height * k }, k)
  if (!surface) return null
  const { canvas, ctx } = surface
  const { text, dim, shadow } = drawn.skin.palette
  ctx.fillStyle = look === 'selected' ? shadow : kind === 'disabled' ? dim : text
  if (look !== 'idle' && piece) drawMark(ctx, Math.floor(row.height / 2) - 2, k, enabled)
  const lines = menuRowLines(row)
  if (row.square) {
    const { words } = row.square
    lines.forEach(({ text: line }, i) => {
      const free = words.isBeside ? 0 : Math.floor((words.width - measureText(line, advance)) / 2)
      drawPixelText(ctx, line, words.x + free, words.y + i * PIXEL_LINE_HEIGHT, k)
    })
    drawMenuSquare(ctx, fields, row.square, k)
    return canvas
  }
  const sunk = look === 'held' && enabled ? 1 : 0
  drawCentred(drawn, ctx, lines, width / k, (row.height - lines.length * PIXEL_LINE_HEIGHT) / 2 + sunk, k, advance)
  return canvas
}

/** Says that more rows follow, above or below. */
export function rasterMenuArrow(drawn: DrawnSkin, k: number, direction: 'up' | 'down'): HTMLCanvasElement | null {
  const size = { width: MENU_ARROW_WIDTH * k, height: MENU_ARROW_HEIGHT * k }
  const surface = windowSurface(drawn, null, size, k)
  if (!surface) return null
  surface.ctx.fillStyle = drawn.skin.palette.text
  ARROW.forEach((width, i) => {
    const y = direction === 'up' ? i : ARROW.length - 1 - i
    surface.ctx.fillRect(((MENU_ARROW_WIDTH - width) / 2) * k, y * k, width * k, k)
  })
  return surface.canvas
}

function drawMark(ctx: CanvasRenderingContext2D, y: number, k: number, filled: boolean): void {
  const parts = filled
    ? [[6, 0, 4, 4]]
    : [
        [6, 0, 4, 1],
        [6, 3, 4, 1],
        [6, 1, 1, 2],
        [9, 1, 1, 2],
      ]
  for (const [x, down, width, height] of parts) ctx.fillRect(x * k, (y + down) * k, width * k, height * k)
}

function drawCentred(
  drawn: DrawnSkin,
  ctx: CanvasRenderingContext2D,
  lines: readonly MenuLine[],
  width: number,
  top: number,
  k: number,
  advance: AdvanceFn,
): void {
  lines.forEach((line, i) => {
    const x = Math.floor((width - menuLineWidth(line, advance)) / 2)
    const y = top + i * PIXEL_LINE_HEIGHT
    if (line.value) {
      drawValue(ctx, line.value, x, y, menuLineWidth(line, advance), k)
      return
    }
    const icon = line.icon && skinWindow(drawn, line.icon, { width: SKIN_ICON_SIZE, height: SKIN_ICON_SIZE }, k)
    if (icon) ctx.drawImage(icon, Math.round(x * k), Math.round(y * k))
    drawPixelText(ctx, line.text, line.icon ? x + SKIN_ICON_SIZE + MENU_ICON_GAP : x, y, k)
  })
}

/**
 * A value between its two arrows. An arrow is there only where it leads
 * somewhere. A block that counts is filled, the others are frames, so the
 * step is told by shape.
 */
function drawValue(
  ctx: CanvasRenderingContext2D,
  value: NonNullable<MenuLine['value']>,
  left: number,
  top: number,
  width: number,
  k: number,
): void {
  const fill = (x: number, y: number, w: number, h: number) =>
    ctx.fillRect(Math.round(x * k), Math.round(y * k), w * k, h * k)
  const arrow = MENU_STEP_ARROW
  const middle = Math.floor(top + (PIXEL_LINE_HEIGHT - arrow.height) / 2)
  for (let i = 0; i < arrow.width; i++) {
    const y = middle + arrow.width - 1 - i
    if ('text' in value || value.level > 0) fill(left + i, y, 1, 2 * i + 1)
    if ('text' in value || value.level < value.of) fill(left + width - 1 - i, y, 1, 2 * i + 1)
  }
  const x = left + arrow.width + MENU_STEP_GAP
  if ('text' in value) {
    drawPixelText(ctx, value.text, x, top, k)
    return
  }
  const size = MENU_BLOCK_SIZE
  const y = Math.floor(top + (PIXEL_LINE_HEIGHT - size) / 2)
  for (let i = 0; i < value.of; i++) {
    const at = x + i * (size + MENU_BLOCK_GAP)
    if (i < value.level) fill(at, y, size, size)
    else {
      fill(at, y, size, 1)
      fill(at, y + size - 1, size, 1)
      fill(at, y + 1, 1, size - 2)
      fill(at + size - 1, y + 1, 1, size - 2)
    }
  }
}
