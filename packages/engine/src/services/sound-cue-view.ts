import { type ExcaliburGraphicsContext, Graphic, type Scene, ScreenElement, vec } from 'excalibur'
import { uiScale } from '../utils/pixel-scale.ts'
import { DIALOGUE_DESIGN, DIALOGUE_FONT_SIZE } from './dialogue-layout.ts'
import { DIALOGUE_FONT_FAMILY } from './dialogue-raster.ts'
import { pixelAdvance } from './pixel-font.ts'
import { CUE_MAX, type CueItem, cueAlpha } from './sound-cue.ts'

/** Row height, padding, gap and screen margin, in UI pixels (one UI pixel = `k` device pixels). */
const ROW_HEIGHT = 18
const PAD_X = 6
const GAP = 2
const MARGIN = 8
const MAX_WIDTH = 160

const PANEL = '#15192b'
const BORDER = '#f2e8cf'
const TEXT = '#fff8e6'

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

/** Draws pre-rasterised caption rows, right-aligned and stacked. Per frame: one quad per row. */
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
        x + (s.width - row.canvas.width) / s.ratio,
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
 * The sound captions in the game canvas, top-right. Text is rasterised once
 * per distinct caption and surface size; a frame only re-points at cached
 * canvases and sets their opacity.
 */
export class SoundCueView {
  private element: ScreenElement | null = null
  private frame: CueFrame | null = null
  private key = ''
  private readonly cache = new Map<string, HTMLCanvasElement | null>()

  constructor(private readonly scene: Scene) {}

  /** Draw `items` (oldest first). An empty list hides the caption stack. */
  show(items: readonly CueItem[], reducedMotion: boolean): void {
    if (items.length === 0) {
      if (this.frame) this.frame.rows = []
      return
    }
    const screen = this.scene.engine?.screen
    if (!screen) return
    const ratio = screen.pixelRatio > 0 && Number.isFinite(screen.pixelRatio) ? screen.pixelRatio : 1
    const viewport = {
      width: Math.round(screen.resolution.width * ratio),
      height: Math.round(screen.resolution.height * ratio),
    }
    if (!(viewport.width > 0) || !(viewport.height > 0)) return
    const k = uiScale(viewport, DIALOGUE_DESIGN)
    const key = `${k}:${viewport.width}:${ratio}`
    if (key !== this.key || !this.element || !this.frame) this.build(key, k, viewport.width, ratio)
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

  private build(key: string, k: number, viewportWidth: number, ratio: number): void {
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
    element.pos = vec((viewportWidth - frame.width - MARGIN * k) / ratio, (MARGIN * k) / ratio)
    this.scene.add(element)
    this.element = element
    this.frame = frame
  }

  private raster(text: string, k: number): HTMLCanvasElement | null {
    const cached = this.cache.get(text)
    if (cached !== undefined) return cached
    const canvas = rasterRow(text, k)
    this.cache.set(text, canvas)
    return canvas
  }
}

function rasterRow(text: string, k: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null
  let advance = 0
  for (const ch of text) advance += pixelAdvance(ch)
  const width = Math.min(MAX_WIDTH, Math.ceil(advance) + 2 * PAD_X)
  const canvas = document.createElement('canvas') as HTMLCanvasElement
  canvas.width = Math.max(1, width * k)
  canvas.height = ROW_HEIGHT * k
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.fillStyle = BORDER
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = PANEL
  ctx.fillRect(k, k, canvas.width - 2 * k, canvas.height - 2 * k)
  ctx.fillStyle = TEXT
  ctx.font = `${DIALOGUE_FONT_SIZE * k}px ${DIALOGUE_FONT_FAMILY}`
  ctx.textBaseline = 'top'
  ctx.fillText(text, PAD_X * k, Math.round(((ROW_HEIGHT - DIALOGUE_FONT_SIZE) / 2) * k), (width - 2 * PAD_X) * k)
  return canvas
}
