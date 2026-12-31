import {
  type Actor,
  type Graphic,
  GraphicsGroup,
  type Query,
  type Scene,
  System,
  SystemType,
  type World,
} from 'excalibur'
import { CarriableComponent } from '../components/carriable.component.ts'
import { CarriesComponent } from '../components/carries.component.ts'
import { type FigureMove, FigureLayersComponent } from '../components/figure-layers.component.ts'
import { PlayerActorComponent, PlayerComponent } from '../components/player-actor.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import type { FootPoint } from '../services/actor-tile.ts'
import { hatOver, moveFigure, restsOnHead, setFigureLayer } from '../services/figure-layers.ts'
import { figurePoints } from '../services/figure-points.ts'
import { carriedStep, showHero } from '../services/hero-picture.ts'
import { raisedHands } from '../services/raised-hands.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import type { Facing } from '../types/data/index.ts'

const LIFT_MS = 260
const PUT_DOWN_MS = 180
/** For whom a thing gives way; a tile takes so long. */
const SLIDE_MS = 220
/** So high it goes on its way up and down, in px. */
const HOP_PX = 5

/** A thing on its way from where it was seen last. */
interface Way {
  readonly fromX: number
  readonly fromY: number
  readonly ms: number
  readonly hop: number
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
 * down. A thing that gives way slides there. All of it follows from where things are, so each device works it out for itself.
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

  private frame = 0

  constructor(private readonly reducedMotion: () => boolean = () => false) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.carriers = world.queryManager.createQuery([PlayerComponent, CarriesComponent])
    this.lying = world.queryManager.createQuery([CarriableComponent, TileTransformComponent])
  }

  public dispose(): void {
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
    const { left, up } = leftOf(way)
    if (left === 0) this.stop(thing)
    else moveFigure(thing, { x: (way.fromX - at.x) * left, y: (way.fromY - at.y) * left - up })
  }

  private wayFrom({ x, y }: FootPoint, ms: number, hop: number): Way {
    return { fromX: x, fromY: y, ms, hop: this.reducedMotion() ? 0 : hop, ageMs: 0 }
  }

  private stop(thing: Actor): void {
    if (this.ways.delete(thing)) moveFigure(thing, null)
  }

  private clear(): void {
    for (const hero of [...this.held.keys()]) this.letGo(hero)
    for (const thing of [...this.ways.keys()]) this.stop(thing)
    this.stood = new WeakMap()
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

/** The picture itself: a thing has it in a group, into which nobody can look for where something is drawn. */
function insideOf({ graphics: { current } }: Actor): Graphic | null {
  const members = current instanceof GraphicsGroup ? current.members : []
  if (members.length !== 1) return current ?? null
  return 'graphic' in members[0] ? members[0].graphic : members[0]
}

/** The middle of the picture of a thing that stands. */
function middleOf({ pos, graphics }: Actor): FootPoint {
  const { left, right, top, bottom } = graphics.localBounds
  return { x: pos.x + (left + right) / 2, y: pos.y + (top + bottom) / 2 }
}
