import type { BodyName } from '../types/body-name.ts'
import { bodyOf } from '../services/body-name.ts'
import {
  type Entity,
  type EventEmitter,
  GraphicsComponent,
  type Query,
  type Scene,
  System,
  SystemType,
  type World,
} from 'excalibur'
import { heroOf, isHeroOf, sitsOut } from '../services/heroes.ts'
import { CompanionComponent } from '../components/companion.component.ts'
import { GameSaveStateComponent, LOCAL_PLAYER_ID } from '../components/game-save-state.component.ts'
import type { HudPipRow } from '../components/hud-state.component.ts'
import { PlayerComponent } from '../components/player-actor.component.ts'
import { PlaysElsewhereComponent } from '../components/plays-elsewhere.component.ts'
import { StatsComponent } from '../components/stats.component.ts'
import { StatsRuntimeComponent } from '../components/stats-runtime.component.ts'
import { StatsSessionComponent } from '../components/stats-session.component.ts'
import { SitsOutComponent } from '../components/sits-out.component.ts'
import { setHudSlot } from '../services/hud-slot.ts'
import { looksOn } from '../services/looks-on.ts'
import { isMenuOverRun } from '../services/menu-state.ts'
import { isWorldAlive } from '../services/runtime-mode.ts'
import { raiseLevel, seededStats } from '../services/stats-block.ts'
import { restingRow, somebodySitsOut } from '../services/sitting-out.ts'
import { whoseEyes } from '../services/whose-eyes.ts'
import { playsElsewhere } from '../services/who-is-elsewhere.ts'
import { heroesByNumber } from '../services/whose-turn.ts'
import { gearModifiers, type ItemDefinition, itemIn } from '../types/data/items.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

type StatsQuery = Query<typeof StatsComponent>

/** The HUD slot this system writes the hero's hit points to. */
export const HEALTH_SLOT = 'health'
/** Damage a hit does at minimum, however much armour the target wears. */
const MIN_DAMAGE = 1

