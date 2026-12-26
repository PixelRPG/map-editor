import { type ExcaliburGraphicsContext, Graphic } from 'excalibur'
import { context2d } from './canvas-2d.ts'

/** The pictures of a mark: a ring that breathes, and a cross for "nobody gets there". */
export type WayMarkPicture = 'wide' | 'narrow' | 'no'

/** In map pixels, like what lies around it. `#` is light, `o` its dark edge. */
const PICTURES: Readonly<Record<WayMarkPicture, readonly string[]>> = {
  wide: [
    '....oooooo....',
    '..oo######oo..',
    '.o##......##o.',
    'o##........##o',
    'o#..........#o',
    'o#..........#o',
    'o##........##o',
    '.o##......##o.',
    '..oo######oo..',
    '....oooooo....',
  ],
  narrow: [
    '..............',
    '....oooooo....',
    '...o######o...',
    '..o##....##o..',
    '..o#......#o..',
    '..o#......#o..',
    '..o##....##o..',
    '...o######o...',
    '....oooooo....',
    '..............',
  ],
  no: [
    '.oo....oo.',
    'o##o..o##o',
    'o###oo###o',
    '.o######o.',
    '..o####o..',
    '..o####o..',
    '.o######o.',
    'o###oo###o',
    'o##o..o##o',
    '.oo....oo.',
  ],
}
/** The pair of the streak of a swing: seen on snow and in a cave. */
const COLOURS: Readonly<Record<string, string>> = { '#': '#ffffff', o: '#1d1a33' }

class WayMarkGraphic extends Graphic {
  constructor(private readonly canvas: HTMLCanvasElement) {
    super({ width: canvas.width, height: canvas.height })
  }

  protected _drawImage(ctx: ExcaliburGraphicsContext, x: number, y: number): void {
    ctx.drawImage(this.canvas, x, y)
  }

  clone(): WayMarkGraphic {
    return new WayMarkGraphic(this.canvas)
  }
}

/** `null` where nothing can be drawn (a host without a canvas). */
export function wayMarkGraphic(picture: WayMarkPicture): Graphic | null {
  if (typeof document === 'undefined') return null
  const rows = PICTURES[picture]
  const canvas = document.createElement('canvas')
  canvas.width = rows[0].length
  canvas.height = rows.length
  const ctx = context2d(canvas)
  if (!ctx) return null
  rows.forEach((row, y) => {
    ;[...row].forEach((pixel, x) => {
      if (!COLOURS[pixel]) return
      ctx.fillStyle = COLOURS[pixel]
      ctx.fillRect(x, y, 1, 1)
    })
  })
  return new WayMarkGraphic(canvas)
}
