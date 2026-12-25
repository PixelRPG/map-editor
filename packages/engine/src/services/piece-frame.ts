import { Actor, Color, type Engine, type ExcaliburGraphicsContext, Graphic, vec } from 'excalibur'
import { zFor } from '../components/index.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { enginePixelRatio } from './game-picture.ts'
import type { PieceArea, TilePoint } from './map-piece.ts'
import { rasterNameTag } from './name-tag.ts'
import { loadPixelFont, pixelFontReady } from './pixel-font.ts'
import { getHostInset } from './ui-inset.ts'

/** The frame around a piece of the map that is being taken, with its size in tiles. */

const LINE = Color.fromHex('#ffffff')
const RIM = Color.fromHex('#1a1a1a')
/** In screen pixels, whatever the zoom. */
const LINE_WIDTH = 2
const LABEL_GAP = 6

export function pieceSizeLabel({ columns, rows }: Pick<PieceArea, 'columns' | 'rows'>): string {
  return `${columns} × ${rows}`
}

/** Drawn on the screen and not on the map: seen from far away the lines and the size stay readable. */
export class PieceFrameGraphic extends Graphic {
  private label: { text: string; k: number; picture: HTMLCanvasElement } | null = null

  constructor(
    private readonly engine: Engine,
    private readonly text: string,
    private readonly below: boolean,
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
    const ratio = enginePixelRatio(this.engine)
    const label = this.labelAt(Math.max(1, Math.ceil(ratio)))
    if (label) {
      const width = label.width / ratio
      const height = label.height / ratio
      const inset = getHostInset(this.engine)
      const screen = this.engine.screen.resolution
      const within = (value: number, low: number, high: number) => Math.max(low, Math.min(value, high))
      const left = within((from.x + to.x - width) / 2, inset.left, screen.width - inset.right - width)
      const top = this.below ? to.y + LABEL_GAP : from.y - LABEL_GAP - height
      ctx.drawImage(
        label,
        Math.round(left),
        Math.round(within(top, inset.top, screen.height - inset.bottom - height)),
        width,
        height,
      )
    }
    ctx.restore()
  }

  clone(): PieceFrameGraphic {
    return new PieceFrameGraphic(this.engine, this.text, this.below, { width: this.width, height: this.height })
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
    actor.graphics.use(new PieceFrameGraphic(scene.engine, '', false, { width, height }))
  }
  actor.pos = vec(at.x * width, at.y * height)
}

export function refreshPieceFrame(actor: Actor, scene: MapScene, area: PieceArea | null, below: boolean): void {
  const map = scene.mapResource?.mapData
  if (!area || !map) {
    actor.graphics.isVisible = false
    return
  }
  const size = { width: area.columns * map.tileWidth, height: area.rows * map.tileHeight }
  actor.graphics.use(new PieceFrameGraphic(scene.engine, pieceSizeLabel(area), below, size))
  actor.pos = vec(area.x * map.tileWidth, area.y * map.tileHeight)
  actor.graphics.isVisible = true
}
