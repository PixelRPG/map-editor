import { bodyOf } from '../services/body-name.ts'
import {
  type Actor,
  type EventEmitter,
  type Graphic,
  type Query,
  type Scene,
  Sprite,
  System,
  SystemType,
  type World,
} from 'excalibur'
import { heroOf, standingHeroes } from '../services/heroes.ts'
import { whoseEyes } from '../services/whose-eyes.ts'
import { LOCAL_PLAYER_ID } from '../format/save-record.ts'
import { EquippedHandComponent } from '../components/equipped-hand.component.ts'
import { type HeldThing, LungeComponent } from '../components/lunge.component.ts'
import { OutfitComponent } from '../components/outfit.component.ts'
import { PlayerActorComponent } from '../components/player-actor.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { WeaponComponent } from '../components/weapon.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { Facing } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { moveFigure, setFigureLayer } from '../services/figure-layers.ts'
import { handAt, hitStep } from '../services/hit-step.ts'
import { farEndOf } from '../services/picture-axis.ts'
import { combatSession, facingToward, facingVector, swingMs } from '../utils/combat.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/** How far a hit takes the picture, in tiles: seen at a glance, and nobody seems to change their place. */
const LUNGE_TILES = 0.3
/** How long that takes a friend and an enemy; a hero as long as their swing. */
export const LUNGE_MS = 200
/** The hand is that far below the middle of the picture, in shares of its height. */
const HAND_LOW = 0.1

/**
 * Whoever hits moves: they draw back a little, push ahead toward the one they
 * hit, and come back. The hero with each swing, a friend and an enemy with each
 * hit. What somebody holds is seen in their hand meanwhile, and swings with it.
 *
 * Only the picture moves (`moveFigure`). The feet stay where they are,
 * so no rule about tiles, touch or reach notices it.
 *
 * A hero whose hearts are gone lies down. The world stands still from then on,
 * so without it nothing on the map would say who lost.
 *
 * The last hit of a game stops the world in that very frame. Then whoever hit is
 * out there at once, because that is the picture that stays.
 *
 * With reduced motion nobody steps; `HitEffectSystem` draws a still streak.
 */
export class LungeSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'senses'

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null
  private lunging: Query<typeof LungeComponent> | null = null
  private fallen: Actor | null = null
  /** What was held so far, by the id of the item. */
  private readonly things = new Map<string, HeldThing>()

  constructor(
    private readonly mapResource: MapResource,
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly reducedMotion: () => boolean = () => false,
    private readonly localPlayerId: string = LOCAL_PLAYER_ID,
    private readonly pictureOf: (itemId: string) => Graphic | undefined = () => undefined,
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.lunging = world.queryManager.createQuery([LungeComponent])
    this.subscriptions.add(
      this.events.on(EngineEvent.ATTACK_SWUNG, ({ playerId }) => {
        const hero = heroOf(scene, playerId)
        if (hero) {
          const weapon = hero.get(WeaponComponent)
          const held = hero.get(EquippedHandComponent)
          const lastsMs = weapon ? swingMs(hero, weapon) : LUNGE_MS
          this.begin(scene, hero, hero.get(PlayerActorComponent)?.facing ?? 'down', lastsMs, this.thing(held?.itemId))
        }
      }),
      this.events.on(EngineEvent.DAMAGE_DEALT, ({ source: hitter, target: hit }) => {
        const source = hitter && bodyOf(scene, hitter)
        const target = bodyOf(scene, hit)
        // The hero has moved with the swing.
        if (!source || !target || source.has(PlayerActorComponent)) return
        const held = this.thing(source.get(OutfitComponent)?.itemIds.hand)
        this.begin(scene, source, facingToward(source, target), LUNGE_MS, held)
      }),
      this.events.on(EngineEvent.GAME_OVER, () => {
        // Everybody else sits out by then: it ends with the last who stood.
        const [last, ...others] = standingHeroes(scene)
        const hero = others.length === 0 ? last : heroOf(scene, whoseEyes(scene, this.localPlayerId))
        this.freeze()
        if (hero) this.fall(hero)
      }),
      SessionState.subscribe(scene, RuntimeModeComponent, (running) => {
        if (!running) this.clear()
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    this.clear()
    this.scene = null
    this.lunging = null
  }

  public onUpdate(_elapsedMs: number): void {
    if (!this.scene || !this.lunging?.entities.length || this.fallen) return
    const { nowMs } = combatSession(this.scene)
    for (const entity of this.lunging.entities.slice()) {
      const lunge = entity.get(LungeComponent)
      const age = nowMs - lunge.startedAtMs
      if (age >= lunge.lastsMs) stop(entity as Actor)
      else {
        lunge.step = hitStep(age, lunge.lastsMs)
        lunge.isOver ||= lunge.step === 1
        this.pose(entity as Actor, lunge)
      }
    }
  }

  private begin(scene: Scene, actor: Actor, facing: Facing, lastsMs = LUNGE_MS, held: HeldThing | null = null): void {
    if (this.reducedMotion()) return
    stop(actor)
    const lunge = new LungeComponent(combatSession(scene).nowMs, lastsMs, facing, held)
    actor.addComponent(lunge)
    this.pose(actor, lunge)
  }

  /** The body as far ahead as `lunge` says, and what is in the hand where the swing has it by then. */
  private pose(actor: Actor, { step, isOver, facing, held }: LungeComponent): void {
    const tile = this.mapResource.mapData?.tileWidth ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
    const { x, y } = facingVector(facing)
    const far = LUNGE_TILES * tile * step
    moveFigure(actor, { x: x * far, y: y * far })
    if (!held) return
    const hand = handAt(facing, { step, isOver }, tile, held.farEnd)
    setFigureLayer(actor, 'held', {
      ...hand,
      picture: held.picture,
      at: 'middle',
      y: hand.y + actor.graphics.localBounds.height * HAND_LOW,
      // Whoever looks away from the viewer has it before them, so it is behind them on the picture.
      isBehind: facing === 'up',
    })
  }

  private thing(itemId: string | undefined): HeldThing | null {
    if (itemId === undefined) return null
    let thing = this.things.get(itemId)
    if (thing === undefined) {
      const picture = this.pictureOf(itemId)
      if (!picture) return null
      thing = { picture, farEnd: farEndOf(picture) }
      // Its sheet may come later, and only then one sees which end is the far one.
      if (!(picture instanceof Sprite) || picture.image.isLoaded) this.things.set(itemId, thing)
    }
    return thing
  }

  /** The world stands still from now on: whoever hits is seen doing it. */
  private freeze(): void {
    for (const entity of this.lunging?.entities ?? []) {
      const lunge = entity.get(LungeComponent)
      lunge.step = 1
      this.pose(entity as Actor, lunge)
    }
  }

  /** On its side, with the lower edge where the feet were. */
  private fall(hero: Actor): void {
    stop(hero)
    const { width, height } = hero.graphics.localBounds
    this.fallen = hero
    moveFigure(hero, { x: 0, y: (height - width) / 2, turn: Math.PI / 2 })
  }

  private clear(): void {
    if (this.fallen) moveFigure(this.fallen, null)
    this.fallen = null
    for (const entity of this.lunging?.entities.slice() ?? []) stop(entity as Actor)
  }
}

function stop(actor: Actor): void {
  if (!actor.has(LungeComponent)) return
  actor.removeComponent(LungeComponent, true)
  moveFigure(actor, null)
  setFigureLayer(actor, 'held', null)
}
