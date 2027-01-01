import type { Color } from 'excalibur'
import { context2d } from './canvas-2d.ts'
import { PIXEL_FONT_FAMILY } from './pixel-font.ts'
import { drawPixelText, PIXEL_LINE_HEIGHT } from './pixel-text.ts'
import { FUSION_PIXEL_12_METRICS } from './fusion-pixel-12-metrics.ts'

/** Sizes in UI pixels, one being `k` device pixels of the screen, whatever the camera's zoom. */
const RIM = 1
const PAD_X = 3
const MAX_TEXT_WIDTH = 96
export const NAME_TAG_HEIGHT = PIXEL_LINE_HEIGHT + 2 * RIM
const PEER_DOT_SIZE = 12
/** From the cursor's place to the near corner of the tag. */
const AWAY = 5
/** More letters than fit in any tag. A peer chooses its own name, so nothing longer is measured. */
const MOST_LETTERS = 64

/** The name, cut with an ellipsis to what fits in `max`. */
export function shortenName(name: string, width: (text: string) => number, max = MAX_TEXT_WIDTH): string {
  // Twice the code units, so a name of surrogate pairs still has its letters.
  const letters = [...name.slice(0, 2 * MOST_LETTERS)].slice(0, MOST_LETTERS)
  const head = letters.join('')
  if (head === name && width(name) <= max) return name
  while (letters.length > 0 && width(`${letters.join('').trimEnd()}…`) > max) letters.pop()
  return `${letters.join('').trimEnd()}…`
}

/** The first of `names` that fits in `max`, or the last one cut. None is measured beyond what {@link shortenName} looks at. */
export function firstThatFits(names: readonly string[], width: (text: string) => number, max = MAX_TEXT_WIDTH): string {
  return names.find((one) => shortenName(one, width, max) === one) ?? shortenName(names.at(-1) ?? '', width, max)
}

/** White or black, whichever has more contrast on `ground` (WCAG relative luminance). */
export function inkOn({ r, g, b }: Pick<Color, 'r' | 'g' | 'b'>): '#ffffff' | '#000000' {
  const linear = (channel: number) => {
    const c = channel / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  const luminance = 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
  return 1.05 / (luminance + 0.05) >= (luminance + 0.05) / 0.05 ? '#ffffff' : '#000000'
}

interface Point {
  readonly x: number
  readonly y: number
}

interface Area {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}

/**
 * Top left of a tag of `size` for a cursor at `at`: up and to the right, on
 * the other side where that would leave `area`. `unit` is one UI pixel. A
 * cursor outside `area` keeps the plain place, so no tag sticks to the edge
 * for somebody who is not in view.
 */
export function placeNameTag(at: Point, size: { width: number; height: number }, area: Area, unit: number): Point {
  const away = AWAY * unit
  let x = at.x + away
  let y = at.y - away - size.height
  if (at.x < area.left || at.x > area.right || at.y < area.top || at.y > area.bottom) return { x, y }
  if (x + size.width > area.right) x = at.x - away - size.width
  if (y < area.top) y = at.y + away
  const within = (value: number, low: number, high: number) => Math.max(low, Math.min(value, high))
  return { x: within(x, area.left, area.right - size.width), y: within(y, area.top, area.bottom - size.height) }
}

function canvasOf(width: number, height: number) {
  const canvas = document.createElement('canvas') as HTMLCanvasElement
  canvas.width = width
  canvas.height = height
  const ctx = context2d(canvas)
  return ctx && { canvas, ctx }
}

/**
 * The name on a plate of the peer's colour with a rim in the ink's, `k` device pixels per UI pixel and no wider than
 * `max` of these. Of several names it is the first that fits.
 */
export function rasterNameTag(
  name: string | readonly string[],
  colour: Color,
  k: number,
  max = MAX_TEXT_WIDTH + 2 * (PAD_X + RIM),
): HTMLCanvasElement | null {
  const measure = canvasOf(1, 1)
  if (!measure) return null
  measure.ctx.font = `${FUSION_PIXEL_12_METRICS.size}px "${PIXEL_FONT_FAMILY}", sans-serif`
  const widthOf = (text: string) => Math.ceil(measure.ctx.measureText(text).width)
  const room = max - 2 * (PAD_X + RIM)
  const text = firstThatFits(typeof name === 'string' ? [name] : name, widthOf, room)
  const width = widthOf(text) + 2 * (PAD_X + RIM)
  const tag = canvasOf(width * k, NAME_TAG_HEIGHT * k)
  if (!tag) return null
  const { canvas, ctx } = tag
  const ink = inkOn(colour)
  ctx.fillStyle = ink
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = colour.toString()
  ctx.fillRect(RIM * k, RIM * k, canvas.width - 2 * RIM * k, canvas.height - 2 * RIM * k)
  ctx.fillStyle = ink
  drawPixelText(ctx, text, RIM + PAD_X, RIM, k)
  return canvas
}

/** The dot that marks the cursor's place, ringed so it shows on a ground of its own colour. */
export function rasterPeerDot(colour: Color, k: number): HTMLCanvasElement | null {
  const dot = canvasOf(PEER_DOT_SIZE * k, PEER_DOT_SIZE * k)
  if (!dot) return null
  const { canvas, ctx } = dot
  const middle = canvas.width / 2
  const disc = (radius: number, fill: string) => {
    ctx.fillStyle = fill
    ctx.beginPath()
    ctx.arc(middle, middle, radius * k, 0, 2 * Math.PI)
    ctx.fill()
  }
  disc(PEER_DOT_SIZE / 2, inkOn(colour))
  disc(PEER_DOT_SIZE / 2 - 1.5, colour.toString())
  return canvas
}
