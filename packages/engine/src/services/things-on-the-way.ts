import type { Actor, EventEmitter, Scene } from 'excalibur'
import { PlacementIdComponent } from '../components/placement-id.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { actorFoot, type FootPoint, type TileCoord } from './actor-tile.ts'
import { moveFigure, setFigureLayer } from './figure-layers.ts'
import type { WaterEnd } from './into-water.ts'
import { isOpenWater } from './open-water.ts'
import { middleOf } from './placed-picture.ts'
import { ARC_PX, flightStep, type SeenFlight, shadowOf, showShadow } from './seen-flight.ts'
import { HOP_PX, type SeenWay, standingOn, stepOf, wayFrom } from './seen-way.ts'
import { type IntoWater, intoWaterAt, Splashes } from './splashes.ts'
import { FLIES, flightMs } from './throw-way.ts'

const PUT_DOWN_MS = 180
/** For whom a thing gives way; a tile takes so long. */
const SLIDE_MS = 220

/** What is said of a throw. */
export interface Thrown {
  readonly steps: number
  readonly aim?: TileCoord
  readonly into?: WaterEnd
}

/** A place in the draw order for a while, before what it would stand behind, and the one it has of its own. */
interface Raised {
  readonly z: number
  readonly own: number
}

interface Way extends SeenWay {
  /** Only of a thrown thing. */
  readonly flight: SeenFlight | null
  readonly raised: Raised | null
}

/**
 * The things that are seen somewhere else than on their tile: on the way down from a head, in the air, in the
 * water, or giving way to somebody. Each comes to its tile by itself, from wherever it was seen last.
 */
export class ThingsOnTheWay {
  private readonly ways = new Map<Actor, Way>()
  /** Where each thing stood in the frame before. */
  private stood = new WeakMap<Actor, FootPoint>()
  private readonly splashes: Splashes

  constructor(
    private readonly scene: Scene,
    private readonly mapResource: MapResource,
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly reducedMotion: () => boolean,
  ) {
    this.splashes = new Splashes(scene, mapResource)
  }

  /** Before anything is shown in a frame. */
  update(elapsedMs: number): void {
    for (const [thing, { flight }] of this.ways) {
      if (thing.isActive) continue
      // What broke in the air, or is under water where the run is led: that may be known here a moment early.
      if (flight?.water) this.splash(thing, flight.water)
      this.ways.delete(thing)
    }
    for (const thing of this.splashes.update(elapsedMs)) this.comeAshore(thing)
  }

  /** `thing` is on a tile. Draws it where it is on its way there. */
  show(thing: Actor, elapsedMs: number): void {
    if (this.splashes.has(thing)) return
    const { x, y } = thing.pos
    const before = this.stood.get(thing)
    const hasMoved = before !== undefined && (before.x !== x || before.y !== y)
    if (!before || hasMoved) this.stood.set(thing, { x, y })
    if (!hasMoved && !this.ways.has(thing)) return
    const at = middleOf(thing)
    // One that flies at somebody goes there first, wherever it lands.
    if (hasMoved && !this.ways.get(thing)?.flight?.to) {
      const from = this.ways.get(thing)?.seen ?? { x: at.x + before.x - x, y: at.y + before.y - y }
      this.begin(thing, from, SLIDE_MS, 0)
    }
    const way = this.ways.get(thing)
    if (!way) return
    way.ageMs += elapsedMs
    if (way.flight) {
      this.showFlying(thing, way, way.flight, at)
      return
    }
    const { left, move } = stepOf(way, at)
    if (left === 0) this.stop(thing)
    else this.draw(thing, way, at, move)
  }

  /** Somebody has `thing` over the head from now on. Tells where its middle was seen last: over another head, in the air, or where it stood. */
  take(thing: Actor): FootPoint {
    this.comeAshore(thing)
    const { x, y } = middleOf(thing)
    const stood = this.stood.get(thing) ?? thing.pos
    const from = this.ways.get(thing)?.seen ?? { x: x + stood.x - thing.pos.x, y: y + stood.y - thing.pos.y }
    this.stop(thing)
    return { ...from }
  }

  /** `thing` is over no head any more, where it was seen at `from`. */
  letGo(thing: Actor, from: FootPoint): void {
    this.begin(thing, from, PUT_DOWN_MS, HOP_PX)
    this.stood.set(thing, { x: thing.pos.x, y: thing.pos.y })
  }

