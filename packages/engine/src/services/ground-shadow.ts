import { Color, type ExcaliburGraphicsContext, Graphic, vec } from 'excalibur'

const SHADE = Color.fromRGB(0, 0, 0, 0.3)
/** Rows of pixels, from the back: how much narrower each is than the middle, on both sides. */
const ROWS = [2, 0, 2]

/**
 * The shadow of something in the air, `width` px wide. Seen from above, "high up" and "further up
 * the map" look the same: only the shadow tells them apart.
 */
export class GroundShadowGraphic extends Graphic {
  constructor(width: number) {
    super({ width: Math.max(5, Math.round(width)), height: ROWS.length })
  }

  public clone(): GroundShadowGraphic {
    return new GroundShadowGraphic(this.width)
  }

  protected _drawImage(ctx: ExcaliburGraphicsContext, x: number, y: number): void {
    ROWS.forEach((inset, row) => {
      ctx.drawRectangle(vec(x + inset, y + row), this.width - 2 * inset, 1, SHADE)
    })
  }
}
