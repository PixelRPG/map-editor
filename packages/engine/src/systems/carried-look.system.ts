import { type Actor, type EventEmitter, type Query, type Scene, System, SystemType, type World } from 'excalibur'
import { CarriableComponent } from '../components/carriable.component.ts'
import { CarriesComponent } from '../components/carries.component.ts'
import { type FigureMove, FigureLayersComponent } from '../components/figure-layers.component.ts'
import { PlacementIdComponent } from '../components/placement-id.component.ts'
import { PlayerActorComponent, PlayerComponent } from '../components/player-actor.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import { actorFoot, type FootPoint, type TileCoord } from '../services/actor-tile.ts'
import { bodyOf } from '../services/body-name.ts'
import { hatOver, moveFigure, restsOnHead, setFigureLayer } from '../services/figure-layers.ts'
import { figurePoints } from '../services/figure-points.ts'
import { carriedStep, showHero } from '../services/hero-picture.ts'
import { GroundShadowGraphic } from '../services/ground-shadow.ts'
import { heroOf } from '../services/heroes.ts'
import { isOpenWater } from '../services/open-water.ts'
import { inkOf } from '../services/picture-ink.ts'
import type { WaterEnd } from '../services/into-water.ts'
import { insideOf, middleOf } from '../services/placed-picture.ts'
import { raisedHands } from '../services/raised-hands.ts'
import { isWorldAlive } from '../services/runtime-mode.ts'
import { type IntoWater, intoWaterAt, Splashes } from '../services/splashes.ts'
import { FLIES, flightMs, flownAfter } from '../services/throw-way.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { Facing } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

const LIFT_MS = 260
const PUT_DOWN_MS = 180
/** For whom a thing gives way; a tile takes so long. */
const SLIDE_MS = 220
/** So high it goes on its way up and down, in px. */
const HOP_PX = 5
/** A thrown thing goes that much higher than over the head, and hops so high once it is there. */
const ARC_PX = 8
const BOUNCE_PX = 2
/** So wide its shadow is, as a part of itself. */
const SHADOW_SHARE = 0.8
/** So far from whoever throws one sees it, in px: before that it would lie on them. */
const SHADOW_FROM_PX = 10

/** A thing on its way from where it was seen last. */
interface Way {
  readonly fromX: number
  readonly fromY: number
  readonly ms: number
  readonly hop: number
  readonly flight: SeenFlight | null
  readonly raised: Raised | null
  ageMs: number
  /** Where its middle was drawn last. */
  seen: FootPoint
}

/** Only of a thrown thing. */
interface SeenFlight {
  /** From where its shadow goes. */
  readonly from: FootPoint
  readonly shadow: GroundShadowGraphic
  readonly steps: number
  /** Where its middle goes if it was thrown at an enemy or into water; `null` = to its own tile. */
  readonly to: FootPoint | null
  readonly water: IntoWater | null
}

/** A place in the draw order for a while, before what it would stand behind, and the one it has of its own. */
interface Raised {
  readonly z: number
  readonly own: number
}

/** A throw nobody has seen yet. */
interface Thrown {
  readonly steps: number
  readonly aim?: TileCoord
  readonly into?: WaterEnd
}

interface Held {
  readonly thing: Actor
  readonly wasVisible: boolean
  readonly way: Way
  /** Where its middle was drawn last. */
  readonly seen: FootPoint
  /** How the hero is moved in this step, `null` where the steps are drawn. */
  step: FigureMove | null
  hands: { readonly facing: Facing; readonly hatPx: number; readonly picture: ReturnType<typeof raisedHands> } | null
}

/**
 * Shows what is carried: over the head, with two small hands, and on its way up and
 * down. A thing that gives way slides there, and a thrown one flies, with its shadow below it, and falls
 * where it hits somebody, or into water ({@link Splashes}). All of it follows from where things are
 * and what is said of a throw, so each device works it out for itself.
 */
