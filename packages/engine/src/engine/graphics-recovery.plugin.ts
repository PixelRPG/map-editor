import { type ExcaliburGraphicsContext, ExcaliburGraphicsContextWebGL, Plugin, type Resolution } from 'excalibur'

/** What of Excalibur's texture loader is emptied here. It is private there. */
interface TextureLoaderInternals {
  _textureMap: Map<unknown, WebGLTexture>
}

/**
 * Lets the picture come back after the browser took the graphics context away
 * and returned it, which phones do to a page in the background.
 *
 * Excalibur builds its shaders, buffers and framebuffers anew by itself. Two
 * things it forgets: the textures it has handed out belong to the lost
 * context, and the projection is back at canvas pixels. Every picture
 * (sheets, baked map chunks, text, windows) is uploaded through the one
 * texture loader when it is drawn and not yet known there, so forgetting
 * them all is enough: the next frame uploads what it needs.
 */
export class GraphicsRecoveryPlugin extends Plugin {
  private begun = false

  /**
   * @param resolution what the picture is drawn in, asked when the context is back
   * @param onRestored called when the next frame will be whole again
   */
  constructor(
    private readonly resolution: () => Resolution,
    private readonly onRestored: () => void,
  ) {
    super('pixelrpg.graphics-recovery')
  }

  /** Runs once as the engine begins, and again for every context that came back. */
  public override onGraphicsPostInitialize(context: ExcaliburGraphicsContext): void {
    if (!(context instanceof ExcaliburGraphicsContextWebGL)) return
    if (!this.begun) {
      this.begun = true
      return
    }
    const loader = context.textureLoader as unknown as TextureLoaderInternals
    loader._textureMap.clear()
    context.updateViewport(this.resolution())
    this.onRestored()
  }
}
