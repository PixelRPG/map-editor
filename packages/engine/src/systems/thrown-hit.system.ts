import { type EventEmitter, type Query, type Scene, System, SystemType, type World } from 'excalibur'
import { CompanionComponent } from '../components/companion.component.ts'
import { HostileComponent } from '../components/hostile.component.ts'
import { HurtboxComponent } from '../components/hurtbox.component.ts'
import { SeesStarsComponent } from '../components/sees-stars.component.ts'
import { bodyOf, sayHit } from '../services/body-name.ts'
import { heroOf } from '../services/heroes.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { combatSession, isInvulnerable } from '../utils/combat.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/** So long an enemy sees stars: time to walk past it, or to strike. */
export const STARS_MS = 2000
/** Whatever is thrown, and however strong the hero is. */
const HEARTS = 1

/**
 * What an enemy feels when a thrown thing hits it (`THING_HIT`): it sees stars, stands still and hurts
 * nobody for a moment, and it loses a heart if the thing is one that takes hearts.
 *
 * An enemy that cannot be hurt sees stars all the same. Whoever threw it has dealt the blow, so a
 * beaten enemy pays them.
 */
export class ThrownHitSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'decides'

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null
  private dazed: Query<typeof SeesStarsComponent> | null = null

  constructor(private readonly events: EventEmitter<EngineEventMap>) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.dazed = world.queryManager.createQuery([SeesStarsComponent])
    this.subscriptions.add(
      this.events.on(EngineEvent.THING_HIT, ({ playerId, target, hit }) => {
        const enemy = bodyOf(scene, target)
        if (!enemy?.isActive || !enemy.has(HostileComponent) || enemy.has(CompanionComponent)) return
        const { nowMs } = combatSession(scene)
        const untilMs = nowMs + STARS_MS
        const stars = enemy.get(SeesStarsComponent)
        // Before the blow, which else would throw it back (`KnockbackSystem`).
        if (stars) stars.untilMs = untilMs
        else enemy.addComponent(new SeesStarsComponent(untilMs))
        if (hit !== 'heart' || !enemy.has(HurtboxComponent) || isInvulnerable(enemy, nowMs)) return
        sayHit(this.events, { target: enemy, source: heroOf(scene, playerId), amount: HEARTS })
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    this.scene = null
    this.dazed = null
  }

  public onUpdate(): void {
    if (!this.scene || !this.dazed?.entities.length) return
    const { nowMs } = combatSession(this.scene)
    for (const enemy of this.dazed.entities.slice()) {
      if (nowMs >= enemy.get(SeesStarsComponent).untilMs) enemy.removeComponent(SeesStarsComponent, true)
    }
  }
}
