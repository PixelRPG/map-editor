import { context2d } from './canvas-2d.ts'
import type { PixelArea, PixelWords } from './pixel-words.ts'

/** A piece of a {@link SharedCanvas}, for one picture. */
export interface CanvasPlace extends PixelArea {
  readonly canvas: HTMLCanvasElement
}

/** No picture on it may be wider. */
const WIDTH = 512
const LOWEST = 64
/** The weakest phone takes a texture of this height. */
const HIGHEST = 4096

interface Page {
  readonly canvas: HTMLCanvasElement
  readonly context: CanvasRenderingContext2D
  /** Where the next picture goes, in a row as high as its highest one. */
  x: number
  y: number
  rowHeight: number
}

/**
 * Many small pictures on one canvas. Each canvas is a texture, and a graphics card draws at once only what comes
 * from a few of them, on a phone from sixteen. It grows in rows, and goes to the card once in a frame in which
 * something was put on it.
 */
export class SharedCanvas {
  private page: Page | null = null

  constructor(private readonly filtering: string | null = null) {}

  /** Room for a picture. `null` where nothing can be drawn into a canvas. */
  place(width: number, height: number): CanvasPlace | null {
    const page = this.pageFor(width, height)
    if (!page) return null
    const { canvas, x, y } = page
    page.x += width
    page.rowHeight = Math.max(page.rowHeight, height)
    return { canvas, x, y, width, height }
  }

  put({ canvas, x, y }: CanvasPlace, { width, height, words }: PixelWords): void {
    const context = context2d(canvas)
    if (!context) return
    const pixels = context.createImageData(width, height)
    pixels.data.set(new Uint8ClampedArray(words.buffer, words.byteOffset, words.byteLength))
    context.putImageData(pixels, x, y)
    canvas.setAttribute('forceUpload', 'true')
  }

  /** The page with its next place free for a picture of this size: in this row, in a new one, or on another page. */
  private pageFor(width: number, height: number): Page | null {
    this.page ??= this.newPage()
    if (this.page && this.page.x + width > WIDTH) {
      Object.assign(this.page, { x: 0, y: this.page.y + this.page.rowHeight, rowHeight: 0 })
    }
    if (this.page && this.page.y + height > HIGHEST) this.page = this.newPage()
    if (this.page) growTo(this.page, this.page.y + height)
    return this.page
  }

  private newPage(): Page | null {
    const canvas = document.createElement('canvas') as HTMLCanvasElement
    canvas.width = WIDTH
    canvas.height = LOWEST
    const context = context2d(canvas)
    if (!context) return null
    if (this.filtering) canvas.setAttribute('filtering', this.filtering)
    return { canvas, context, x: 0, y: 0, rowHeight: 0 }
  }
}

/** Twice as high until `height` fits, with what is on it: a canvas that gets another size is empty. */
function growTo({ canvas, context }: Page, height: number): void {
  if (height <= canvas.height) return
  const before = context.getImageData(0, 0, canvas.width, canvas.height)
  let higher = canvas.height
  while (higher < height) higher *= 2
  canvas.height = higher
  context.putImageData(before, 0, 0)
}
