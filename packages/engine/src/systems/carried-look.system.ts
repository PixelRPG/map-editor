import { type Actor, type EventEmitter, type Query, type Scene, System, SystemType, type World } from 'excalibur'
import { CarriableComponent } from '../components/carriable.component.ts'
import { CarriesComponent } from '../components/carries.component.ts'
import { type FigureMove, FigureLayersComponent } from '../components/figure-layers.component.ts'
import { PlayerActorComponent, PlayerComponent } from '../components/player-actor.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { bodyOf } from '../services/body-name.ts'
import { carriedBy } from '../services/carrying.ts'
import { hatOver, moveFigure, restsOnHead, setFigureLayer } from '../services/figure-layers.ts'
import { figurePoints } from '../services/figure-points.ts'
import { carriedStep, showHero } from '../services/hero-picture.ts'
import { heroOf } from '../services/heroes.ts'
import { insideOf } from '../services/placed-picture.ts'
import { raisedHands } from '../services/raised-hands.ts'
import { isWorldAlive } from '../services/runtime-mode.ts'
import { HOP_PX, type SeenWay, stepOf, wayFrom } from '../services/seen-way.ts'
import { ThingsOnTheWay } from '../services/things-on-the-way.ts'
import { type SeenThrow, throwIn } from '../services/throw-way.ts'
import type { Facing } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

const LIFT_MS = 260

interface Held {
  readonly thing: Actor
  readonly wasVisible: boolean
  readonly way: SeenWay
  /** How the hero is moved in this step, `null` where the steps are drawn. */
  step: FigureMove | null
  hands: { readonly facing: Facing; readonly hatPx: number; readonly picture: ReturnType<typeof raisedHands> } | null
}

/**
 * Shows what is carried: over the head, with two small hands, and on its way up. Where it goes from there, and
 * what gives way to somebody, {@link ThingsOnTheWay} shows. All of it follows from where things are
 * and what is said of a throw, so each device works it out for itself.
 */
export class CarriedLookSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'senses'

  private scene: Scene | null = null
  private carriers: Query<typeof PlayerComponent | typeof CarriesComponent> | null = null
  private lying: Query<typeof CarriableComponent | typeof TileTransformComponent> | null = null
  private readonly held = new Map<Actor, Held>()
  /** Thrown, and still seen over the head it was thrown from. */
  private readonly thrown = new Map<Actor, SeenThrow>()
  private onTheWay: ThingsOnTheWay | null = null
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
    const onTheWay = new ThingsOnTheWay(scene, this.mapResource, this.events, this.reducedMotion)
    this.onTheWay = onTheWay
    this.carriers = world.queryManager.createQuery([PlayerComponent, CarriesComponent])
    this.lying = world.queryManager.createQuery([CarriableComponent, TileTransformComponent])
    this.subscriptions.add(
      this.events.on(EngineEvent.THING_THROWN, ({ playerId, placementId, ...words }) => {
        const hero = heroOf(scene, playerId)
        const thing = bodyOf(scene, { placementId })
        if (!hero || !thing) return
        if (this.held.get(hero)?.thing === thing) this.thrown.set(hero, throwIn(words))
        // Another device may hear of the throw after it has seen the thing on its new tile.
        else onTheWay.throwFrom(hero, thing, throwIn(words))
      }),
      this.events.on(EngineEvent.THING_HIT, ({ playerId, placementId }) => {
        const thing = bodyOf(scene, { placementId })
        if (thing) onTheWay.hit(thing)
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
    this.onTheWay = null
    this.carriers = null
    this.lying = null
  }

  public onUpdate(elapsedMs: number): void {
    const { onTheWay } = this
    if (!this.scene || !onTheWay) return
    if (!isWorldAlive(this.scene)) {
      this.clear()
      return
    }
    for (const [hero, { thing }] of this.held) {
      if (carriedBy(hero) !== thing || !hero.isActive) this.letGo(onTheWay, hero)
    }
    onTheWay.update(elapsedMs)
    for (const hero of (this.carriers?.entities ?? []) as Actor[]) this.showOver(onTheWay, hero, elapsedMs)
    for (const thing of (this.lying?.entities ?? []) as Actor[]) onTheWay.show(thing, elapsedMs)
  }

  private showOver(onTheWay: ThingsOnTheWay, hero: Actor, elapsedMs: number): void {
    const thing = carriedBy(hero)
    const picture = thing && insideOf(thing)
    if (!thing || !picture) return
    const held = this.held.get(hero) ?? this.take(onTheWay, hero, thing)
    thing.graphics.isVisible = false
    // Excalibur forgets what is hidden, and a carried flame shall flicker.
    this.frame++
    thing.graphics.update(elapsedMs, this.frame)
    const { way } = held
    way.ageMs += elapsedMs
    const y = restsOnHead(hero, picture)
    const { head } = figurePoints(hero)
    const end = { x: hero.pos.x + head.x, y: hero.pos.y + head.y + y }
    const { left, move } = stepOf(way, end)
    way.seen = { x: end.x + move.x, y: end.y + move.y }
    setFigureLayer(hero, 'carried', { picture, at: 'head', x: move.x, y: y + move.y })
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

  private take(onTheWay: ThingsOnTheWay, hero: Actor, thing: Actor): Held {
    const from = onTheWay.take(thing)
    const held: Held = {
      thing,
      wasVisible: thing.graphics.isVisible,
      way: wayFrom(from, LIFT_MS, this.reducedMotion() ? 0 : HOP_PX),
      hands: null,
      step: null,
    }
    this.held.set(hero, held)
    return held
  }

  private letGo(onTheWay: ThingsOnTheWay, hero: Actor): void {
    const held = this.held.get(hero)
    if (!held) return
    this.held.delete(hero)
    setArms(hero, false)
    // Whoever has fallen by now lies as they lie.
    if (held.step && hero.get(FigureLayersComponent)?.move === held.step) moveFigure(hero, null)
    setFigureLayer(hero, 'carried', null)
    setFigureLayer(hero, 'hands', null)
    held.thing.graphics.isVisible = held.wasVisible
    onTheWay.letGo(held.thing, held.way.seen)
    const thrown = this.thrown.get(hero)
    this.thrown.delete(hero)
    if (thrown) onTheWay.throwFrom(hero, held.thing, thrown)
  }

  private clear(): void {
    if (!this.onTheWay) return
    for (const hero of [...this.held.keys()]) this.letGo(this.onTheWay, hero)
    this.onTheWay.clear()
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
