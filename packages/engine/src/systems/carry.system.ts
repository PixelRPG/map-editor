import {
  type Actor,
  type Entity,
  type EventEmitter,
  type Query,
  type Scene,
  System,
  SystemType,
  type World,
} from 'excalibur'
import { AwayThingsComponent } from '../components/away-things.component.ts'
import { CarriableComponent } from '../components/carriable.component.ts'
import { CarriesComponent } from '../components/carries.component.ts'
import { FliesComponent } from '../components/flies.component.ts'
import { GameSaveStateComponent } from '../components/game-save-state.component.ts'
import { InputSourceComponent } from '../components/input-source.component.ts'
import { PlacementIdComponent } from '../components/placement-id.component.ts'
import { PlayerActorComponent, PlayerComponent } from '../components/player-actor.component.ts'
import { SitsOutComponent } from '../components/sits-out.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import { TriggerComponent } from '../components/trigger.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { Stance } from '../services/action-target.ts'
import { actionWord, isLiftable } from '../services/action-word.ts'
import { breakApart, type BreakingWorld } from '../services/breaking.ts'
import { bodyName } from '../services/body-name.ts'
import { carriedBy, comeDown, lift, moveAside, notePlace, putDown, throwAhead } from '../services/carrying.ts'
import { whoGoes } from '../services/door-taken.ts'
import { driftMs, sink, type WaterEnd } from '../services/into-water.ts'
import { heroesIn, heroOf, standingHeroes, tileStoodOn } from '../services/heroes.ts'
import { liftedByOther } from '../services/other-button.ts'
import { isOpenWater } from '../services/open-water.ts'
import { pressTargets } from '../services/press-targets.ts'
import { isWorldAlive, whenWorldTurns } from '../services/runtime-mode.ts'
import { type Flight, flownAfter, landsAfterMs, whoIsHit, wordsOf } from '../services/throw-way.ts'
import { isWaterToSwim } from '../services/tile-entry.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/**
 * Lifts a thing, throws it, and puts it down again.
 *
 * A press of the action button at a {@link CarriableComponent} lifts it, if nothing on that tile has
 * another word for the button. The next press throws it, unless somebody or something in
 * front has a word (not before a well, `pressTargets`), and puts it down where there is no room for that. The attack button always
 * puts it down gently, for there is no swing meanwhile. With empty hands it lifts what the action
 * button only reads out, like a sign (`liftedByOther`).
 *
 * **A thrown thing is where it lands at once** (`throwGoal`); that it flies is only seen, and that
 * nobody can lift it meanwhile (`FliesComponent`). One that breaks does so when it is down (`breakApart`).
 * An enemy it meets on the way ends the flight (`THING_HIT`); what they feel is not for this system to say.
 * In water it goes under till the next visit (`sink`), or swims ashore when somebody may still need it.
 *
 * **It is put down by itself** before a door, on the shore before the first stroke, after a hit, when its hero
 * sits out, stops playing or is taken off the map. It stays over the head in a talk, a menu and a
 * scene. Where it goes is one answer for all of them (`placeFor`), worked out
 * whenever something it depends on has changed, and the save record always has it.
 *
 * **It gives way** to a hero who arrives where it stands. For whoever a scene leads `MoveRouteSystem` sees to that.
 */
