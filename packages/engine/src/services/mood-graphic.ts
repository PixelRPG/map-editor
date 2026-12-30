import { Color, type ExcaliburGraphicsContext, ExcaliburGraphicsContext2DCanvas, Graphic, vec } from 'excalibur'
import type { Extent } from '../utils/play-camera.ts'
import { onePixel } from './bars-graphic.ts'

/**
 * One see-through colour as large as the map: `tint` says which, `opacity`
 * how much.
 *
 * Drawn as a stretched white pixel, for the reason `BarsGraphic` gives, and
 * tinted, so a colour on its way to another uploads nothing. A browser without
 * WebGL draws on a 2D canvas, which ignores a tint: there the pixel itself has
 * the colour.
 */
export class MoodGraphic extends Graphic {
  constructor({ width, height }: Extent) {
    super({ width, height, tint: Color.White })
  }

  protected _drawImage(ctx: ExcaliburGraphicsContext): void {
    const colour = this.tint ?? Color.White
    const pixel = ctx instanceof ExcaliburGraphicsContext2DCanvas ? colouredPixel(colour) : whitePixel()
    if (pixel) ctx.drawImage(pixel, 0, 0, 1, 1, 0, 0, this.width, this.height)
    else ctx.drawRectangle(vec(0, 0), this.width, this.height, colour)
  }

  clone(): MoodGraphic {
    const copy = new MoodGraphic(this)
    copy.tint = this.tint?.clone()
    copy.opacity = this.opacity
    return copy
  }
}

let white: HTMLCanvasElement | null = null

/** One for all scenes, so a door uploads nothing. */
function whitePixel(): HTMLCanvasElement | null {
  white ??= onePixel(Color.White)
  return white
}

let coloured: { colour: Color; pixel: HTMLCanvasElement | null } | null = null

/** Kept while the colour stays, so only a mood on its way to another makes new ones. */
function colouredPixel(colour: Color): HTMLCanvasElement | null {
  if (!coloured?.colour.equals(colour)) coloured = { colour: colour.clone(), pixel: onePixel(colour) }
  return coloured.pixel
}
