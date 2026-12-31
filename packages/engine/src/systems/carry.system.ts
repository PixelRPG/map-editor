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
import { CarriableComponent } from '../components/carriable.component.ts'
import { CarriesComponent } from '../components/carries.component.ts'
import { GameSaveStateComponent } from '../components/game-save-state.component.ts'
import { InputSourceComponent } from '../components/input-source.component.ts'
import { PlayerComponent } from '../components/player-actor.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { SitsOutComponent } from '../components/sits-out.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import { TriggerComponent } from '../components/trigger.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { actionTargets, type Stance } from '../services/action-target.ts'
import { actionWord, isLiftable } from '../services/action-word.ts'
import { lift, moveAside, notePlace, putDown } from '../services/carrying.ts'
import { whoGoes } from '../services/door-taken.ts'
import { heroesIn, heroOf, standingHeroes, tileStoodOn } from '../services/heroes.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { isWaterToSwim } from '../services/tile-entry.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/**
 * Lifts a thing, and puts it down again.
 *
 * A press of the action button at a {@link CarriableComponent} lifts it, if nothing on that tile has
 * another word for the button. The next press puts it down, unless somebody or something in
 * front has a word; so does the attack button, for there is no swing meanwhile.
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
  /** Whose press the thing in front of them has answered already. */
  private answered: string | null = null
  private isStale = false
  private hasArrived = true
  private seenRevision = -1

  constructor(
    private readonly mapResource: MapResource,
    private readonly events: EventEmitter<EngineEventMap>,
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    const { queryManager } = world
    this.carriers = queryManager.createQuery([PlayerComponent, CarriesComponent])
    this.triggers = queryManager.createQuery([TriggerComponent, TileTransformComponent])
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
        if (!isAnswered) this.putDownByButton(scene, press)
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
      SessionState.subscribe(scene, RuntimeModeComponent, (running) => {
        this.hasArrived = true
        // The map is built anew, and what somebody had over the head with it.
        if (!running) for (const hero of heroesIn(scene)) hero.removeComponent(CarriesComponent, true)
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    this.scene = null
    this.carriers = null
    this.triggers = null
  }

  public onUpdate(): void {
    const { scene } = this
    this.answered = null
    if (!scene || !isRuntimeModeActive(scene)) return
    if (this.hasArrived) this.makeRoomForArrivals(scene)
    const carriers = this.carriers?.entities
    if (!carriers?.length) return
    const revision = SessionState.get(scene, GameSaveStateComponent)?.revision ?? 0
    const isDue = this.isStale || revision !== this.seenRevision
    this.isStale = false
    for (const hero of carriers.slice() as Actor[]) {
      if (this.isGone(hero) || this.pressesAttack(hero)) putDown(this.mapResource, hero)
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

  private putDownByButton(scene: Scene, { playerId, ...stance }: Stance & { playerId: string }): void {
    const hero = heroOf(scene, playerId)
    if (!hero?.has(CarriesComponent)) return
    // Somebody in front has a word for it, though a list of another player keeps it from being heard now.
    if (actionTargets(this.triggers?.entities ?? [], stance, true).some((thing) => actionWord(thing))) return
    this.putDownInReach(scene, hero)
  }

  private putDownInReach(scene: Scene, hero: Actor): void {
    notePlace(scene, this.mapResource, hero)
    if (hero.get(CarriesComponent)?.isInReach) putDown(this.mapResource, hero)
  }

  private pressesAttack(hero: Actor): boolean {
    const carries = hero.get(CarriesComponent)
    const isHeld = hero.get(InputSourceComponent)?.attackHeld ?? false
    if (!carries) return false
    const isPressed = isHeld && !carries.attackWasHeld
    carries.attackWasHeld = isHeld
    if (!isPressed || !this.scene) return false
    notePlace(this.scene, this.mapResource, hero)
    return carries.isInReach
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
