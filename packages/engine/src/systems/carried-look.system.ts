import { type Actor, type EventEmitter, type Query, type Scene, System, SystemType, type World } from 'excalibur'
import { CarriableComponent } from '../components/carriable.component.ts'
import { CarriesComponent } from '../components/carries.component.ts'
import { type FigureMove, FigureLayersComponent } from '../components/figure-layers.component.ts'
import { PlayerActorComponent, PlayerComponent } from '../components/player-actor.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import { actorFoot, type FootPoint } from '../services/actor-tile.ts'
import { bodyOf } from '../services/body-name.ts'
import { hatOver, moveFigure, restsOnHead, setFigureLayer } from '../services/figure-layers.ts'
import { figurePoints } from '../services/figure-points.ts'
import { carriedStep, showHero } from '../services/hero-picture.ts'
import { GroundShadowGraphic } from '../services/ground-shadow.ts'
import { heroOf } from '../services/heroes.ts'
import { inkOf } from '../services/picture-ink.ts'
import { insideOf, middleOf } from '../services/placed-picture.ts'
import { raisedHands } from '../services/raised-hands.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { flightMs } from '../services/throw-way.ts'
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
/** This much of its time a thrown thing flies, the rest it hops. */
const FLIES = 0.8

/** A thing on its way from where it was seen last. */
interface Way {
  readonly fromX: number
  readonly fromY: number
  readonly ms: number
  readonly hop: number
  /** Only of a thrown thing: from where its shadow goes, and the shadow. */
  readonly flight: { readonly from: FootPoint; readonly shadow: GroundShadowGraphic } | null
  ageMs: number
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
 * down. A thing that gives way slides there, and a thrown one flies, with its shadow below it. All of
 * it follows from where things are and that one was thrown, so each device works it out for itself.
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

  /** Thrown, and still seen over the head it was thrown from: which hero, and how far. */
  private readonly thrown = new Map<Actor, number>()
  private readonly subscriptions = new SubscriptionScope()
  private frame = 0

  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly reducedMotion: () => boolean = () => false,
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.carriers = world.queryManager.createQuery([PlayerComponent, CarriesComponent])
    this.lying = world.queryManager.createQuery([CarriableComponent, TileTransformComponent])
    this.subscriptions.add(
      this.events.on(EngineEvent.THING_THROWN, ({ playerId, placementId, steps }) => {
        const hero = heroOf(scene, playerId)
        const thing = bodyOf(scene, { placementId }) as Actor | null
        if (!hero || !thing) return
        if (this.held.get(hero)?.thing === thing) this.thrown.set(hero, steps)
        // Another device may hear of the throw after it has seen the thing on its new tile.
        else this.throwFrom(hero, thing, steps)
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    this.clear()
    this.scene = null
    this.carriers = null
    this.lying = null
  }

  public onUpdate(elapsedMs: number): void {
    const scene = this.scene
    if (!scene) return
    if (!isRuntimeModeActive(scene)) {
      this.clear()
      return
    }
    for (const [hero, { thing }] of this.held) {
      if (hero.get(CarriesComponent)?.thing !== thing || !hero.isActive) this.letGo(hero)
    }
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
    const from = middleOf(thing)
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
    const steps = this.thrown.get(hero)
    this.thrown.delete(hero)
    if (steps !== undefined) this.throwFrom(hero, held.thing, steps)
  }

  /** Turns the way down of `thing` into a flight over `steps` tiles. */
  private throwFrom(hero: Actor, thing: Actor, steps: number): void {
    const way = this.ways.get(thing)
    if (!way || way.flight) return
    const { current, localBounds } = thing.graphics
    const width = (current ? inkOf(current).width : 1) * localBounds.width
    const shadow = new GroundShadowGraphic(width * SHADOW_SHARE)
    const from = actorFoot(hero)
    const hop = this.reducedMotion() ? 0 : ARC_PX
    this.ways.set(thing, { ...way, ms: flightMs(steps), hop, flight: { from, shadow }, ageMs: way.ageMs })
  }

  private showLying(thing: Actor, elapsedMs: number): void {
    const { x, y } = thing.pos
    const before = this.stood.get(thing)
    const hasMoved = before !== undefined && (before.x !== x || before.y !== y)
    if (!before || hasMoved) this.stood.set(thing, { x, y })
    if (!hasMoved && !this.ways.has(thing)) return
    const at = middleOf(thing)
    if (hasMoved) {
      const from = { x: at.x + before.x - x, y: at.y + before.y - y }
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
    else moveFigure(thing, { x: (way.fromX - at.x) * left, y: (way.fromY - at.y) * left - up })
  }

  private showFlying(thing: Actor, { fromX, fromY, ms, hop, flight, ageMs }: Way, at: FootPoint): void {
    const done = ageMs / ms
    if (done >= 1 || !flight) {
      this.stop(thing)
      return
    }
    const flown = Math.min(1, done / FLIES)
    const left = 1 - flown
    const bounce = hop > 0 ? Math.sin((Math.PI * (done - FLIES)) / (1 - FLIES)) * BOUNCE_PX : 0
    const up = flown < 1 ? Math.sin(Math.PI * flown) * hop : bounce
    const move = { x: (fromX - at.x) * left, y: (fromY - at.y) * left - up }
    moveFigure(thing, move)
    const { from, shadow } = flight
    const ground = { x: at.x + (from.x - at.x) * left, y: groundOf(thing) + (from.y - groundOf(thing)) * left }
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
    return { fromX: x, fromY: y, ms, hop: this.reducedMotion() ? 0 : hop, flight: null, ageMs: 0 }
  }

  private stop(thing: Actor): void {
    if (!this.ways.delete(thing)) return
    moveFigure(thing, null)
    setFigureLayer(thing, 'shadow', null)
  }

  private clear(): void {
    for (const hero of [...this.held.keys()]) this.letGo(hero)
    for (const thing of [...this.ways.keys()]) this.stop(thing)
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

/** How far down the picture of a thing that stands goes: there its shadow is. */
function groundOf({ pos, graphics }: Actor): number {
  const { current, localBounds } = graphics
  const ink = current ? inkOf(current) : { y: 0, height: 1 }
  return pos.y + localBounds.top + (ink.y + ink.height) * localBounds.height - 1
}
