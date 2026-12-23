import { type ExcaliburGraphicsContext, Graphic, type Scene, ScreenElement, vec } from 'excalibur'
import { uiScale } from '../utils/pixel-scale.ts'
import { pixelAdvance } from './pixel-font.ts'
import { drawPixelText, PIXEL_LINE_HEIGHT } from './pixel-text.ts'
import { type DrawnSkin, sceneSkin, windowSurface } from './scene-skin.ts'
import { occupiedUi, sceneSurface } from './scene-ui.ts'
import { placeUi, uiSafeArea } from './ui-anchor.ts'
import { CUE_MAX, type CueItem, cueAlpha } from './sound-cue.ts'

/** Row height, padding, gap and screen margin, in UI pixels (one UI pixel = `k` device pixels). */
const ROW_HEIGHT = 18
const PAD_X = 6
const GAP = 2
const MARGIN = 8
const MAX_WIDTH = 160

interface Row {
  canvas: HTMLCanvasElement
  alpha: number
}

interface CueFrame {
  rows: Row[]
  /** Device-pixel width of the widest possible row, and one row's height and the gap. */
  width: number
  rowHeight: number
  gap: number
  ratio: number
}

/** Draws pre-rasterised caption rows, left-aligned and stacked. Per frame: one quad per row. */
class CueGraphic extends Graphic {
  constructor(private readonly state: CueFrame) {
    super({
      width: Math.max(1, state.width / state.ratio),
      height: Math.max(1, (CUE_MAX * state.rowHeight + (CUE_MAX - 1) * state.gap) / state.ratio),
    })
  }

  protected _drawImage(ctx: ExcaliburGraphicsContext, x: number, y: number): void {
    const s = this.state
    const base = ctx.opacity
    for (let i = 0; i < s.rows.length; i++) {
      const row = s.rows[i]
      ctx.opacity = base * row.alpha
      ctx.drawImage(
        row.canvas,
        0,
        0,
        row.canvas.width,
        row.canvas.height,
        x,
        y + (i * (s.rowHeight + s.gap)) / s.ratio,
        row.canvas.width / s.ratio,
        s.rowHeight / s.ratio,
      )
    }
    ctx.opacity = base
  }

  clone(): CueGraphic {
    return new CueGraphic(this.state)
  }
}

/**
 * The sound captions in the game canvas, top-left (the run toolbar owns the top-right) and
 * off whatever is on the screen all the time. Text is rasterised once per distinct caption, surface size and skin; a frame only re-points at cached
 * canvases and sets their opacity.
 */
export class SoundCueView {
  private element: ScreenElement | null = null
  private frame: CueFrame | null = null
  private key = ''
  private drawn: DrawnSkin | null = null
  private readonly cache = new Map<string, HTMLCanvasElement | null>()

  constructor(private readonly scene: Scene) {}

  /** Draw `items` (oldest first). An empty list hides the caption stack. */
  show(items: readonly CueItem[], reducedMotion: boolean): void {
    if (items.length === 0) {
      if (this.frame) this.frame.rows = []
      return
    }
    const surface = sceneSurface(this.scene)
    if (!surface) return
    const { viewport, inset, ratio } = surface
    const k = uiScale(viewport)
    const key = `${k}:${viewport.width}:${ratio}`
    if (key !== this.key || !this.element || !this.frame) this.build(key, k, ratio)
    const drawn = sceneSkin(this.scene)
    if (drawn !== this.drawn) this.cache.clear()
    this.drawn = drawn
    const { safe, originX, originY } = uiSafeArea(viewport, k, inset)
    // Place for every row, so the first one does not jump, and a gap above them.
    const stack = { width: MAX_WIDTH, height: CUE_MAX * (ROW_HEIGHT + GAP) }
    const at = placeUi('top-left', stack, { x: MARGIN, y: MARGIN - GAP }, safe, occupiedUi(this.scene))
    ;(this.element as ScreenElement).pos = vec((originX + at.x * k) / ratio, (originY + (at.y + GAP) * k) / ratio)
    const frame = this.frame as CueFrame
    const rows: Row[] = []
    for (const item of items) {
      const canvas = this.raster(item.text, k)
      if (canvas) rows.push({ canvas, alpha: cueAlpha(item.age, reducedMotion) })
    }
    frame.rows = rows
  }

  hide(): void {
    if (this.frame) this.frame.rows = []
  }

  dispose(): void {
    this.element?.kill()
    this.element = null
    this.frame = null
    this.cache.clear()
  }

  private build(key: string, k: number, ratio: number): void {
    this.key = key
    this.cache.clear()
    this.element?.kill()
    const frame: CueFrame = {
      rows: [],
      width: MAX_WIDTH * k,
      rowHeight: ROW_HEIGHT * k,
      gap: GAP * k,
      ratio,
    }
    const element = new ScreenElement({ name: 'sound-cue', x: 0, y: 0, z: 1001, anchor: vec(0, 0) })
    element.graphics.use(new CueGraphic(frame))
    this.scene.add(element)
    this.element = element
    this.frame = frame
  }

  private raster(text: string, k: number): HTMLCanvasElement | null {
    const cached = this.cache.get(text)
    if (cached !== undefined) return cached
    const canvas = rasterCue(sceneSkin(this.scene), text, k)
    this.cache.set(text, canvas)
    return canvas
  }
}

/** One caption drawn once. Exported for its spec. */
export function rasterCue(drawn: DrawnSkin, text: string, k: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null
  let advance = 0
  for (const ch of text) advance += pixelAdvance(ch)
  const width = Math.min(MAX_WIDTH, Math.ceil(advance) + 2 * PAD_X)
  const surface = windowSurface(drawn, 'plate', { width: width * k, height: ROW_HEIGHT * k }, k)
  if (!surface) return null
  const { canvas, ctx } = surface
  ctx.fillStyle = drawn.skin.palette.text
  drawPixelText(ctx, text, PAD_X, (ROW_HEIGHT - PIXEL_LINE_HEIGHT) / 2, k, width - 2 * PAD_X)
  return canvas
}
