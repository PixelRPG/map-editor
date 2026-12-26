import { Color, Rectangle } from 'excalibur'

const RIM = Color.fromHex('#1a1a1a')

/**
 * A frame in one colour with a dark line on its inside: a colour alone gets lost on a picture of the same
 * colour, and for whoever cannot tell red from green.
 */
export class RimmedRectangle extends Rectangle {
  override execute(ctx: CanvasRenderingContext2D): void {
    super.execute(ctx)
    const inset = this.lineWidth / 2
    ctx.lineWidth = 1
    ctx.strokeStyle = RIM.toString()
    ctx.strokeRect(inset + 0.5, inset + 0.5, this.width - 2 * inset - 1, this.height - 2 * inset - 1)
  }

  override clone(): RimmedRectangle {
    return new RimmedRectangle({
      width: this.width,
      height: this.height,
      ...this.cloneGraphicOptions(),
      ...this.cloneRasterOptions(),
    })
  }
}
