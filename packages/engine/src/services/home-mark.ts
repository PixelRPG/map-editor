import { Actor, Color, type ExcaliburGraphicsContext, Graphic, vec } from 'excalibur'
import { zFor } from '../components/index.ts'
import { resolvePlacementDefinition } from '../entity/data-access.ts'
import { buildPlacementGraphic } from '../entity/placement-graphic.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import type { ObjectPlacement } from '../types/data/index.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import { showsBeginning } from './as-it-begins.ts'
import { placementById } from './map-lookup.ts'
import { RimmedRectangle } from './rimmed-rectangle.ts'
import { isBuiltInRun } from './runtime-mode.ts'
import { bodyOfThing, isAtHome } from './things-seen.ts'

/** Below the ring of whoever stands on it. */
const Z = zFor('overlay') + 20
/** In pixels of the map. */
const DOT_GAP = 6
const DOT_RADIUS = 1.75
const DOT = Color.fromHex(EDITOR_CONSTANTS.SELECTION_HIGHLIGHT_COLOR)
/** Around each, or they get lost on a path of nearly the same colour. */
const RIM = Color.fromHex('#1a1a1a')
const RIM_WIDTH = 0.5

/** What is drawn for one thing that is elsewhere by now. */
export interface HomeMark {
  /** What it was drawn from: a changed thing is another one. */
  readonly of: ObjectPlacement
  readonly isChosen: boolean
  readonly home: Actor
  /** The dots to where it is. */
  readonly way: Actor
}

/**
 * Whoever builds in a run chose a thing that is elsewhere by now, or points at it: where it begins it is
 * seen half through, and dots lead from there to where it is. A dashed frame is around the place while the
 * thing is chosen, because that is the place they move and that is in the map. `marks` is changed in place,
 * by placement id.
 */
export function refreshHomeMarks(
  scene: MapScene,
  marks: Map<string, HomeMark>,
  { chosen, pointed }: { readonly chosen: readonly string[]; readonly pointed: string | undefined },
): void {
  const isShown = isBuiltInRun(scene) && !showsBeginning(scene)
  const ids = new Set(isShown ? [...chosen, ...(pointed === undefined ? [] : [pointed])] : [])
  for (const id of ids) {
    const thing = placementById(scene.mapResource.mapData, id)
    const body = bodyOfThing(scene, id)
    if (!thing || isAtHome(thing, body)) ids.delete(id)
    else show(scene, marks, { thing, body, isChosen: chosen.includes(id) })
  }
  for (const id of [...marks.keys()]) if (!ids.has(id)) drop(marks, id)
}

function drop(marks: Map<string, HomeMark>, id: string): void {
  marks.get(id)?.home.kill()
  marks.get(id)?.way.kill()
  marks.delete(id)
}

function show(
  scene: MapScene,
  marks: Map<string, HomeMark>,
  { thing, body, isChosen }: { thing: ObjectPlacement; body: Actor | null; isChosen: boolean },
): void {
  const known = marks.get(thing.id)
  if (known && (known.of !== thing || known.isChosen !== isChosen)) drop(marks, thing.id)
  let mark = marks.get(thing.id)
  if (!mark) {
    mark = { of: thing, isChosen, home: homeOf(scene, thing, isChosen), way: new Actor({ name: 'home-way', z: Z }) }
    mark.way.graphics.anchor = vec(0, 0)
    marks.set(thing.id, mark)
    scene.add(mark.home)
    scene.add(mark.way)
  }
  const { home, way } = mark
  way.graphics.isVisible = body !== null
  if (!body) return
  const { current } = way.graphics
  const dots = current instanceof Dots && current.leadsTo(body, home) ? current : new Dots(home, body)
  if (dots !== current) way.graphics.use(dots)
  way.pos.setTo(Math.min(home.pos.x, body.pos.x), Math.min(home.pos.y, body.pos.y))
}

function homeOf(scene: MapScene, thing: ObjectPlacement, isChosen: boolean): Actor {
  const { mapResource, componentRegistry } = scene
  const { tileWidth: width, tileHeight: height } = mapResource.mapData
  const home = new Actor({
    name: `home-mark:${thing.id}`,
    x: (thing.tileX + 0.5) * width,
    y: (thing.tileY + 0.5) * height,
    width,
    height,
    z: Z,
  })
  const def = resolvePlacementDefinition(thing, scene.entityLibrary)
  const picture =
    def && buildPlacementGraphic(def, mapResource, width, height, componentRegistry, { isBare: true, isFaint: true })
  if (picture) home.graphics.use(picture)
  if (!isChosen) return home
  const frame = new Actor({ name: 'home-frame', width, height })
  frame.graphics.use(
    new RimmedRectangle({
      width,
      height,
      color: Color.Transparent,
      strokeColor: Color.fromHex(EDITOR_CONSTANTS.SELECTION_HIGHLIGHT_COLOR),
      lineWidth: EDITOR_CONSTANTS.SELECTION_HIGHLIGHT_LINE_WIDTH,
      lineDash: [3, 2],
    }),
  )
  home.addChild(frame)
  return home
}

/** A dotted line from one place to another, drawn from its upper left corner. */
class Dots extends Graphic {
  private readonly by: { readonly x: number; readonly y: number }

  constructor(from: Actor, to: Actor) {
    const by = { x: to.pos.x - from.pos.x, y: to.pos.y - from.pos.y }
    super({ width: Math.abs(by.x) + 1, height: Math.abs(by.y) + 1 })
    this.by = by
  }

  leadsTo(to: Actor, from: Actor): boolean {
    return to.pos.x - from.pos.x === this.by.x && to.pos.y - from.pos.y === this.by.y
  }

  protected _drawImage(ctx: ExcaliburGraphicsContext, x: number, y: number): void {
    const { x: dx, y: dy } = this.by
    const count = Math.floor(Math.hypot(dx, dy) / DOT_GAP)
    const [left, top] = [x + Math.max(0, -dx), y + Math.max(0, -dy)]
    for (let i = 1; i < count; i++) {
      ctx.drawCircle(vec(left + (dx * i) / count, top + (dy * i) / count), DOT_RADIUS, DOT, RIM, RIM_WIDTH)
    }
  }

  clone(): Dots {
    return this
  }
}
