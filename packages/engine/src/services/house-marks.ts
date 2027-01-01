import { Actor, Color, type ExcaliburGraphicsContext, Graphic, type Vector, vec } from 'excalibur'
import { zFor } from '../components/index.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import type { HousePlace } from './house-place.ts'
import type { PieceArea, TilePoint } from './map-piece.ts'
import { hatchSegments, WALL_HATCH_COLOR, WALL_HATCH_RIM } from './wall-hatch.ts'

/** What is seen on the map while a house is held over it, beside the house and its frame. */
export interface HouseMarks extends HousePlace {
  /** Where it stood; absent for a copy, which leaves no gap. */
  readonly from?: PieceArea
}

const RED = Color.fromHex(WALL_HATCH_COLOR)
const GREEN = Color.fromHex(EDITOR_CONSTANTS.FILL_PREVIEW_COLOR)
const WHITE = Color.fromHex(WALL_HATCH_RIM)
const DARK = Color.fromHex('#1a1a1a')
/** In screen pixels, whatever the zoom. */
const LINE = 2
const DASH = 6

/** Drawn on the screen and not on the map: seen from far away the lines stay readable. */
class HouseMarksGraphic extends Graphic {
  constructor(
    private readonly marks: HouseMarks,
    private readonly tile: { readonly width: number; readonly height: number },
  ) {
    // It is drawn wherever its actor is, see `forceOnScreen`: what is marked is at two places of the map.
    super({ width: 1, height: 1 })
  }

  protected _drawImage(ctx: ExcaliburGraphicsContext, x: number, y: number): void {
    const { marks, tile } = this
    const transform = ctx.getTransform()
    const corner = (at: TilePoint) => transform.multiply(vec(x + at.x * tile.width, y + at.y * tile.height))
    ctx.save()
    ctx.resetTransform()
    const line = (from: Vector, to: Vector, colour: Color, rim = DARK) => {
      ctx.drawLine(from, to, rim, LINE + 2)
      ctx.drawLine(from, to, colour, LINE)
    }
    const { from } = marks
    const dashes = from ? dashesAround(corner(from), corner({ x: from.x + from.columns, y: from.y + from.rows })) : []
    for (const [a, b] of dashes) line(a, b, WHITE)
    for (const at of marks.gone) {
      const [a, b] = [corner(at), corner({ x: at.x + 1, y: at.y + 1 })]
      for (const { x0, y0, x1, y1 } of hatchSegments({ x: a.x, y: a.y, width: b.x - a.x, height: b.y - a.y })) {
        ctx.drawLine(vec(x0 + 1, y0), vec(x1 + 1, y1), WHITE, 1)
        ctx.drawLine(vec(x0, y0), vec(x1, y1), RED, LINE)
      }
    }
    for (const at of marks.walledIn) {
      const [a, b] = [corner(at), corner({ x: at.x + 1, y: at.y + 1 })]
      ctx.drawRectangle(a, b.x - a.x, b.y - a.y, Color.Transparent, WHITE, LINE + 2)
      ctx.drawRectangle(a, b.x - a.x, b.y - a.y, Color.Transparent, RED, LINE)
    }
    if (marks.exit) this.drawArrow(corner(marks.exit), corner({ x: marks.exit.x + 1, y: marks.exit.y + 1 }), line)
    ctx.restore()
  }

  /** Down and out of the door; into the room where it is one. */
  private drawArrow(a: Vector, b: Vector, line: (from: Vector, to: Vector, colour: Color) => void): void {
    const { exit } = this.marks
    if (!exit) return
    const [middle, reach] = [(a.x + b.x) / 2, (b.x - a.x) / 4]
    const isUp = exit.isInward
    const [tail, head] = isUp ? [b.y - reach / 2, a.y + reach / 2] : [a.y + reach / 2, b.y - reach / 2]
    const back = isUp ? head + reach : head - reach
    const colour = exit.isFree ? GREEN : RED
    line(vec(middle, tail), vec(middle, head), colour)
    line(vec(middle - reach, back), vec(middle, head), colour)
    line(vec(middle + reach, back), vec(middle, head), colour)
  }

  clone(): HouseMarksGraphic {
    return new HouseMarksGraphic(this.marks, this.tile)
  }
}

/** The pieces of a dashed line around a box. */
function dashesAround(from: Vector, to: Vector): [Vector, Vector][] {
  const corners = [from, vec(to.x, from.y), to, vec(from.x, to.y)]
  return corners.flatMap((start, i) => {
    const end = corners[(i + 1) % corners.length]
    const way = end.sub(start)
    const length = way.magnitude
    const step = length > 0 ? way.scale(1 / length) : way
    return Array.from({ length: Math.ceil(length / (2 * DASH)) }, (_, n): [Vector, Vector] => [
      start.add(step.scale(n * 2 * DASH)),
      start.add(step.scale(Math.min((2 * n + 1) * DASH, length))),
    ])
  })
}

export function createHouseMarksActor(): Actor {
  const actor = new Actor({ name: 'house-marks', anchor: vec(0, 0) })
  actor.z = zFor('overlay') + 55
  actor.graphics.anchor = vec(0, 0)
  actor.graphics.isVisible = false
  actor.graphics.forceOnScreen = true
  return actor
}

export function refreshHouseMarks(actor: Actor, scene: MapScene, marks: HouseMarks | null): void {
  const map = scene.mapResource?.mapData
  actor.graphics.isVisible = !!marks && !!map
  if (marks && map) actor.graphics.use(new HouseMarksGraphic(marks, { width: map.tileWidth, height: map.tileHeight }))
}