/**
 * Owns hit points, experience and levels — the whole of what `stats`
 * does at runtime.
 *
 * Three jobs, in the order they run:
 *
 * 1. **Seed.** Every entity with an authored {@link StatsComponent} gets
 *    a live {@link StatsRuntimeComponent}: what is there already when the
 *    system starts, so remembered hit points have a block with its gear to
 *    be checked against, and per tick whatever appears later (a respawned
 *    hostile, a runtime-spawned actor).
 * 2. **Re-seed on Play.** Entering runtime mode restores every live block
 *    from its authored one, so a second Play starts a fresh playthrough
 *    instead of inheriting the last one's wounds. The scene is not
 *    rebuilt between Pause and Play, so without this the hero would keep
 *    the damage taken before the pause. A scene that is built in the
 *    middle of a run (the far side of a door) is not a start.
 * 3. **Fold events.** `DAMAGE_DEALT` reduces hp (after `defense`), and
 *    reaching zero emits `ENTITY_DEFEATED`. `EXPERIENCE_GAINED` raises
 *    `exp` and emits `LEVEL_UP` for each threshold crossed.
 *
 * 4. **Sum gear.** On `EQUIPMENT_CHANGED` (and when a live block is
 *    seeded) the modifiers of the EQUIPPED items — never the bag — are
 *    summed into {@link StatsComponent.gear}. A `maxHp` rise lifts the
 *    live maximum and never refills `hp`; a fall clamps `hp` into range.
 *    The same when whoever builds changes an item while somebody plays.
 *
 * 5. **Show the hit points.** Whatever moves `hp` or `maxHp` is followed
 *    by a write of the `health` HUD slot: those of the hero, or of each one
 *    while several play. A hero without stats has none.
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
  /** Shows the hearts and adds up the gear; a hit, a potion and experience count only where the run is led. */
  public readonly kind = 'shows'

  private readonly subscriptions = new SubscriptionScope()
  private hadResting = false
  /** Somebody came whose hearts are not on the screen yet: just then not everybody knows of them. */
  private hasNewHero = false
  private statsQuery: StatsQuery | null = null
  private scene: Scene | null = null

  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    /** The list of the run, in which an item may be another one tomorrow. */
    private readonly items: readonly ItemDefinition[] = [],
    private readonly localPlayerId: string = LOCAL_PLAYER_ID,
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.statsQuery = world.queryManager.createQuery([StatsComponent])
    const session = new StatsSessionComponent()
    session.wasInRuntime = isWorldAlive(scene)
    SessionState.set(scene, session)

    // The hero's hit points on the screen follow a hero who is swapped or removed.
    const heroChanged = (entity: Entity) => {
      if (entity.has(PlayerComponent)) this.showHealth()
    }
    const { entityRemoved$ } = this.statsQuery
    entityRemoved$.subscribe(heroChanged)
    // And a live block that somebody else puts on the hero: that is a restored one.
    const { entityAdded$ } = world.queryManager.createQuery([PlayerComponent, StatsRuntimeComponent])
    entityAdded$.subscribe(heroChanged)
    // Whoever comes in the middle of a run wears their gear before their remembered hearts are checked against it.
    const { entityAdded$: heroCame$ } = world.queryManager.createQuery([PlayerComponent, StatsComponent])
    const seed = (hero: Entity) => {
      if (!this.liveBlockOf(hero)) return
      this.sumGear(hero)
      this.hasNewHero = true
    }
    heroCame$.subscribe(seed)

    this.subscriptions.add(
      () => entityRemoved$.unsubscribe(heroChanged),
      () => entityAdded$.unsubscribe(heroChanged),
      () => heroCame$.unsubscribe(seed),
      SessionState.subscribe(scene, PlaysElsewhereComponent, () => this.showHealth()),
      this.events.on(EngineEvent.DAMAGE_DEALT, ({ target, amount, source }) => {
        if (looksOn(scene)) return
        const entity = bodyOf(scene, target)
        if (!entity) return
        const live = this.liveBlockOf(entity)
        if (!live || live.hp <= 0) return

        const defense = entity.get(StatsComponent)?.defense ?? 0
        const dealt = Math.max(MIN_DAMAGE, Math.floor(amount) - defense)
        live.hp = Math.max(0, live.hp - dealt)
        if (live.hp === 0) {
          const playerId = this.whoseBlow(scene, source)
          this.events.emit(EngineEvent.ENTITY_DEFEATED, { who: target, playerId })
        }
        // After the event: whoever hears it may have put the hero back on their feet.
        this.showHealth()
      }),

      // A potion's heal: the hero of who took it gets hit points back, never past the maximum.
      this.events.on(EngineEvent.HEAL_REQUESTED, ({ amount, playerId }) => {
        if (looksOn(scene)) return
        for (const entity of this.statsQuery?.entities ?? []) {
          if (!isHeroOf(entity, playerId ?? this.localPlayerId)) continue
          const live = this.liveBlockOf(entity)
          if (!live || live.hp <= 0) continue
          live.hp = amount === 'full' ? live.maxHp : Math.min(live.maxHp, live.hp + Math.floor(amount))
        }
        this.showHealth()
      }),

      this.events.on(EngineEvent.EQUIPMENT_CHANGED, ({ playerId }) => {
        for (const entity of this.statsQuery?.entities ?? []) {
          if (isHeroOf(entity, playerId)) this.sumGear(entity)
        }
        this.showHealth()
      }),

      this.events.on(EngineEvent.ITEMS_RENEWED, () => {
        for (const entity of this.statsQuery?.entities ?? []) this.sumGear(entity)
        this.showHealth()
      }),

      this.events.on(EngineEvent.EXPERIENCE_GAINED, ({ playerId, amount }) => {
        if (looksOn(scene)) return
        const entity = heroOf(scene, playerId)
        if (!entity) return
        const live = this.liveBlockOf(entity)
        if (!live || amount <= 0) return

        live.exp += Math.floor(amount)
        // `while`, not `if`: one fat reward may cross several thresholds,
        // and a level swallowed silently is worse than two toasts.
        while (live.exp >= live.expToNext) {
          live.exp -= live.expToNext
          raiseLevel(live)
          // Whoever sits out comes back when it is time, and not by a friend's blow.
          if (!sitsOut(entity)) live.hp = live.maxHp
          this.events.emit(EngineEvent.LEVEL_UP, { playerId, level: live.level })
        }
        this.showHealth()
      }),
    )
    this.seedMissing()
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

    const inRuntime = isWorldAlive(scene)
    const session = SessionState.get(scene, StatsSessionComponent)
    const startingRun = inRuntime && session !== null && !session.wasInRuntime
    if (session) session.wasInRuntime = inRuntime

    this.seedMissing(startingRun)
    // Where somebody else leads, the hearts come with the places and nobody here says when;
    // those of somebody who sits out fill with the time, and are plain hearts again once they are back.
    const hasResting = somebodySitsOut(scene)
    if (inRuntime && (looksOn(scene) || hasResting || this.hadResting)) this.showHealth()
    this.hadResting = hasResting
  }

  /** Give every stat block without a live one its own; `anew` also starts the live ones over. */
  private seedMissing(anew = false): void {
    let changed = this.hasNewHero
    this.hasNewHero = false
    for (const entity of this.statsQuery?.entities ?? []) {
      const authored = entity.get(StatsComponent)
      if (!authored) continue
      const live = entity.get(StatsRuntimeComponent)
      if (!live) {
        entity.addComponent(seededStats(authored))
        this.sumGear(entity)
        changed = true
      } else if (anew) {
        const fresh = seededStats(authored)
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

  /** The hearts on the screen: everybody's while several play, on each device the same, else those of the hero one sees with. */
  private showHealth(): void {
    if (!this.scene) return
    const everybody = this.healthOfAll(this.scene)
    if (everybody) {
      setHudSlot(this.scene, HEALTH_SLOT, everybody.length > 0 ? { rows: everybody } : null)
      return
    }
    const eyes = whoseEyes(this.scene, this.localPlayerId)
    // Of the query: one who is just leaving is still in the scene.
    const hero = this.statsQuery?.entities.find((entity) => eyes !== null && isHeroOf(entity, eyes))
    const live = hero?.get(StatsRuntimeComponent)
    const value = hero && live && { filled: live.hp, total: live.maxHp, ...blinkOf(this.scene, hero, eyes) }
    setHudSlot(this.scene, HEALTH_SLOT, value ?? null)
  }

  /** By the numbers of the players, on whatever map they are; `null` while fewer than two play. */
  private healthOfAll(scene: Scene): HudPipRow[] | null {
    const heroes = heroesByNumber(scene)
    const elsewhere = playsElsewhere(scene)
    if (heroes.length + elsewhere.length < 2) return null
    const others = elsewhere.flatMap(({ number, hearts }) =>
      hearts ? [{ number, filled: hearts.hp, total: hearts.maxHp }] : [],
    )
    const here = heroes.flatMap(({ hero, number }) => {
      const live = hero.get(StatsRuntimeComponent)
      if (!live) return []
      const rest = hero.get(SitsOutComponent)
      if (rest) return [restingRow(number, live.maxHp, rest)]
      return [
        { number, filled: live.hp, total: live.maxHp, ...blinkOf(scene, hero, whoseEyes(scene, this.localPlayerId)) },
      ]
    })
    return elsewhere.length > 0 ? [...here, ...others].sort((a, b) => a.number - b.number) : here
  }

  /** Whose blow it was: a hero's own, or that of the player a friend goes with. */
  private whoseBlow(scene: Scene, hitter: BodyName | undefined): string | undefined {
    const source = hitter && bodyOf(scene, hitter)
    return source?.get(PlayerComponent)?.playerId ?? source?.get(CompanionComponent)?.playerId ?? undefined
  }

  /**
   * Re-sum what the player's equipped gear adds. Only a slot whose item
   * fits it and is still in the bag counts, so a record that names
   * something it should not cannot raise a number. The live maximum moves
   * by the CHANGE in the `maxHp` bonus, so level-ups stay in it.
   *
   * A player's only: an enemy has no bag, and would else be made as strong as
   * the sword of the hero who walks in.
   */
  private sumGear(entity: Entity): void {
    const playerId = entity.get(PlayerComponent)?.playerId
    if (playerId === undefined) return
    const authored = entity.get(StatsComponent)
    const live = entity.get(StatsRuntimeComponent)
    if (!authored || !live) return
    const store = this.scene ? SessionState.get(this.scene, GameSaveStateComponent) : undefined
    const mine = store?.record.players[playerId]
    const sum = { attack: 0, defense: 0, maxHp: 0 }
    for (const [slot, itemId] of Object.entries(mine?.equipped ?? {})) {
      const item = itemIn(this.items, itemId)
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
    const seeded = seededStats(authored)
    entity.addComponent(seeded)
    return seeded
  }
}

/**
 * The hearts of somebody who is hit while their menu lies over the run are as faint as their
 * hero, whom they cannot see blink under it.
 */
function blinkOf(scene: Scene, hero: Entity, eyes: string | null): { isFaint?: true } {
  if (eyes === null || !isMenuOverRun(scene) || !isHeroOf(hero, eyes)) return {}
  return (hero.get(GraphicsComponent)?.opacity ?? 1) < 1 ? { isFaint: true } : {}
}
