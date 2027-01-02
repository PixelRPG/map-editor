import { Actor, CollisionType, type Scene } from 'excalibur'
import { SplashComponent } from '../components/splash.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { FootPoint, TileCoord } from './actor-tile.ts'
import { depthZ } from './depth-sort.ts'
import { moveFigure } from './figure-layers.ts'
import { BOBS_MS, driftMs, type WaterEnd } from './into-water.ts'
import { openWaterAt } from './open-water.ts'
import { insideOf } from './placed-picture.ts'
import { SPLASH_MS, SplashGraphic, type Swimmer, swimmerOf } from './splash-graphic.ts'
import { depthMap } from './tile-cover.ts'
import { picturesAt } from './tile-surface.ts'
import { type WaterPicture, waterPicture } from './water-picture.ts'

/** So long a thing stays out of sight that is not taken away after it went under: the leader may have seen it otherwise. */
const LOST_MS = 2000

/** Something on its way into water. */
export interface IntoWater {
  readonly tile: TileCoord
  readonly end: WaterEnd
  /** Where its lower edge goes: on the line of the water. */
  readonly line: FootPoint
  readonly water: WaterPicture
  /** In the draw order: before all that stands around an opening, where nobody swims. */
  readonly z: number
}

/** What fell in, and has no body of its own to be seen meanwhile. */
interface Swims {
  readonly splash: Actor
  readonly picture: SplashGraphic
  readonly swimmer: Swimmer | null
  readonly at: IntoWater
  /** To where it swims, from the line; `null` = it goes under. */
  readonly way: FootPoint | null
  readonly ms: number
  readonly wasVisible: boolean
  ageMs: number
}

/** Where `tile` has water, for something that is thrown there. */
export function intoWaterAt(scene: Scene, map: MapResource, tile: TileCoord, end: WaterEnd): IntoWater {
  const water = waterPicture(scene, map)
  const line = water.lineOn(tile)
  return { tile, end, line, water, z: depthOf(scene, map, tile, line) }
}

/** Posts and a roof over a well stand behind its opening, though they are above the hero. */
function depthOf(scene: Scene, mapResource: MapResource, tile: TileCoord, line: FootPoint): number {
  const map = depthMap(mapResource)
  if (openWaterAt(scene, mapResource, tile) !== 'walled') return depthZ({ plane: 'hero', footY: line.y, map })
  const { tileX, tileY } = tile
  const isBelow = (y: number) => [...picturesAt(mapResource, tileX, y)].some(({ plane }) => plane === 'overlay')
  if (isBelow(tileY - 1) && !isBelow(tileY)) return depthZ({ plane: 'overlay', footY: 0, map }) + 0.5
  return depthZ({ plane: 'hero', footY: (tileY + 1) * mapResource.mapData.tileHeight, map }) + 0.01
}

/**
 * The splashes on one map, and the things that fell in: each is drawn with its splash, cut at the
 * line of the water, and hidden where it stands. Only what one sees.
 */
export class Splashes {
  private readonly splashes = new Map<Actor, { readonly picture: SplashGraphic; ageMs: number }>()
  private readonly swimming = new Map<Actor, Swims>()

  constructor(
    private readonly scene: Scene,
    private readonly map: MapResource,
  ) {}

  /** `thing` falls into the water now. It goes back to `shore` when it swims. */
  begin(thing: Actor, at: IntoWater, shore: TileCoord, isStill: boolean): void {
    const inside = insideOf(thing)
    const swimmer = inside && thing.graphics.isVisible ? swimmerOf(inside) : null
    const { line, water, end, z } = at
    const isWater = (x: number, y: number) => water.isWater(line.x + x, line.y + y)
    const picture = new SplashGraphic({ swimmer, swims: end === 'drifts', isStill, isWater })
    const splash = new Actor({ name: 'splash', ...line, z, collisionType: CollisionType.PreventCollision })
    splash.graphics.use(picture)
    splash.addComponent(new SplashComponent())
    this.splashes.set(splash, { picture, ageMs: 0 })
    this.scene.add(splash)
    if (end === 'sinks' && !thing.isActive) return
    const way = end === 'drifts' ? wayAshore(at, shore, this.map, swimmer, isStill) : null
    const ms = end === 'drifts' ? driftMs(at.tile, shore) : LOST_MS
    const wasVisible = thing.graphics.isVisible
    this.swimming.set(thing, { splash, picture, swimmer, at, way, ms, wasVisible, ageMs: 0 })
    thing.graphics.isVisible = false
    moveFigure(thing, { x: 0, y: 0, isThrown: true })
  }

