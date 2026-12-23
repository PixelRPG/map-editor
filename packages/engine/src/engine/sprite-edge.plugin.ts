import { type ExcaliburGraphicsContext, ExcaliburGraphicsContextWebGL, Logger, Plugin, Shader } from 'excalibur'

/** The line of Excalibur's image shader that decides where in the sheet a pixel is read. */
const SAMPLED_AT = 'vec2 uv = u_pixelart ? uv_iq(remapped_uv, v_size) : remapped_uv;'

/** Never nearer to the border of the picture than the middle of its outermost texels. */
const KEPT_INSIDE = `
  vec2 edge = min(.5 / v_size, .5 * abs(v_uv_max - v_uv_min));
  uv = clamp(uv, min(v_uv_min, v_uv_max) + edge, max(v_uv_min, v_uv_max) - edge);`

/** Excalibur's image fragment shader, kept inside the picture it draws; `null` when the line it hangs on is gone. */
export function keptInsideItsFrame(fragmentSource: string): string | null {
  if (!fragmentSource.includes(SAMPLED_AT)) return null
  return fragmentSource.replace(SAMPLED_AT, SAMPLED_AT + KEPT_INSIDE)
}

/** What of Excalibur's image renderer is replaced here. It is private there. */
interface ImageRendererInternals {
  _shader: Shader
}

/**
 * Keeps the neighbour on the sheet out of a picture that stands between two
 * screen pixels.
 *
 * With multisampling a pixel at the border counts as soon as one of its
 * samples is covered, but its colour is read at its MIDDLE, which can lie
 * outside. The texture coordinate then runs up to half a screen pixel past
 * the picture, into the next frame: thin dark specks beside a walking hero.
 *
 * Excalibur's own answer, `uvPadding`, reads a little less than the whole
 * picture, which shifts every texel and opens seams between tiles; the
 * engine keeps it at 0. Holding the coordinate at the middle of the outermost
 * texel changes nothing inside a picture, because every place in a texel
 * reads the same colour.
 */
export class SpriteEdgePlugin extends Plugin {
  constructor() {
    super('pixelrpg.sprite-edge')
  }

  /** Runs again after a lost graphics context, with new renderers. */
  public override onGraphicsPostInitialize(context: ExcaliburGraphicsContext): void {
    if (!(context instanceof ExcaliburGraphicsContextWebGL)) return
    const renderer = context.get('ex.image-v2') as unknown as ImageRendererInternals | null
    const stock = renderer?._shader
    const fragmentSource = stock ? keptInsideItsFrame(stock.fragmentSource) : null
    if (!renderer || !stock || !fragmentSource) {
      Logger.getInstance().warn('[SpriteEdgePlugin] Excalibur draws images another way now; frames may bleed')
      return
    }
    const shader = new Shader({
      graphicsContext: context,
      name: 'pixelrpg.image',
      vertexSource: stock.vertexSource,
      fragmentSource,
    })
    shader.compile()
    shader.use()
    // The renderer writes the other uniforms on every flush, this one only when it is set up.
    const slots = Number(/uniform sampler2D u_textures\[(\d+)\]/.exec(fragmentSource)?.[1] ?? 0)
    shader.setUniformIntArray(
      'u_textures',
      Array.from({ length: slots }, (_, slot) => slot),
    )
    renderer._shader = shader
    stock.dispose()
  }
}
