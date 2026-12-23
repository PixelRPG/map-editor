import { type Entity, type EventEmitter, type Query, type Scene, System, SystemType, type World } from 'excalibur'
import { GameSaveStateComponent, LOCAL_PLAYER_ID } from '../components/game-save-state.component.ts'
import { InventoryComponent } from '../components/inventory.component.ts'
import { PlayerComponent } from '../components/player-actor.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { StatsComponent } from '../components/stats.component.ts'
import { StatsRuntimeComponent } from '../components/stats-runtime.component.ts'
import { StatsSessionComponent } from '../components/stats-session.component.ts'
import { setHudSlot } from '../services/hud-slot.ts'
import { gearModifiers, type ItemDefinition } from '../types/data/items.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

type StatsQuery = Query<typeof StatsComponent>

/** The HUD slot this system writes the hero's hit points to. */
export const HEALTH_SLOT = 'health'
/** How much steeper each level's experience requirement gets. */
const EXP_CURVE = 1.5
/** Hit points a level-up adds to the live maximum. */
const MAX_HP_PER_LEVEL = 1
/** Damage a hit does at minimum, however much armour the target wears. */
const MIN_DAMAGE = 1

/**
 * Owns hit points, experience and levels — the whole of what `stats`
 * does at runtime.
 *
 * Three jobs, in the order they run:
 *
 * 1. **Seed.** Every entity with an authored {@link StatsComponent} gets
 *    a live {@link StatsRuntimeComponent}. Done per tick rather than at
 *    spawn so entities that appear later (a respawned hostile, a
 *    runtime-spawned actor) are covered by the same line of code.
 * 2. **Re-seed on Play.** Entering runtime mode restores every live block
 *    from its authored one, so a second Play starts a fresh playthrough
 *    instead of inheriting the last one's wounds. The scene is not
 *    rebuilt between Pause and Play, so without this the hero would keep
 *    the damage taken before the pause.
 * 3. **Fold events.** `DAMAGE_DEALT` reduces hp (after `defense`), and
 *    reaching zero emits `ENTITY_DEFEATED`. `EXPERIENCE_GAINED` raises
 *    `exp` and emits `LEVEL_UP` for each threshold crossed.
 *
 * 4. **Sum gear.** On `EQUIPMENT_CHANGED` (and when a live block is
 *    seeded) the modifiers of the EQUIPPED items — never the bag — are
 *    summed into {@link StatsComponent.gear}. A `maxHp` rise lifts the
 *    live maximum and never refills `hp`; a fall clamps `hp` into range.
 *
 * 5. **Show the hero's hit points.** Whatever moves `hp` or `maxHp` is followed
 *    by a write of the `health` HUD slot; a hero without stats has none.
 *
 * What it deliberately does NOT do is decide what a defeat *means* — no
 * drop, no respawn, no game over. Those are `combat-action`'s rules, and
 * they reach this system only as the event it emits. That is what lets a
 * project have hit points with a different combat system on top, and it
 * is why `stats` can be a base system while `combat-action` is a switch.
 *
 * Stateless: the cross-tick mode edge lives on
 * {@link StatsSessionComponent}, the per-entity numbers on the entities.
 */
export class StatsSystem extends System {
  public readonly systemType = SystemType.Update

  private readonly subscriptions = new SubscriptionScope()
  private statsQuery: StatsQuery | null = null
  private scene: Scene | null = null

