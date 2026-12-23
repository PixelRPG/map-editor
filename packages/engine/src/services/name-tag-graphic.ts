import { type Color, type Engine, type ExcaliburGraphicsContext, Graphic, vec } from 'excalibur'
import { enginePixelRatio } from './game-picture.ts'
import { placeNameTag, rasterNameTag, rasterPeerDot } from './name-tag.ts'
import { loadPixelFont, pixelFontReady } from './pixel-font.ts'
import { getHostInset } from './ui-inset.ts'

/**
 * A peer's cursor: a dot at its place and the name beside it, both in screen
 * pixels at every zoom. The two pictures are drawn once per name, colour and
 * display scale; a frame only places them.
 */
export class NameTagGraphic extends Graphic {
  private dot: HTMLCanvasElement | null = null
  private tag: HTMLCanvasElement | null = null
  private k = 0

  constructor(
    private readonly engine: Engine,
    private name: string,
    private colour: Color,
  ) {
    // Small bounds around the cursor's place, for Excalibur's off-screen test.
    super({ width: 2, height: 2 })
    void loadPixelFont()
  }

  /** Take the peer's name and colour as they are now; the same ones keep the pictures. */
  setPeer(name: string, colour: Color): void {
    if (name === this.name && colour.toString() === this.colour.toString()) return
    this.name = name
    this.colour = colour
    this.k = 0
  }

  /** The pictures at `k` device pixels per UI pixel; the name's waits for the font. */
  pictures(k: number): { dot: HTMLCanvasElement | null; tag: HTMLCanvasElement | null } {
    if (k !== this.k) {
      this.k = k
      this.dot = rasterPeerDot(this.colour, k)
      this.tag = null
    }
    if (!this.tag && pixelFontReady()) this.tag = rasterNameTag(this.name, this.colour, k)
    return { dot: this.dot, tag: this.tag }
  }

  protected _drawImage(ctx: ExcaliburGraphicsContext, x: number, y: number): void {
    // Where the cursor's place lands on the screen under the camera, in CSS pixels.
    const at = ctx.getTransform().multiply(vec(x + this.width / 2, y + this.height / 2))
    const ratio = enginePixelRatio(this.engine)
    const k = Math.max(1, Math.ceil(ratio))
    const { dot, tag } = this.pictures(k)
    const snap = (value: number) => Math.round(value * ratio) / ratio
    const draw = (picture: HTMLCanvasElement, left: number, top: number) =>
      ctx.drawImage(picture, snap(left), snap(top), picture.width / ratio, picture.height / ratio)
    ctx.save()
    ctx.resetTransform()
    if (dot) draw(dot, at.x - dot.width / ratio / 2, at.y - dot.height / ratio / 2)
    if (tag) {
      const inset = getHostInset(this.engine)
      const { width, height } = this.engine.screen.resolution
      const area = { left: inset.left, top: inset.top, right: width - inset.right, bottom: height - inset.bottom }
      const size = { width: tag.width / ratio, height: tag.height / ratio }
      const place = placeNameTag(at, size, area, k / ratio)
      draw(tag, place.x, place.y)
    }
    ctx.restore()
  }

  clone(): NameTagGraphic {
    return new NameTagGraphic(this.engine, this.name, this.colour)
  }
}
