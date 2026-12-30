import { Animation, type Graphic, Sprite } from 'excalibur'
import { context2d } from './canvas-2d.ts'
import { FUSION_PIXEL_12_METRICS } from './fusion-pixel-12-metrics.ts'
import { inkOf } from './picture-ink.ts'
import { PIXEL_FONT_FAMILY } from './pixel-font.ts'
import { paintPixels } from './pixel-picture.ts'
import { drawPixelText, PIXEL_LINE_HEIGHT } from './pixel-text.ts'
import { PLAYER_COLOURS, PLAYER_EDGES } from './player-colours.ts'

/** The mark over the head of a hero: `#` the player's colour, `o` its edge. */
const DROP = ['ooooooo', 'o#####o', '.o###o.', '..o#o..', '...o...'] as const
/** Pixels of the {@link DROP}. */
export const DROP_SIZE = { width: DROP[0].length, height: DROP.length } as const
/** Around the letters, in UI pixels: the edge, and the room for accents and tails above and below them. */
export const WORD_AIR = { x: 1, y: 3 } as const

/** The drop of player `number`, each of its pixels `size` device pixels; its tip up when it lies under the feet. */
export function dropPicture(number: number, size: number, isTipUp: boolean): HTMLCanvasElement | null {
  const surface = surfaceOf(DROP_SIZE.width * size, DROP_SIZE.height * size)
  if (!surface) return null
  const colours = { '#': PLAYER_COLOURS[number - 1], o: PLAYER_EDGES[number - 1] }
  paintPixels(surface.ctx, { rows: isTipUp ? DROP.toReversed() : DROP, colours }, { x: 0, y: 0, size })
  return surface.canvas
}

/** `text` in the colour of player `number`, with an edge instead of a plate, at `k` device pixels per UI pixel. */
export function wordPicture(number: number, text: string, k: number): HTMLCanvasElement | null {
  const probe = surfaceOf(1, 1)
  if (!probe) return null
  probe.ctx.font = `${FUSION_PIXEL_12_METRICS.size}px "${PIXEL_FONT_FAMILY}", sans-serif`
  const width = Math.ceil(probe.ctx.measureText(text).width) + 2
  const surface = surfaceOf(width * k, (PIXEL_LINE_HEIGHT + 2) * k)
  if (!surface) return null
  const { canvas, ctx } = surface
  ctx.fillStyle = PLAYER_EDGES[number - 1]
  for (const dx of [0, 1, 2]) for (const dy of [0, 1, 2]) drawPixelText(ctx, text, dx, dy, k)
  ctx.fillStyle = PLAYER_COLOURS[number - 1]
  drawPixelText(ctx, text, 1, 1, k)
  return canvas
}

function surfaceOf(width: number, height: number) {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas') as HTMLCanvasElement
  canvas.width = width
  canvas.height = height
  const ctx = context2d(canvas)
  return ctx && { canvas, ctx }
}

/** Where a figure begins and ends in its picture, in shares of the height. */
interface Reach {
  readonly top: number
  readonly bottom: number
}

const known = new WeakMap<Graphic, Reach>()

/**
 * From the highest hair to the lowest sole over all pictures of an animation, so that what
 * stands over the head does not nod with every step.
 */
export function reachOf(graphic: Graphic): Reach {
  const seen = known.get(graphic)
  if (seen) return seen
  const pictures: Graphic[] =
    graphic instanceof Animation ? graphic.frames.flatMap((frame) => frame.graphic ?? []) : [graphic]
  const inks = pictures.map(inkOf).filter(({ height }) => height > 0)
  if (inks.length === 0) return { top: 0, bottom: 1 }
  const reach = {
    top: Math.min(...inks.map(({ y }) => y)),
    bottom: Math.max(...inks.map(({ y, height }) => y + height)),
  }
  if (pictures.every((one) => one instanceof Sprite && one.image.isLoaded)) known.set(graphic, reach)
  return reach
}
