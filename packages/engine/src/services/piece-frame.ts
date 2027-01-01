import { Actor, Color, type Engine, type ExcaliburGraphicsContext, Graphic, vec } from 'excalibur'
import { zFor } from '../components/index.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { getCoveredAreas } from './covered-areas.ts'
import { enginePixelRatio } from './game-picture.ts'
import type { PieceArea, TilePoint } from './map-piece.ts'
import { rasterNameTag } from './name-tag.ts'
import { loadPixelFont, pixelFontReady } from './pixel-font.ts'
import type { UiRect } from './ui-anchor.ts'
import { getHostInset } from './ui-inset.ts'

/** The frame around a piece of the map that is being taken, with its size in tiles. */

const LINE = Color.fromHex('#ffffff')
const RIM = Color.fromHex('#1a1a1a')
/** In screen pixels, whatever the zoom. */
const LINE_WIDTH = 2
const LABEL_GAP = 6
/** The corner one can pull, from its middle. */
const KNOB = 9
const KNOB_COLOUR = Color.fromHex('#3584e4')

export interface FrameLook {
  /** The size stands below it and not above, where there is room for it. */
  readonly below?: boolean
  /** No size. */
  readonly isBare?: boolean
  /** A corner that can be pulled, as a point between the tiles. */
  readonly knob?: TilePoint
}

function pieceSizeLabel({ columns, rows }: Pick<PieceArea, 'columns' | 'rows'>): string {
  return `${columns} × ${rows}`
}

/** What one sees of the screen: between two edges, and not below what the app draws over it. */
interface SeenScreen {
  readonly top: number
  readonly bottom: number
  readonly covered: readonly UiRect[]
}

/**
 * Where the size stands at a frame, on the side that is wanted. Where the
 * screen ends there or a toolbar lies over it, it is on the other side; with
 * no room on either it stays as near to the wanted one as one can see it.
 */
export function labelTop(
  frame: { readonly from: number; readonly to: number },
  { left, width, height }: { readonly left: number; readonly width: number; readonly height: number },
  below: boolean,
  { top, bottom, covered }: SeenScreen,
): number {
  const isSeen = (y: number) =>
    y >= top &&
    y + height <= bottom &&
    !covered.some(
      (one) => left < one.x + one.width && one.x < left + width && y < one.y + one.height && one.y < y + height,
    )
  const sides = [frame.from - LABEL_GAP - height, frame.to + LABEL_GAP]
  const [wanted, other] = below ? sides.toReversed() : sides
  return [wanted, other].find(isSeen) ?? Math.max(top, Math.min(wanted, bottom - height))
}

/** Drawn on the screen and not on the map: seen from far away the lines and the size stay readable. */
class PieceFrameGraphic extends Graphic {
  private label: { text: string; k: number; picture: HTMLCanvasElement } | null = null

  constructor(
    private readonly engine: Engine,
    private readonly text: string,
    private readonly look: Pick<FrameLook, 'below'> & {
      readonly knob?: { readonly right: boolean; readonly down: boolean }
    },
    size: { width: number; height: number },
  ) {
    super(size)
    void loadPixelFont()
  }

  private labelAt(k: number): HTMLCanvasElement | null {
    if (this.label?.k !== k) {
      const picture = this.text && pixelFontReady() ? rasterNameTag(this.text, LINE, k) : null
      this.label = picture && { text: this.text, k, picture }
    }
    return this.label?.picture ?? null
  }

  protected _drawImage(ctx: ExcaliburGraphicsContext, x: number, y: number): void {
    const from = ctx.getTransform().multiply(vec(x, y))
    const to = ctx.getTransform().multiply(vec(x + this.width, y + this.height))
    ctx.save()
    ctx.resetTransform()
    const box = (outset: number, colour: Color, thickness: number) =>
      ctx.drawRectangle(
        vec(from.x - outset, from.y - outset),
        to.x - from.x + 2 * outset,
        to.y - from.y + 2 * outset,
        Color.Transparent,
        colour,
        thickness,
      )
    box(LINE_WIDTH, RIM, 2 * LINE_WIDTH)
    box(1, LINE, LINE_WIDTH)
    const { knob } = this.look
    if (knob) {
      const at = vec(knob.right ? to.x : from.x, knob.down ? to.y : from.y)
      ctx.drawCircle(at, KNOB, KNOB_COLOUR, LINE, LINE_WIDTH)
    }
    const ratio = enginePixelRatio(this.engine)
    const label = this.labelAt(Math.max(1, Math.ceil(ratio)))
    if (label) {
      const width = label.width / ratio
      const height = label.height / ratio
      const inset = getHostInset(this.engine)
      const screen = this.engine.screen.resolution
      const within = (value: number, low: number, high: number) => Math.max(low, Math.min(value, high))
      const left = within((from.x + to.x - width) / 2, inset.left, screen.width - inset.right - width)
      const top = labelTop({ from: from.y, to: to.y }, { left, width, height }, this.look.below ?? false, {
        top: inset.top,
        bottom: screen.height - inset.bottom,
        covered: getCoveredAreas(this.engine),
      })
      ctx.drawImage(label, Math.round(left), Math.round(top), width, height)
    }
    ctx.restore()
  }

  clone(): PieceFrameGraphic {
    return new PieceFrameGraphic(this.engine, this.text, this.look, { width: this.width, height: this.height })
  }
}

export function createPieceFrameActor(): Actor {
  const actor = new Actor({ name: 'piece-frame', anchor: vec(0, 0) })
  actor.z = zFor('overlay') + 60
  actor.graphics.anchor = vec(0, 0)
  actor.graphics.isVisible = false
  return actor
}

/** The tile the arrow keys are on: the frame of one tile, without its size. */
export function createMapCursorActor(): Actor {
  const actor = createPieceFrameActor()
  actor.name = 'map-cursor'
  return actor
}

export function refreshMapCursor(actor: Actor, scene: MapScene, at: TilePoint | null): void {
  const map = scene.mapResource?.mapData
  actor.graphics.isVisible = !!at && !!map
  if (!at || !map) return
  const { tileWidth: width, tileHeight: height } = map
  const drawn = actor.graphics.current
  if (drawn?.width !== width || drawn.height !== height) {
    actor.graphics.use(new PieceFrameGraphic(scene.engine, '', {}, { width, height }))
  }
  actor.pos = vec(at.x * width, at.y * height)
}

export function refreshPieceFrame(actor: Actor, scene: MapScene, area: PieceArea | null, look: FrameLook = {}): void {
  const map = scene.mapResource?.mapData
  if (!area || !map) {
    actor.graphics.isVisible = false
    return
  }
  const size = { width: area.columns * map.tileWidth, height: area.rows * map.tileHeight }
  const { below, isBare, knob } = look
  const corner = knob && { right: knob.x > area.x, down: knob.y > area.y }
  const text = isBare ? '' : pieceSizeLabel(area)
  actor.graphics.use(new PieceFrameGraphic(scene.engine, text, { below, ...(corner ? { knob: corner } : {}) }, size))
  actor.pos = vec(area.x * map.tileWidth, area.y * map.tileHeight)
  actor.graphics.isVisible = true
}