export class CarrySystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'decides'

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null
  private carriers: Query<typeof PlayerComponent | typeof CarriesComponent> | null = null
  private triggers: Query<typeof TriggerComponent | typeof TileTransformComponent> | null = null
  private flying: Query<typeof FliesComponent> | null = null
  /** Whose press the thing in front of them has answered already. */
  private answered: string | null = null
  private isStale = false
  private hasArrived = true
  private seenRevision = -1

  private readonly mapResource: MapResource
  private readonly events: EventEmitter<EngineEventMap>

  constructor(private readonly game: BreakingWorld) {
    super()
    this.mapResource = game.mapResource
    this.events = game.events
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    const { queryManager } = world
    this.carriers = queryManager.createQuery([PlayerComponent, CarriesComponent])
    this.triggers = queryManager.createQuery([TriggerComponent, TileTransformComponent])
    this.flying = queryManager.createQuery([FliesComponent])
    const resting = queryManager.createQuery([CarriesComponent, SitsOutComponent])
    const drop = (hero: Entity) => putDown(this.mapResource, hero as Actor)
    // Their hero goes off the map, and the thing stays.
    const leave = (hero: Entity) => {
      if (!hero.isActive || !hero.scene) drop(hero)
    }
    this.carriers.entityRemoved$.subscribe(leave)
    resting.entityAdded$.subscribe(drop)
    this.subscriptions.add(
      () => this.carriers?.entityRemoved$.unsubscribe(leave),
      () => resting.entityAdded$.unsubscribe(drop),
      this.events.on(EngineEvent.TRIGGER_FIRED, ({ entityId, by, playerId }) => {
        if (by !== 'action-button' || playerId === undefined) return
        this.answered = playerId
        const thing = world.entityManager.getById(entityId)
        if (thing?.has(CarriableComponent) && isLiftable(thing)) this.lift(scene, playerId, thing as Actor)
      }),
      this.events.on(EngineEvent.PLAYER_ACTION_PRESSED, (press) => {
        const isAnswered = this.answered === press.playerId
        this.answered = null
        if (!isAnswered) this.useCarried(scene, press)
      }),
      this.events.on(EngineEvent.DAMAGE_DEALT, ({ target, amount }) => {
        const hero = 'playerId' in target && amount > 0 ? heroOf(scene, target.playerId) : null
        if (hero) drop(hero)
      }),
      this.events.on(EngineEvent.TELEPORT_REQUESTED, (door) => {
        const goes = whoGoes(scene, door)
        for (const hero of goes?.map((playerId) => heroOf(scene, playerId)) ?? heroesIn(scene)) if (hero) drop(hero)
      }),
      this.events.on(EngineEvent.PLAYER_TILE_CHANGED, ({ playerId, tileX, tileY }) => {
        this.isStale = true
        const hero = heroOf(scene, playerId)
        // The place of the step before, which was on land.
        if (hero?.has(CarriesComponent) && isWaterToSwim(this.mapResource, tileX, tileY)) drop(hero)
      }),
      this.events.on(EngineEvent.PLAYER_FACING_CHANGED, () => this.look()),
      this.events.on(EngineEvent.NPC_TILE_CHANGED, () => this.look()),
      this.events.on(EngineEvent.PLAYER_ARRIVED, () => {
        this.hasArrived = true
        this.isStale = true
      }),
      whenWorldTurns(scene, (isAlive) => {
        this.hasArrived = true
        if (isAlive) return
        // The map is built anew, and what somebody had over the head or broke with it.
        for (const hero of heroesIn(scene)) hero.removeComponent(CarriesComponent, true)
        SessionState.unset(scene, AwayThingsComponent)
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    this.scene = null
    this.carriers = null
    this.triggers = null
    this.flying = null
  }

  public onUpdate(elapsedMs: number): void {
    const { scene } = this
    this.answered = null
    if (!scene || !isWorldAlive(scene)) return
    this.land(scene, elapsedMs)
    if (this.hasArrived) this.makeRoomForArrivals(scene)
    for (const hero of heroesIn(scene)) if (this.pressesOther(hero)) this.useOther(scene, hero)
    const carriers = this.carriers?.entities
    if (!carriers?.length) return
    const revision = SessionState.get(scene, GameSaveStateComponent)?.revision ?? 0
    const isDue = this.isStale || revision !== this.seenRevision
    this.isStale = false
    for (const hero of carriers.slice() as Actor[]) {
      if (this.isGone(hero)) putDown(this.mapResource, hero)
      else if (isDue) notePlace(scene, this.mapResource, hero)
    }
    this.seenRevision = SessionState.get(scene, GameSaveStateComponent)?.revision ?? 0
  }

  private look(): void {
    this.isStale = true
  }

  private lift(scene: Scene, playerId: string, thing: Actor): void {
    const hero = heroOf(scene, playerId)
    if (hero) lift(scene, this.mapResource, hero, thing)
  }

  private land(scene: Scene, elapsedMs: number): void {
    for (const thing of this.flying?.entities.slice() ?? []) {
      const flies = thing.get(FliesComponent)
      const { flight, ageMs: before } = flies
      flies.ageMs = before === null ? 0 : before + elapsedMs
      const { ageMs } = flies
      const { steps, aim } = flight.goal
      const flown = [flownAfter(before ?? 0, steps), flownAfter(ageMs, steps)] as const
      const landsMs = landsAfterMs(flight.goal)
      const isInAir = before !== null && before < landsMs
      const target = isInAir ? whoIsHit(scene, this.mapResource, thing, flight, flown) : null
      if (!target && ageMs < landsMs) continue
      const end = target ? null : this.endInWater(scene, flight)
      // Nobody can lift it while it swims.
      if (end === 'drifts' && aim && ageMs < landsMs + driftMs(aim, flight.goal)) continue
      thing.removeComponent(FliesComponent, true)
      this.isStale = true
      if (end === 'sinks') {
        sink(scene, this.mapResource, thing as Actor)
        continue
      }
      if (target || aim) comeDown(scene, this.mapResource, thing as Actor, flight, ageMs)
      if (target) this.sayHit(thing, target, flight.thrownBy)
      // Whoever hears of a hit may take it out of the world. Water is soft.
      if (!end && thing.isActive && thing.get(CarriableComponent)?.breaks) breakApart(scene, this.game, thing as Actor)
    }
  }

  /** Somebody who builds may have painted the water away while it flew. */
  private endInWater(scene: Scene, { goal: { aim, into } }: Flight): WaterEnd | null {
    return into && aim && isOpenWater(scene, this.mapResource, aim) ? into : null
  }

  private sayHit(thing: Entity, enemy: Entity, playerId: string): void {
    const placementId = thing.get(PlacementIdComponent)?.id
    const target = bodyName(enemy)
    const hit = thing.get(CarriableComponent)?.hit ?? 'nothing'
    if (placementId && target && hit !== 'nothing')
      this.events.emit(EngineEvent.THING_HIT, { playerId, placementId, target, hit })
  }

  private useCarried(scene: Scene, { playerId, ...stance }: Stance & { playerId: string }): void {
    const hero = heroOf(scene, playerId)
    const thing = carriedBy(hero)
    if (!hero || !thing) return
    // Somebody in front has a word for it, though a list of another player keeps it from being heard now.
    const targets = pressTargets(scene, this.mapResource, this.triggers?.entities ?? [], stance, thing)
    if (targets.some((one) => actionWord(one))) return
    const goal = throwAhead(scene, this.mapResource, hero, playerId)
    const placementId = thing.get(PlacementIdComponent)?.id
    if (!goal) this.putDownInReach(scene, hero)
    else if (placementId) {
      this.events.emit(EngineEvent.THING_THROWN, { playerId, placementId, ...wordsOf(goal) })
    }
  }

  private putDownInReach(scene: Scene, hero: Actor): void {
    notePlace(scene, this.mapResource, hero)
    if (hero.get(CarriesComponent)?.isInReach) putDown(this.mapResource, hero)
  }

  /** Held since before the lift it does not count. */
  private pressesOther(hero: Actor): boolean {
    const pc = hero.get(PlayerActorComponent)
    const isHeld = hero.get(InputSourceComponent)?.attackHeld ?? false
    if (!pc) return false
    const isPressed = isHeld && !pc.otherWasHeld
    pc.otherWasHeld = isHeld
    return isPressed
  }

  /** The other button puts down what they have, or lifts what the action button only reads out. */
  private useOther(scene: Scene, hero: Actor): void {
    if (hero.has(CarriesComponent)) {
      this.putDownInReach(scene, hero)
      return
    }
    const thing = liftedByOther(scene, this.mapResource, hero)
    if (thing) lift(scene, this.mapResource, hero, thing)
  }

  /** Its own conditions, or a list, have taken the thing out of the world. */
  private isGone(hero: Actor): boolean {
    return hero.get(CarriesComponent)?.thing.isActive === false
  }

  private makeRoomForArrivals(scene: Scene): void {
    this.hasArrived = false
    for (const hero of standingHeroes(scene)) {
      const at = tileStoodOn(hero)
      if (at) moveAside(scene, this.mapResource, at)
    }
  }
}
