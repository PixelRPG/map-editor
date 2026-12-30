import { type ExcaliburGraphicsContext, Graphic } from 'excalibur'
import { context2d } from './canvas-2d.ts'

/** A canvas that was drawn once, as a picture of the map: one of its pixels is one of the map. */
export class CanvasPicture extends Graphic {
  constructor(private readonly canvas: HTMLCanvasElement) {
    super({ width: canvas.width, height: canvas.height })
  }

  protected _drawImage(ctx: ExcaliburGraphicsContext, x: number, y: number): void {
    ctx.drawImage(this.canvas, x, y)
  }

  clone(): CanvasPicture {
    return new CanvasPicture(this.canvas)
  }
}

/** A small picture written down as rows of letters, one for each pixel, in `colours` by letter; a letter without a colour is left open. */
export interface PixelRows {
  readonly rows: readonly string[]
  readonly colours: Readonly<Record<string, string>>
}

/** Such a picture to be drawn; `null` where nothing can be (a host without a canvas). */
export function pixelPicture(picture: PixelRows): Graphic | null {
  const canvas = pixelCanvas(picture, 1)
  return canvas && new CanvasPicture(canvas)
}

/** Such a picture with each of its pixels `size` device pixels wide; `null` where nothing can be drawn. */
export function pixelCanvas(picture: PixelRows, size: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas') as HTMLCanvasElement
  canvas.width = picture.rows[0].length * size
  canvas.height = picture.rows.length * size
  const ctx = context2d(canvas)
  if (!ctx) return null
  paintPixels(ctx, picture, { x: 0, y: 0, size })
  return canvas
}

/** Paint such a picture with its corner at `x` and `y`, each of its pixels `size` wide. */
export function paintPixels(
  ctx: CanvasRenderingContext2D,
  { rows, colours }: PixelRows,
  { x, y, size }: { readonly x: number; readonly y: number; readonly size: number },
): void {
  rows.forEach((row, line) => {
    ;[...row].forEach((pixel, column) => {
      if (!colours[pixel]) return
      ctx.fillStyle = colours[pixel]
      ctx.fillRect(x + column * size, y + line * size, size, size)
    })
  })
}