  has(thing: Actor): boolean {
    return this.swimming.has(thing)
  }

  /** `thing` is a body of its own again. Answers out of which water, and where its lower edge was seen last. */
  leave(thing: Actor): { readonly at: FootPoint; readonly water: IntoWater } | null {
    const swims = this.swimming.get(thing)
    if (!swims) return null
    this.letGo(thing, swims)
    const { at, picture } = swims
    const { x, y } = picture.swum ?? { x: 0, y: 0 }
    picture.swum = null
    return { at: { x: at.line.x + x, y: at.line.y + y }, water: at }
  }

  /** Answers which things are to be seen where they stand from now on. */
  update(elapsedMs: number): Actor[] {
    const ashore: Actor[] = []
    for (const [thing, swims] of this.swimming) {
      swims.ageMs += elapsedMs
      const { ageMs, ms, way, picture } = swims
      // It was taken away, as it should be. Its picture goes on.
      if (!thing.isActive) this.letGo(thing, swims)
      else if (ageMs >= ms) ashore.push(thing)
      else if (way && picture.swum) {
        const done = Math.max(0, (ageMs - BOBS_MS) / (ms - BOBS_MS))
        picture.swum = { x: way.x * done, y: way.y * done }
      }
    }
    const swimming = new Set([...this.swimming.values()].map(({ splash }) => splash))
    for (const [splash, one] of this.splashes) {
      one.ageMs += elapsedMs
      one.picture.ageMs = one.ageMs
      if (one.ageMs >= SPLASH_MS && !swimming.has(splash)) this.remove(splash)
    }
    return ashore
  }

  clear(): void {
    for (const thing of [...this.swimming.keys()]) this.leave(thing)
    for (const splash of [...this.splashes.keys()]) this.remove(splash)
  }

  private letGo(thing: Actor, { wasVisible }: Swims): void {
    this.swimming.delete(thing)
    thing.graphics.isVisible = wasVisible
    moveFigure(thing, null)
  }

  private remove(splash: Actor): void {
    this.splashes.delete(splash)
    this.scene.world.remove(splash, false)
  }
}

/** As far toward the shore as there is water below it. */
function wayAshore(
  { line, tile, water }: IntoWater,
  shore: TileCoord,
  { mapData: { tileWidth, tileHeight } }: MapResource,
  swimmer: Swimmer | null,
  isStill: boolean,
): FootPoint {
  const [toX, toY] = [Math.sign(shore.tileX - tile.tileX), Math.sign(shore.tileY - tile.tileY)]
  // Beside them it may be across a corner: then it swims along the longer side.
  const isAcross = Math.abs(shore.tileX - tile.tileX) >= Math.abs(shore.tileY - tile.tileY)
  const [dx, dy] = isAcross ? [toX, 0] : [0, toY]
  if (isStill) return { x: 0, y: 0 }
  const most = isAcross
    ? Math.abs(shore.tileX - tile.tileX) * tileWidth
    : Math.abs(shore.tileY - tile.tileY) * tileHeight
  const half = isAcross ? (swimmer?.width ?? 0) / 2 : 0
  let px = 0
  while (px < most && water.isWater(line.x + dx * (px + 1 + half), line.y + dy * (px + 1))) px++
  return { x: dx * px, y: dy * px }
}
