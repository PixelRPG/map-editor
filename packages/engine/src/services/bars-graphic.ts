import { context2d } from './canvas-2d.ts'
import { type Color, type ExcaliburGraphicsContext, Graphic, type Vector } from 'excalibur'
import type { Extent } from '../utils/play-camera.ts'

export interface Bar extends Extent {
  readonly at: Vector
}

/**
 * Rectangles of one colour, in CSS pixels. Drawn as a stretched pixel: a
 * rectangle would change the renderer between the world and the HUD, and send
 * the frame to the GPU in three batches instead of one.
 */
export class BarsGraphic extends Graphic {
  private readonly pixel: HTMLCanvasElement | null

  constructor(
    private readonly surface: Extent,
    private readonly bars: readonly Bar[],
    readonly colour: Color,
  ) {
    super({ width: surface.width, height: surface.height })
    this.pixel = onePixel(colour)
  }

  protected _drawImage(ctx: ExcaliburGraphicsContext): void {
    for (const { at, width, height } of this.bars) {
      if (this.pixel) ctx.drawImage(this.pixel, 0, 0, 1, 1, at.x, at.y, width, height)
      else ctx.drawRectangle(at, width, height, this.colour)
    }
  }

  clone(): BarsGraphic {
    return new BarsGraphic(this.surface, this.bars, this.colour)
  }
}

/** A canvas of one pixel in `colour`; `null` where there is no canvas. */
export function onePixel(colour: Color): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas') as HTMLCanvasElement
  canvas.width = 1
  canvas.height = 1
  const ctx = context2d(canvas)
  if (!ctx) return null
  ctx.fillStyle = colour.toString()
  ctx.fillRect(0, 0, 1, 1)
  return canvas
}
