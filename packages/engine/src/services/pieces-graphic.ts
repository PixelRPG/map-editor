import { Animation, type ExcaliburGraphicsContext, Graphic, Sprite } from 'excalibur'
import { inkOf } from './picture-ink.ts'

/** So long one sees the pieces of a broken thing. */
export const PIECES_MS = 380
/** So far a piece flies to its side, and so high on its way, in px. */
const FAR_PX = 9
const HIGH_PX = 6
/** So far apart they lie from the start for somebody who wants no motion. */
const STILL_PX = 2
/** This much of the time is over when they begin to fade. */
const FADES_FROM = 0.4

/** One quarter of the picture, where it was in it, and to which side it goes. */
interface Piece {
  readonly sprite: Sprite
  readonly x: number
  readonly y: number
  readonly side: -1 | 1
  readonly isUpper: boolean
}

/** The four quarters of a picture on their way apart. Turn {@link done} from 0 to 1. */
export class PiecesGraphic extends Graphic {
  done = 0

  constructor(
    private readonly pieces: readonly Piece[],
    size: { readonly width: number; readonly height: number },
    private readonly isStill: boolean,
  ) {
    super(size)
  }

  public clone(): PiecesGraphic {
    const { width, height } = this
    return new PiecesGraphic(this.pieces, { width, height }, this.isStill)
  }

  protected _drawImage(ctx: ExcaliburGraphicsContext, left: number, top: number): void {
    const { done } = this
    const opacity = this.opacity * Math.min(1, (1 - done) / (1 - FADES_FROM))
    for (const { sprite, x, y, side, isUpper } of this.pieces) {
      const far = this.isStill ? STILL_PX : FAR_PX * (1 - (1 - done) ** 2)
      // The upper ones go higher, and all of them come down.
      const high = this.isStill ? 0 : Math.sin(Math.PI * done) * HIGH_PX * (isUpper ? 1 : 0.4)
      const down = isUpper ? 0 : this.isStill ? STILL_PX : done * 2
      sprite.opacity = opacity
      sprite.draw(ctx, left + x + side * Math.round(far * (isUpper ? 1 : 0.7)), top + y + Math.round(down - high))
    }
  }
}

/**
 * `picture` in four pieces, split in the middle of what is drawn on it and not of the empty room
 * around that. `null` where it is no picture of a sheet.
 */
export function piecesOf(picture: Graphic, isStill: boolean): PiecesGraphic | null {
  const shown = picture instanceof Animation ? picture.currentFrame?.graphic : picture
  if (!(shown instanceof Sprite)) return null
  const { x, y, width, height } = shown.sourceView
  const ink = inkOf(shown)
  const [inkX, inkY] = [Math.round(ink.x * width), Math.round(ink.y * height)]
  const [inkWidth, inkHeight] = [Math.round(ink.width * width), Math.round(ink.height * height)]
  if (inkWidth < 2 || inkHeight < 2) return null
  const [half, middle] = [Math.floor(inkWidth / 2), Math.floor(inkHeight / 2)]
  const pieces = [0, 1, 2, 3].map((i): Piece => {
    const [isRight, isLower] = [i % 2 === 1, i > 1]
    const area = {
      x: inkX + (isRight ? half : 0),
      y: inkY + (isLower ? middle : 0),
      width: isRight ? inkWidth - half : half,
      height: isLower ? inkHeight - middle : middle,
    }
    const sprite = new Sprite({
      image: shown.image,
      sourceView: { ...area, x: x + area.x, y: y + area.y },
      destSize: { width: area.width, height: area.height },
    })
    return { sprite, x: area.x, y: area.y, side: isRight ? 1 : -1, isUpper: !isLower }
  })
  return new PiecesGraphic(pieces, { width, height }, isStill)
}
