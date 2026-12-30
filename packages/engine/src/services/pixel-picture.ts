import { type ExcaliburGraphicsContext, Graphic } from 'excalibur'
import { context2d } from './canvas-2d.ts'

class PixelPicture extends Graphic {
  constructor(private readonly canvas: HTMLCanvasElement) {
    super({ width: canvas.width, height: canvas.height })
  }

  protected _drawImage(ctx: ExcaliburGraphicsContext, x: number, y: number): void {
    ctx.drawImage(this.canvas, x, y)
  }

  clone(): PixelPicture {
    return new PixelPicture(this.canvas)
  }
}

/**
 * A small picture written down as rows of letters, one for each pixel, in
 * `colours` by letter; a letter without a colour is left open. `null` where
 * nothing can be drawn (a host without a canvas).
 */
export function pixelPicture(rows: readonly string[], colours: Readonly<Record<string, string>>): Graphic | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = rows[0].length
  canvas.height = rows.length
  const ctx = context2d(canvas)
  if (!ctx) return null
  rows.forEach((row, y) => {
    ;[...row].forEach((pixel, x) => {
      if (!colours[pixel]) return
      ctx.fillStyle = colours[pixel]
      ctx.fillRect(x, y, 1, 1)
    })
  })
  return new PixelPicture(canvas)
}
