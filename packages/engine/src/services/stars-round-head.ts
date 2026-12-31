import { type ExcaliburGraphicsContext, Graphic } from 'excalibur'
import { type PixelRows, pixelPicture } from './pixel-picture.ts'

const STAR: PixelRows = {
  rows: ['..eee..', '.eeyee.', 'eeyyyee', 'eyyyyye', 'eeyyyee', '.eyeye.', '.eeeee.'],
  colours: { e: '#5b3a1e', y: '#ffd95a' },
}
const COUNT = 3
/** So flat is the ring, as seen from above and in front. */
const DEPTH_PX = 2

let star: Graphic | null | undefined

/**
 * Stars that go round a head `headWidth` px wide. `turn` is how far they are, 1 = once round; whoever
 * wants less motion leaves it alone. `null` where nothing can be drawn (a host without a canvas).
 */
export function starsRound(headWidth: number): StarsGraphic | null {
  star ??= pixelPicture(STAR)
  return star && new StarsGraphic(star, headWidth)
}

export class StarsGraphic extends Graphic {
  public turn = 0

  constructor(
    private readonly star: Graphic,
    private readonly headWidth: number,
  ) {
    super({ width: Math.round(headWidth) + star.width, height: star.height + 2 * DEPTH_PX })
  }

  public clone(): StarsGraphic {
    return new StarsGraphic(this.star, this.headWidth)
  }

  protected _drawImage(ctx: ExcaliburGraphicsContext, x: number, y: number): void {
    const { star, width, height } = this
    const places = Array.from({ length: COUNT }, (_, i) => {
      const angle = 2 * Math.PI * (this.turn + i / COUNT)
      return { across: Math.cos(angle), near: Math.sin(angle) }
    }).sort((a, b) => a.near - b.near)
    for (const { across, near } of places) {
      star.draw(
        ctx,
        x + Math.round((width / 2) * (1 + across) - (star.width / 2) * (1 + across)),
        y + Math.round((height - star.height) / 2 + near * DEPTH_PX),
      )
    }
  }
}