export class CarriedLookSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'senses'

  private scene: Scene | null = null
  private carriers: Query<typeof PlayerComponent | typeof CarriesComponent> | null = null
  private lying: Query<typeof CarriableComponent | typeof TileTransformComponent> | null = null
  private readonly held = new Map<Actor, Held>()
  /** Where each thing stood in the frame before. */
  private stood = new WeakMap<Actor, FootPoint>()
  private readonly ways = new Map<Actor, Way>()

  /** Thrown, and still seen over the head it was thrown from. */
  private readonly thrown = new Map<Actor, Thrown>()
  private splashes: Splashes | null = null
  private readonly subscriptions = new SubscriptionScope()
  private frame = 0

  constructor(
    private readonly mapResource: MapResource,
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly reducedMotion: () => boolean = () => false,
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.splashes = new Splashes(scene, this.mapResource)
    this.carriers = world.queryManager.createQuery([PlayerComponent, CarriesComponent])
    this.lying = world.queryManager.createQuery([CarriableComponent, TileTransformComponent])
    this.subscriptions.add(
      this.events.on(EngineEvent.THING_THROWN, ({ playerId, placementId, steps, aim, into }) => {
        const hero = heroOf(scene, playerId)
        const thing = bodyOf(scene, { placementId })
        if (!hero || !thing) return
        if (this.held.get(hero)?.thing === thing) this.thrown.set(hero, { steps, aim, into })
        // Another device may hear of the throw after it has seen the thing on its new tile.
        else this.throwFrom(hero, thing, { steps, aim, into })
      }),
      this.events.on(EngineEvent.THING_HIT, ({ playerId, placementId }) => {
        const thing = bodyOf(scene, { placementId })
        const way = thing && this.ways.get(thing)
        if (thing && way?.flight) this.fall(thing, way.seen)
        // It went under here already, and met somebody on the way where the run is led.
        else if (thing) this.comeAshore(thing)
        // Where all of the flight went by in one frame.
        const hero = heroOf(scene, playerId)
        if (hero) this.thrown.delete(hero)
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    this.clear()
    this.scene = null
    this.splashes = null
    this.carriers = null
    this.lying = null
  }

  public onUpdate(elapsedMs: number): void {
    const scene = this.scene
    if (!scene) return
    if (!isWorldAlive(scene)) {
      this.clear()
      return
    }
    for (const [hero, { thing }] of this.held) {
      if (hero.get(CarriesComponent)?.thing !== thing || !hero.isActive) this.letGo(hero)
    }
    for (const [thing, { flight }] of this.ways) {
      if (thing.isActive) continue
      // What broke in the air, or is under water where the run is led: that may be known here a moment early.
      if (flight?.water) this.splash(thing, flight.water)
      this.ways.delete(thing)
    }
    for (const thing of this.splashes?.update(elapsedMs) ?? []) this.comeAshore(thing)
    for (const hero of (this.carriers?.entities ?? []) as Actor[]) this.showOver(hero, elapsedMs)
    for (const thing of (this.lying?.entities ?? []) as Actor[]) this.showLying(thing, elapsedMs)
  }

  private showOver(hero: Actor, elapsedMs: number): void {
    const thing = hero.get(CarriesComponent)?.thing
    const picture = thing && insideOf(thing)
    if (!thing || !picture) return
    const held = this.held.get(hero) ?? this.take(hero, thing)
    thing.graphics.isVisible = false
    // Excalibur forgets what is hidden, and a carried flame shall flicker.
    this.frame++
    thing.graphics.update(elapsedMs, this.frame)
    const { way, seen } = held
    way.ageMs += elapsedMs
    const y = restsOnHead(hero, picture)
    const { head } = figurePoints(hero)
    const [toX, toY] = [hero.pos.x + head.x, hero.pos.y + head.y + y]
    const { left, up } = leftOf(way)
    const [dx, dy] = [(way.fromX - toX) * left, (way.fromY - toY) * left - up]
    seen.x = toX + dx
    seen.y = toY + dy
    setFigureLayer(hero, 'carried', { picture, at: 'head', x: dx, y: y + dy })
    if (left > 0) return
    this.raiseArms(hero, held)
    const facing = hero.get(PlayerActorComponent)?.facing ?? 'down'
    const hatPx = hatOver(hero)
    if (held.hands?.facing !== facing || held.hands.hatPx !== hatPx) {
      held.hands = { facing, hatPx, picture: raisedHands(hero, facing, picture, hatPx) }
    }
    const hands = held.hands.picture
    setFigureLayer(hero, 'hands', hands && { picture: hands, at: 'head', x: 0, y: 0 })
  }

  /** The hands are at the thing from now on, and the hero looks like it if somebody drew that. */
  private raiseArms(hero: Actor, held: Held): void {
    setArms(hero, true)
    const y = carriedStep(hero)
    if (y === (held.step?.y ?? 0)) return
    held.step = y === 0 ? null : { x: 0, y }
    moveFigure(hero, held.step)
  }

  private take(hero: Actor, thing: Actor): Held {
    this.comeAshore(thing)
    const from = this.seenAt(thing)
    this.stop(thing)
    const held: Held = {
      thing,
      wasVisible: thing.graphics.isVisible,
      way: this.wayFrom(from, LIFT_MS, HOP_PX),
      seen: { ...from },
      hands: null,
      step: null,
    }
    this.held.set(hero, held)
    return held
  }

  /** Where the middle of `thing` was seen last: over another head, in the air, or where it stood. */
  private seenAt(thing: Actor): FootPoint {
    const way = this.ways.get(thing)
    if (way) return { ...way.seen }
    const { x, y } = middleOf(thing)
    const stood = this.stood.get(thing) ?? thing.pos
    return { x: x + stood.x - thing.pos.x, y: y + stood.y - thing.pos.y }
  }

  private letGo(hero: Actor): void {
    const held = this.held.get(hero)
    if (!held) return
    this.held.delete(hero)
    setArms(hero, false)
    // Whoever has fallen by now lies as they lie.
    if (held.step && hero.get(FigureLayersComponent)?.move === held.step) moveFigure(hero, null)
    setFigureLayer(hero, 'carried', null)
    setFigureLayer(hero, 'hands', null)
    held.thing.graphics.isVisible = held.wasVisible
    this.ways.set(held.thing, this.wayFrom(held.seen, PUT_DOWN_MS, HOP_PX))
    this.stood.set(held.thing, { x: held.thing.pos.x, y: held.thing.pos.y })
    const thrown = this.thrown.get(hero)
    this.thrown.delete(hero)
    if (thrown) this.throwFrom(hero, held.thing, thrown)
  }

  /** Turns the way down of `thing` into a flight. */
  private throwFrom(hero: Actor, thing: Actor, { steps, aim, into }: Thrown): void {
    const way = this.ways.get(thing)
    if (!way || way.flight) return
    const { current, localBounds } = thing.graphics
    const width = (current ? inkOf(current).width : 1) * localBounds.width
    const shadow = new GroundShadowGraphic(width * SHADOW_SHARE)
    const from = actorFoot(hero)
    const hop = this.reducedMotion() ? 0 : ARC_PX
    const water = this.scene && aim && into ? intoWaterAt(this.scene, this.mapResource, aim, into) : null
    const to = water ? standingOn(thing, water.line) : aim ? this.middleOver(thing, aim) : null
    const raised = water && this.raise(thing, from.y, water)
    this.ways.set(thing, { ...way, ms: flightMs(steps), hop, flight: { from, shadow, steps, to, water }, raised })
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

  /** `thing` was on its way to somewhere else and goes to its tile from there. */
  private fall(thing: Actor, from: FootPoint): void {
    this.endWay(thing)
    // It stays where it is seen till the next frame, and what breaks now does so there.
    this.ways.set(thing, this.wayFrom(from, PUT_DOWN_MS, HOP_PX))
  }

  private splash(thing: Actor, water: IntoWater): void {
    const { tileX, tileY } = thing.get(TileTransformComponent) ?? water.tile
    const placementId = thing.get(PlacementIdComponent)?.id
    this.stop(thing)
    this.splashes?.begin(thing, water, { tileX, tileY }, this.reducedMotion())
    if (placementId) this.events.emit(EngineEvent.THING_SPLASHED, { placementId, ...water.tile })
  }

  /** `thing` was in the water and is seen on its tile from now on. */
  private comeAshore(thing: Actor): void {
    const left = this.splashes?.leave(thing)
    if (!left) return
    this.stood.set(thing, { x: thing.pos.x, y: thing.pos.y })
    if (this.reducedMotion()) return
    const { tileY } = thing.get(TileTransformComponent) ?? left.water.tile
    const raised = this.raise(thing, tileY * this.mapResource.mapData.tileHeight, left.water)
    this.ways.set(thing, { ...this.wayFrom(standingOn(thing, left.at), PUT_DOWN_MS, HOP_PX), raised })
  }

  private showLying(thing: Actor, elapsedMs: number): void {
    if (this.splashes?.has(thing)) return
    const { x, y } = thing.pos
    const before = this.stood.get(thing)
    const hasMoved = before !== undefined && (before.x !== x || before.y !== y)
    if (!before || hasMoved) this.stood.set(thing, { x, y })
    if (!hasMoved && !this.ways.has(thing)) return
    const at = middleOf(thing)
    // One that flies at somebody goes there first, wherever it lands.
    if (hasMoved && !this.ways.get(thing)?.flight?.to) {
      const from = this.ways.get(thing)?.seen ?? { x: at.x + before.x - x, y: at.y + before.y - y }
      this.endWay(thing)
      this.ways.set(thing, this.wayFrom(from, SLIDE_MS, 0))
    }
    const way = this.ways.get(thing)
    if (!way) return
    way.ageMs += elapsedMs
    if (way.flight) {
      this.showFlying(thing, way, at)
      return
    }
    const { left, up } = leftOf(way)
    if (left === 0) this.stop(thing)
    else this.draw(thing, way, at, { x: (way.fromX - at.x) * left, y: (way.fromY - at.y) * left - up })
  }

  private draw(thing: Actor, way: Way, at: FootPoint, move: FootPoint): void {
    way.seen = { x: at.x + move.x, y: at.y + move.y }
    moveFigure(thing, { ...move, isThrown: way.flight !== null })
  }

  private showFlying(thing: Actor, way: Way, at: FootPoint): void {
    const { fromX, fromY, ms, hop, flight, ageMs } = way
    const done = ageMs / ms
    // Water is no ground to hop on. Somebody who builds may have painted it away meanwhile.
    if (flight?.water && done >= FLIES && this.scene && isOpenWater(this.scene, this.mapResource, flight.water.tile)) {
      this.splash(thing, flight.water)
      return
    }
    if (done >= 1 || !flight) {
      const to = flight?.to
      if (to && Math.hypot(to.x - at.x, to.y - at.y) > 1) this.fall(thing, to)
      else this.stop(thing)
      return
    }
    const flown = flownAfter(ageMs, flight.steps)
    const left = 1 - flown
    // From its own tile to the one it flies to.
    const [toX, toY] = flight.to ? [flight.to.x - at.x, flight.to.y - at.y] : [0, 0]
    const bounce = hop > 0 ? Math.sin((Math.PI * (done - FLIES)) / (1 - FLIES)) * BOUNCE_PX : 0
    const up = flown < 1 ? Math.sin(Math.PI * flown) * hop : bounce
    const move = { x: toX * flown + (fromX - at.x) * left, y: toY * flown + (fromY - at.y) * left - up }
    this.draw(thing, way, at, move)
    const { from, shadow } = flight
    const end = { x: at.x + toX, y: groundOf(thing) + toY }
    const ground = { x: end.x + (from.x - end.x) * left, y: end.y + (from.y - end.y) * left }
    if (Math.hypot(ground.x - from.x, ground.y - from.y) < SHADOW_FROM_PX) return
    setFigureLayer(thing, 'shadow', {
      picture: shadow,
      at: 'middle',
      // It stays on the ground, whatever the thing does.
      x: ground.x - thing.pos.x - move.x,
      y: ground.y - thing.pos.y - move.y,
      isBehind: true,
    })
  }

  private wayFrom({ x, y }: FootPoint, ms: number, hop: number): Way {
    return {
      fromX: x,
      fromY: y,
      ms,
      hop: this.reducedMotion() ? 0 : hop,
      flight: null,
      raised: null,
      ageMs: 0,
      seen: { x, y },
    }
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

  private clear(): void {
    for (const hero of [...this.held.keys()]) this.letGo(hero)
    for (const thing of [...this.ways.keys()]) this.stop(thing)
    this.splashes?.clear()
    this.stood = new WeakMap()
    this.thrown.clear()
  }
}

/** In the frame in which the hands take hold or let go, and not in the next one. */
function setArms(hero: Actor, areUp: boolean): void {
  const pc = hero.get(PlayerActorComponent)
  if (!pc || pc.hasArmsUp === areUp) return
  pc.hasArmsUp = areUp
  showHero(hero)
}

/** How much of the way is left, from 1 to 0, slower toward its end; and how high the hop is now. */
function leftOf({ ageMs, ms, hop }: Way): { left: number; up: number } {
  const done = Math.min(1, ageMs / ms)
  return { left: (1 - done) ** 2, up: Math.sin(Math.PI * done) * hop }
}

/** Where the middle of `thing` is when its lower edge is at a point. */
function standingOn(thing: Actor, { x, y }: FootPoint): FootPoint {
  return { x, y: y - (groundOf(thing) + 1 - middleOf(thing).y) }
}

/** How far down the picture of a thing that stands goes: there its shadow is. */
function groundOf({ pos, graphics }: Actor): number {
  const { current, localBounds } = graphics
  const ink = current ? inkOf(current) : { y: 0, height: 1 }
  return pos.y + localBounds.top + (ink.y + ink.height) * localBounds.height - 1
}