  /** Turns the way down of `thing` into a flight. */
  throwFrom(hero: Actor, thing: Actor, { steps, aim, into }: Thrown): void {
    const way = this.ways.get(thing)
    if (!way || way.flight) return
    const from = actorFoot(hero)
    const water = aim && into ? intoWaterAt(this.scene, this.mapResource, aim, into) : null
    const to = water ? standingOn(thing, water.line) : aim ? this.middleOver(thing, aim) : null
    this.ways.set(thing, {
      ...way,
      ms: flightMs(steps),
      hop: this.reducedMotion() ? 0 : ARC_PX,
      flight: { from, shadow: shadowOf(thing), steps, to, water },
      raised: water && this.raise(thing, from.y, water),
    })
  }

  /** `thing` has met somebody on its way, where the run is led. */
  hit(thing: Actor): void {
    const way = this.ways.get(thing)
    if (way?.flight) this.fall(thing, way.seen)
    // It went under here already.
    else this.comeAshore(thing)
  }

  clear(): void {
    for (const thing of [...this.ways.keys()]) this.stop(thing)
    this.splashes.clear()
    this.stood = new WeakMap()
  }

  private begin(thing: Actor, from: FootPoint, ms: number, hop: number, raised: Raised | null = null): void {
    this.endWay(thing)
    this.ways.set(thing, { ...wayFrom(from, ms, this.reducedMotion() ? 0 : hop), flight: null, raised })
  }

  /** `thing` was on its way to somewhere else and goes to its tile from there: what breaks now does so there. */
  private fall(thing: Actor, from: FootPoint): void {
    this.begin(thing, from, PUT_DOWN_MS, HOP_PX)
  }

  private showFlying(thing: Actor, way: Way, flight: SeenFlight, at: FootPoint): void {
    const done = way.ageMs / way.ms
    const { water, to } = flight
    // Water is no ground to hop on. Somebody who builds may have painted it away meanwhile.
    if (water && done >= FLIES && isOpenWater(this.scene, this.mapResource, water.tile)) {
      this.splash(thing, water)
      return
    }
    if (done >= 1) {
      if (to && Math.hypot(to.x - at.x, to.y - at.y) > 1) this.fall(thing, to)
      else this.stop(thing)
      return
    }
    const move = flightStep(way, flight, at)
    this.draw(thing, way, at, move)
    showShadow(thing, way, flight, at, move)
  }

  private draw(thing: Actor, way: Way, at: FootPoint, move: FootPoint): void {
    way.seen = { x: at.x + move.x, y: at.y + move.y }
    moveFigure(thing, { ...move, isThrown: way.flight !== null })
  }

  private splash(thing: Actor, water: IntoWater): void {
    const { tileX, tileY } = thing.get(TileTransformComponent) ?? water.tile
    const placementId = thing.get(PlacementIdComponent)?.id
    this.stop(thing)
    this.splashes.begin(thing, water, { tileX, tileY }, this.reducedMotion())
    if (placementId) this.events.emit(EngineEvent.THING_SPLASHED, { placementId, ...water.tile })
  }

  /** `thing` was in the water and is seen on its tile from now on. */
  private comeAshore(thing: Actor): void {
    const left = this.splashes.leave(thing)
    if (!left) return
    this.stood.set(thing, { x: thing.pos.x, y: thing.pos.y })
    if (this.reducedMotion()) return
    const { tileY } = thing.get(TileTransformComponent) ?? left.water.tile
    const raised = this.raise(thing, tileY * this.mapResource.mapData.tileHeight, left.water)
    this.begin(thing, standingOn(thing, left.at), PUT_DOWN_MS, HOP_PX, raised)
  }

  /** `thing` goes before the posts of a well, in and out. Behind the well, at `y`, it is behind its roof. */
  private raise(thing: Actor, y: number, { z, tile }: IntoWater): Raised | null {
    const own = thing.z
    if (z <= own || y < tile.tileY * this.mapResource.mapData.tileHeight) return null
    thing.z = z
    return { z, own }
  }

  /** Where the middle of `thing` would be if it stood on that tile. */
  private middleOver(thing: Actor, { tileX, tileY }: TileCoord): FootPoint {
    const { tileWidth, tileHeight } = this.mapResource.mapData
    const { x, y } = middleOf(thing)
    const at = thing.get(TileTransformComponent)
    return { x: x + (tileX - at.tileX) * tileWidth, y: y + (tileY - at.tileY) * tileHeight }
  }

  private stop(thing: Actor): void {
    this.endWay(thing)
    if (this.ways.delete(thing)) moveFigure(thing, null)
  }

  private endWay(thing: Actor): void {
    const way = this.ways.get(thing)
    if (!way) return
    // It may have come down on another tile meanwhile, and has the place of that.
    if (way.raised && thing.z === way.raised.z) thing.z = way.raised.own
    if (way.flight) setFigureLayer(thing, 'shadow', null)
  }
}
