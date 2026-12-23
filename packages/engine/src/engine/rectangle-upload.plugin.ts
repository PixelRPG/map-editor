import { type ExcaliburGraphicsContext, ExcaliburGraphicsContextWebGL, Logger, Plugin } from 'excalibur'

/** What of Excalibur's rectangle renderer is used here. It is private there. */
interface RectangleRendererInternals {
  /** How many numbers the rectangles since the last flush have put into the buffer. */
  _vertexIndex: number
  _layout: { use(upload?: boolean, count?: number): void }
}

/**
 * Sends the graphics card only the rectangles that are drawn.
 *
 * Excalibur's renderer has room for 10,922 and copies all of it each time,
 * 2.8 MB, also for a single one. So a hover preview or a zone cost the same
 * 1 to 2 ms a frame however small it was. The layout below the renderer can
 * copy a part, it is only never told how much.
 */
export class RectangleUploadPlugin extends Plugin {
  constructor() {
    super('pixelrpg.rectangle-upload')
  }

  /** Runs again after a lost graphics context, with new renderers. */
  public override onGraphicsPostInitialize(context: ExcaliburGraphicsContext): void {
    if (!(context instanceof ExcaliburGraphicsContextWebGL)) return
    const renderer = context.get('ex.rectangle') as unknown as Partial<RectangleRendererInternals> | null
    const layout = renderer?._layout
    if (!renderer || !layout || typeof renderer._vertexIndex !== 'number') {
      Logger.getInstance().warn('[RectangleUploadPlugin] Excalibur draws rectangles another way now; they may be slow')
      return
    }
    const use = layout.use.bind(layout)
    layout.use = (upload, count) => use(upload, count ?? renderer._vertexIndex)
  }
}
