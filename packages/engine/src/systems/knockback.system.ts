import { bodyOf } from '../services/body-name.ts'
import { type Actor, type EventEmitter, type Query, type Scene, System, SystemType, type World } from 'excalibur'
import { sitsOut, standingHeroes } from '../services/heroes.ts'
import { CompanionComponent } from '../components/companion.component.ts'
import { EquippedHandComponent } from '../components/equipped-hand.component.ts'
import { InvulnerableComponent } from '../components/invulnerable.component.ts'
import { InvulnerableUntilComponent } from '../components/invulnerable-until.component.ts'
import { KnockbackComponent } from '../components/knockback.component.ts'
import { HostileComponent } from '../components/hostile.component.ts'
import { SeesStarsComponent } from '../components/sees-stars.component.ts'
import { NpcWalkComponent } from '../components/npc-walk.component.ts'
import { PlayerActorComponent } from '../components/player-actor.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { actorFoot } from '../services/actor-tile.ts'
import { rememberHome } from '../services/home-tile.ts'
import { PlacedStepper } from '../services/placed-stepper.ts'
import { keepsAshore } from '../services/tile-entry.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { WeaponComponent } from '../components/weapon.component.ts'
import { combatSession, facingVector } from '../utils/combat.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

type KnockbackQuery = Query<typeof KnockbackComponent>
type InvulnerableQuery = Query<typeof InvulnerableUntilComponent>

/** Knockback for a hit whose source carries no weapon (a body slam), in tiles. */
const CONTACT_KNOCKBACK_TILES = 0.4
/** How long a pushback lasts. Short — this is a flinch, not a launch. */
const KNOCKBACK_MS = 140

/**
 * The hit reaction: what happens to a body the moment it takes damage.
 *
 * Two consequences, both physical and both belonging to the target rather
 * than to whoever swung — which is why they live in one system instead of
 * being duplicated into every damage source:
 *
 * 1. **Pushback.** The target is shoved for {@link KNOCKBACK_MS}: by the
 *    hero's swing straight the way they face, so it stays on the line they
 *    hit it on, by anything else along the source → target axis, feet to
 *    feet. It is re-asserted every tick from
 *    {@link KnockbackComponent} rather than applied as a single impulse,
 *    because `PlayerSystem` and `HostileAiSystem` both overwrite their
 *    actor's velocity each frame — a one-shot impulse would be gone
 *    before it moved anything.
 * 2. **Grace period.** A target carrying `invulnerable` becomes
 *    untouchable for its `afterHitMs`. Without it a hostile standing on
 *    the hero drains the whole heart row inside a second, and the player
 *    never sees what killed them.
 *
 * No push goes through a wall: the hero has a collider, `HostileAiSystem`
 * holds its enemies, and any other placed thing is held here. Somebody who
 * walks from tile to tile is not pushed at all, for off its line it would
 * never arrive at the tile it is on its way to.
 *
 * The magnitude comes from the *source's* weapon, so a heavy sword throws
 * a slime further than a light one without either component knowing about
 * the other.
 */
export class KnockbackSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'decides'

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null
  private knockbackQuery: KnockbackQuery | null = null
  private invulnerableQuery: InvulnerableQuery | null = null
  private readonly stepper: PlacedStepper

  constructor(
    private readonly mapResource: MapResource,
    private readonly events: EventEmitter<EngineEventMap>,
  ) {
    super()
    this.stepper = new PlacedStepper(mapResource, events)
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.knockbackQuery = world.queryManager.createQuery([KnockbackComponent])
    this.invulnerableQuery = world.queryManager.createQuery([InvulnerableUntilComponent])

    this.subscriptions.add(
      this.events.on(EngineEvent.DAMAGE_DEALT, ({ target: hit, source: hitter }) => {
        const target = bodyOf(scene, hit)
        // Whoever this blow has put out is not there to be pushed.
        if (!target?.pos || sitsOut(target)) return
        const source = hitter && bodyOf(scene, hitter)
        // A friend helps the hero: their hit must not push the enemy out of the way of the hero's, nor shield it.
        if (source?.has(CompanionComponent)) return
        const nowMs = combatSession(scene).nowMs

        const grace = target.get(InvulnerableComponent)
        if (grace) {
          const existing = target.get(InvulnerableUntilComponent)
          if (existing) {
            existing.untilMs = Math.max(existing.untilMs, nowMs + grace.afterHitMs)
            existing.isShown = true
          } else target.addComponent(new InvulnerableUntilComponent(nowMs + grace.afterHitMs))
        }

        // Whoever sees stars stays where they are.
        if (!source?.pos || target.has(SeesStarsComponent)) return
        const tileWidth = this.mapResource.mapData?.tileWidth ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
        const weapon = source.get(WeaponComponent)
        const tiles = weapon
          ? (source.get(EquippedHandComponent)?.knockbackTiles ?? weapon.knockbackTiles)
          : CONTACT_KNOCKBACK_TILES
        if (tiles <= 0) return

        if (target.has(NpcWalkComponent)) return
        const way = pushDirection(source, target, weapon !== undefined)
        if (!way) return

        const speed = (tiles * tileWidth) / (KNOCKBACK_MS / 1000)
        const push = new KnockbackComponent(way.x * speed, way.y * speed, nowMs + KNOCKBACK_MS, {
          x: target.pos.x,
          y: target.pos.y,
        })
        const existing = target.get(KnockbackComponent)
        if (existing) target.removeComponent(KnockbackComponent, true)
        target.addComponent(push)
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    this.scene = null
    this.knockbackQuery = null
    this.invulnerableQuery = null
  }

  public onUpdate(_elapsedMs: number): void {
    const scene = this.scene
    if (!scene) return
    const nowMs = combatSession(scene).nowMs

    for (const entity of this.knockbackQuery?.entities ?? []) {
      const push = entity.get(KnockbackComponent)
      const actor = entity as Actor
      if (!push || !actor.vel) continue
      if (entity.has(TileTransformComponent) && !entity.has(HostileComponent)) this.hold(scene, actor, push)
      if (nowMs >= push.untilMs) {
        actor.vel.x = 0
        actor.vel.y = 0
        entity.removeComponent(KnockbackComponent, true)
        continue
      }
      actor.vel.x = push.velX
      actor.vel.y = push.velY
    }

    for (const entity of this.invulnerableQuery?.entities ?? []) {
      const until = entity.get(InvulnerableUntilComponent)
      if (until && nowMs >= until.untilMs) entity.removeComponent(InvulnerableUntilComponent, true)
    }
  }

  /** Keep a pushed thing out of what is closed, and take the tile it blocks along. */
  private hold(scene: Scene, actor: Actor, push: KnockbackComponent): void {
    rememberHome(actor)
    this.stepper.measure()
    this.stepper.take(actor, keepsAshore(this.mapResource, actor))
    this.stepper.settle(actor, push.last)
    this.stepper.claim(actor, standingHeroes(scene))
  }
}

/** The unit vector `target` is thrown along, `null` when it stands exactly on `source`. */
function pushDirection(source: Actor, target: Actor, bySwing: boolean): { x: number; y: number } | null {
  const facing = bySwing ? source.get(PlayerActorComponent)?.facing : undefined
  if (facing) return facingVector(facing)
  const from = actorFoot(source)
  const to = actorFoot(target)
  const dx = to.x - from.x
  const dy = to.y - from.y
  const length = Math.hypot(dx, dy)
  return length < 0.001 ? null : { x: dx / length, y: dy / length }
}
