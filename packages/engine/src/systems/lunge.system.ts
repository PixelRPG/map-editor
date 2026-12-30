import { bodyOf } from '../services/body-name.ts'
import { type Actor, type EventEmitter, type Query, type Scene, System, SystemType, type World } from 'excalibur'
import { heroOf, standingHeroes } from '../services/heroes.ts'
import { whoseEyes } from '../services/whose-eyes.ts'
import { LOCAL_PLAYER_ID } from '../format/save-record.ts'
import { LungeComponent } from '../components/lunge.component.ts'
import { PlayerActorComponent } from '../components/player-actor.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { Facing } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { combatSession, facingToward, facingVector } from '../utils/combat.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/** How far a hit takes the picture, in tiles: seen at a glance, and nobody seems to change their place. */
const LUNGE_TILES = 0.3
/** So long it stays out there, and so long until it is back: quicker than the quickest swing. */
export const LUNGE_HOLD_MS = 60
export const LUNGE_MS = 200

/**
 * Whoever hits moves: a short step toward the one they hit, and back. The hero
 * with each swing, a friend and an enemy with each hit.
 *
 * Only the picture moves (`graphics.onPreDraw`). The feet stay where they are,
 * so no rule about tiles, touch or reach notices it.
 *
 * A hero whose hearts are gone lies down. The world stands still from then on,
 * so without it nothing on the map would say who lost.
 *
 * A step begins out there and goes back, because the last hit of a game stops the
 * world in that very frame: then this is the picture that stays.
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

  constructor(
    private readonly mapResource: MapResource,
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly reducedMotion: () => boolean = () => false,
    private readonly localPlayerId: string = LOCAL_PLAYER_ID,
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
          this.begin(scene, hero, hero.get(PlayerActorComponent)?.facing ?? 'down')
        }
      }),
      this.events.on(EngineEvent.DAMAGE_DEALT, ({ source: hitter, target: hit }) => {
        const source = hitter && bodyOf(scene, hitter)
        const target = bodyOf(scene, hit)
        // The hero has moved with the swing.
        if (!source || !target || source.has(PlayerActorComponent)) return
        this.begin(scene, source, facingToward(source, target))
      }),
      this.events.on(EngineEvent.GAME_OVER, () => {
        // Everybody else sits out by then: it ends with the last who stood.
        const [last, ...others] = standingHeroes(scene)
        const hero = others.length === 0 ? last : heroOf(scene, whoseEyes(scene, this.localPlayerId))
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
    if (!this.scene || !this.lunging?.entities.length) return
    const { nowMs } = combatSession(this.scene)
    for (const entity of this.lunging.entities.slice()) {
      const lunge = entity.get(LungeComponent)
      const age = nowMs - lunge.startedAtMs
      if (age >= LUNGE_MS) stop(entity as Actor)
      else lunge.left = Math.min(1, (LUNGE_MS - age) / (LUNGE_MS - LUNGE_HOLD_MS))
    }
  }

  private begin(scene: Scene, actor: Actor, facing: Facing): void {
    if (this.reducedMotion()) return
    const tile = this.mapResource.mapData?.tileWidth ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
    const { x, y } = facingVector(facing)
    const far = LUNGE_TILES * tile
    stop(actor)
    const lunge = new LungeComponent(combatSession(scene).nowMs, x * far, y * far)
    actor.addComponent(lunge)
    // Whole px: the picture is pixel art.
    actor.graphics.onPreDraw = (ctx) =>
      ctx.translate(Math.round(lunge.x * lunge.left), Math.round(lunge.y * lunge.left))
  }

  /** On its side, with the lower edge where the feet were. */
  private fall(hero: Actor): void {
    stop(hero)
    const { width, height } = hero.graphics.localBounds
    this.fallen = hero
    hero.graphics.onPreDraw = (ctx) => {
      ctx.translate(0, Math.round((height - width) / 2))
      ctx.rotate(Math.PI / 2)
    }
  }

  private clear(): void {
    if (this.fallen) this.fallen.graphics.onPreDraw = undefined
    this.fallen = null
    for (const entity of this.lunging?.entities.slice() ?? []) stop(entity as Actor)
  }
}

function stop(actor: Actor): void {
  if (!actor.has(LungeComponent)) return
  actor.removeComponent(LungeComponent, true)
  actor.graphics.onPreDraw = undefined
}