  private readonly items = new Map<string, ItemDefinition>()

  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    items: readonly ItemDefinition[] = [],
    private readonly localPlayerId: string = LOCAL_PLAYER_ID,
  ) {
    super()
    for (const item of items) this.items.set(item.id, item)
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.statsQuery = world.queryManager.createQuery([StatsComponent])
    SessionState.set(scene, new StatsSessionComponent())

    // A swapped or removed hero takes their hit points off the screen.
    const heroLeft = (entity: Entity) => {
      if (entity.has(PlayerComponent)) this.showHealth()
    }
    const { entityRemoved$ } = this.statsQuery
    entityRemoved$.subscribe(heroLeft)

    this.subscriptions.add(
      () => entityRemoved$.unsubscribe(heroLeft),
      this.events.on(EngineEvent.DAMAGE_DEALT, ({ targetId, amount }) => {
        const entity = world.entityManager.getById(targetId)
        if (!entity) return
        const live = this.liveBlockOf(entity)
        if (!live || live.hp <= 0) return

        const defense = entity.get(StatsComponent)?.defense ?? 0
        const dealt = Math.max(MIN_DAMAGE, Math.floor(amount) - defense)
        live.hp = Math.max(0, live.hp - dealt)
        if (live.hp === 0) this.events.emit(EngineEvent.ENTITY_DEFEATED, { entityId: targetId })
        // After the event: whoever hears it may have put the hero back on their feet.
        this.showHealth()
      }),

      // A potion's heal: the hero gets hit points back, never past the maximum.
      this.events.on(EngineEvent.HEAL_REQUESTED, ({ amount }) => {
        for (const entity of this.statsQuery?.entities ?? []) {
          if (!entity.has(PlayerComponent)) continue
          const live = this.liveBlockOf(entity)
          if (!live || live.hp <= 0) continue
          live.hp = amount === 'full' ? live.maxHp : Math.min(live.maxHp, live.hp + Math.floor(amount))
        }
        this.showHealth()
      }),

      this.events.on(EngineEvent.EQUIPMENT_CHANGED, ({ playerId }) => {
        for (const entity of this.statsQuery?.entities ?? []) {
          if (entity.has(PlayerComponent) && this.playerIdOf(entity) === playerId) this.sumGear(entity)
        }
        this.showHealth()
      }),

      this.events.on(EngineEvent.EXPERIENCE_GAINED, ({ entityId, amount }) => {
        const entity = world.entityManager.getById(entityId)
        if (!entity) return
        const live = this.liveBlockOf(entity)
        if (!live || amount <= 0) return

        live.exp += Math.floor(amount)
        // `while`, not `if`: one fat reward may cross several thresholds,
        // and a level swallowed silently is worse than two toasts.
        while (live.exp >= live.expToNext) {
          live.exp -= live.expToNext
          live.level += 1
          live.expToNext = Math.max(1, Math.round(live.expToNext * EXP_CURVE))
          live.maxHp += MAX_HP_PER_LEVEL
          live.hp = live.maxHp
          this.events.emit(EngineEvent.LEVEL_UP, { entityId, level: live.level })
        }
        this.showHealth()
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    // Whoever comes after starts from an empty slot, or there is nobody to fill it.
    if (this.scene) setHudSlot(this.scene, HEALTH_SLOT, null)
    this.scene = null
    this.statsQuery = null
  }

  public onUpdate(_elapsedMs: number): void {
    const scene = this.scene
    if (!scene || !this.statsQuery) return

    const inRuntime = SessionState.get(scene, RuntimeModeComponent) !== null
    const session = SessionState.get(scene, StatsSessionComponent)
    const startingRun = inRuntime && session !== null && !session.wasInRuntime
    if (session) session.wasInRuntime = inRuntime

    let changed = false
    for (const entity of this.statsQuery.entities) {
      const authored = entity.get(StatsComponent)
      if (!authored) continue
      const live = entity.get(StatsRuntimeComponent)
      if (!live) {
        entity.addComponent(seededFrom(authored))
        this.sumGear(entity)
        changed = true
      } else if (startingRun) {
        const fresh = seededFrom(authored)
        live.hp = fresh.hp
        live.maxHp = fresh.maxHp
        live.level = fresh.level
        live.exp = fresh.exp
        live.expToNext = fresh.expToNext
        authored.gear.maxHp = 0
        this.sumGear(entity)
        changed = true
      }
    }
    if (changed) this.showHealth()
  }

  private showHealth(): void {
    if (!this.scene) return
    const hero = this.statsQuery?.entities.find((entity) => entity.has(PlayerComponent))
    const live = hero?.get(StatsRuntimeComponent)
    setHudSlot(this.scene, HEALTH_SLOT, live ? { filled: live.hp, total: live.maxHp } : null)
  }

  private playerIdOf(entity: Entity): string {
    return entity.get(InventoryComponent)?.playerId ?? this.localPlayerId
  }

  /**
   * Re-sum what the player's equipped gear adds. Only a slot whose item
   * fits it and is still in the bag counts, so a record that names
   * something it should not cannot raise a number. The live maximum moves
   * by the CHANGE in the `maxHp` bonus, so level-ups stay in it.
   */
  private sumGear(entity: Entity): void {
    const authored = entity.get(StatsComponent)
    const live = entity.get(StatsRuntimeComponent)
    if (!authored || !live) return
    const store = this.scene ? SessionState.get(this.scene, GameSaveStateComponent) : undefined
    const mine = store?.record.players[this.playerIdOf(entity)]
    const sum = { attack: 0, defense: 0, maxHp: 0 }
    for (const [slot, itemId] of Object.entries(mine?.equipped ?? {})) {
      const item = this.items.get(itemId)
      if (!item || item.slot !== slot || (mine?.bag[itemId] ?? 0) < 1) continue
      const mods = gearModifiers(item)
      sum.attack += mods.attack
      sum.defense += mods.defense
      sum.maxHp += mods.maxHp
    }
    authored.gear.attack = sum.attack
    authored.gear.defense = sum.defense
    live.maxHp = Math.max(1, live.maxHp + sum.maxHp - authored.gear.maxHp)
    authored.gear.maxHp = sum.maxHp
    live.hp = Math.min(live.hp, live.maxHp)
  }

  /**
   * The entity's live block, seeding it on the spot when the per-tick
   * pass has not reached it yet — an entity spawned and hit within the
   * same frame must still take the damage.
   */
  private liveBlockOf(entity: Entity): StatsRuntimeComponent | null {
    const live = entity.get(StatsRuntimeComponent)
    if (live) return live
    const authored = entity.get(StatsComponent)
    if (!authored) return null
    const seeded = seededFrom(authored)
    entity.addComponent(seeded)
    return seeded
  }
}

/** A fresh live block matching `authored`, hp clamped into range. */
function seededFrom(authored: StatsComponent): StatsRuntimeComponent {
  return new StatsRuntimeComponent(
    Math.min(authored.hp, authored.maxHp),
    authored.maxHp,
    authored.level,
    authored.exp,
    authored.expToNext,
  )
}
