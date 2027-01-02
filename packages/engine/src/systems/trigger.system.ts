import { bodyOf } from '../services/body-name.ts'
import { type Entity, type EventEmitter, type Query, type Scene, System, SystemType, type World } from 'excalibur'
import type { TileCoord } from '../services/actor-tile.ts'
import { ActionRunComponent } from '../components/action-run.component.ts'
import {
  AutoDueComponent,
  CompanionComponent,
  DefeatListComponent,
  DialogueComponent,
  EventActionsComponent,
  GameSaveStateComponent,
  HeroNearComponent,
  ItemComponent,
  PlacementIdComponent,
  PlayerActorComponent,
  TeleportComponent,
  TileTransformComponent,
  TriggerComponent,
  TriggerFiredComponent,
  VisitBegunComponent,
  VisitGoesOnComponent,
} from '../components/index.ts'
import { MoveRouteComponent } from '../components/move-route.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { hasBlockingRun } from '../services/blocking-run.ts'
import { doesNothingBegin } from '../services/building-alone.ts'
import { defeatListOf } from '../services/defeat-list.ts'
import { isLeaving, whoGoes } from '../services/door-taken.ts'
import { whose } from '../services/hero-arrival.ts'
import { heroNear } from '../services/hero-near.ts'
import { heroOf, isHeroOn, sitsOut } from '../services/heroes.ts'
import { isLiftable, isReadAndLifted } from '../services/action-word.ts'
import { carriedBy } from '../services/carrying.ts'
import { pressTargets } from '../services/press.ts'
import { triggerAt } from '../services/trigger-at.ts'
import { wentOffOn } from '../services/went-off.ts'
import { whenWorldTurns } from '../services/runtime-mode.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { StepsInWaiting, type WaitingStep } from '../utils/steps-in-waiting.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

type FireReason = 'walk-onto' | 'walk-off' | 'action-button' | 'near' | 'auto'
type DefeatListQuery = Query<typeof DefeatListComponent>
type TriggerQuery = Query<typeof TriggerComponent | typeof TileTransformComponent>

/**
 * Watches for the player's logical position changes and action-button
 * input, then fires the corresponding {@link TriggerComponent}-bearing
 * entities by emitting `engine.events.emit('trigger-fired', { entityId, by })`.
 *
 * The system is **deliberately movement-agnostic**: it subscribes to
 * the engine event bus instead of polling `player.pos`. Whichever
 * future movement system owns the player position (smooth, grid-step,
 * pathfinder, …) emits `player-tile-changed` and `player-action-pressed`
 * events; this system reacts. That keeps the engine decoupled from
 * any single movement style.
 *
 * Activation handling:
 * - `walk-onto` — fires on the **destination** tile when
 *   `player-tile-changed` arrives.
 * - `walk-off` — fires on the tile a hero is off, by a step or without one
 *   (`tile-let-go`), once the last hero has left it: a plate is held
 *   down for as long as anybody stands on it.
 * - `action-button` — fires when `player-action-pressed` arrives: what the
 *   player faces, else the nearest thing beside them ({@link pressTargets}).
 * - `near` — fires when a hero comes within `tiles` of it, by a step or
 *   through a door, or when it walks up to a hero or appears beside one. Not
 *   again for a second hero, nor for whoever stays: all have to leave first
 *   ({@link HeroNearComponent}). It waits for the `auto` lists of the map and for
 *   any other that holds the game up, and is then for whoever still is near.
 * - `auto` — fires without the player doing anything: once when a run
 *   begins on this map, and once each time a run enters it; with `once` only
 *   the first time in the whole game (`WorldRecord.doneOnce`). It waits one
 *   frame, so the hero stands there and the map has been drawn. Several
 *   fire one after another in the order the map lists them, one per frame
 *   and each when no blocking run is left; leaving the map drops those still waiting.
 * - `defeated` — fires when the hit points of the thing reach zero, before
 *   its body goes. The list runs on an entity of its own, waits like an `auto`
 *   one while a blocking run is left, and goes before those. `once` counts for
 *   the whole game here (`WorldRecord.defeatedOnce`), because one that comes
 *   back is met on many visits.
 * - `none` — never fires (object renders only).
 *
 * **While a list holds the game up** a press is not heard, and what it was for
 * is not spent. A step onto or off a thing with a list, and onto a door, waits
 * until the list is over ({@link StepsInWaiting}): two who play make two steps in
 * one frame. A door does not take along who was only pushed onto it. Everything
 * else goes off at once. Once a door was taken (`isLeaving`) nothing begins
 * for whoever goes through it.
 *
 * **While somebody builds here and no hero is on the map** (`isNobodyThere`) it is the
 * same as with such a list: what begins by itself waits for the next Play.
 *
 * Re-fire policy: triggers with `once: true` get a
 * {@link TriggerFiredComponent} marker attached after firing and
 * are skipped on subsequent attempts within the same visit. A map
 * change resets it (fresh entities), and so does a new run. A loaded save
 * goes on with the visit: `WorldRecord.wentOff` says what has gone off, on each map.
 */
export class TriggerSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'decides'

  /** Query handle captured once at initialize — Excalibur caches by signature, but holding the handle avoids re-resolving it per event. */
  private triggerQuery: TriggerQuery | null = null
  private dueQuery: Query<typeof AutoDueComponent> | null = null
  private runQuery: Query<typeof ActionRunComponent> | null = null
  private defeatLists: DefeatListQuery | null = null
  private nearOnes: Query<typeof HeroNearComponent> | null = null
  private scene: Scene | null = null
  private running = false
  /** Where the run stands with this map's `auto` triggers: not shown yet, to be marked, or marked. */
  private auto: 'unshown' | 'shown' | 'marked' = 'marked'

  /** Somebody or something is at another place than before, so a hero may have come near. */
  private hasMoved = true

  /** What somebody stepped on or off while a list held the game up. */
  private readonly waiting = new StepsInWaiting()

  private readonly subscriptions = new SubscriptionScope()

  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly mapResource?: MapResource,
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)

    this.scene = scene
    this.triggerQuery = world.queryManager.createQuery([TriggerComponent, TileTransformComponent])
    this.dueQuery = world.queryManager.createQuery([AutoDueComponent])
    this.runQuery = world.queryManager.createQuery([ActionRunComponent])
    this.defeatLists = world.queryManager.createQuery([DefeatListComponent])
    this.nearOnes = world.queryManager.createQuery([HeroNearComponent])
    const moved = () => {
      this.hasMoved = true
    }
    const { entityAdded$ } = this.triggerQuery
    entityAdded$.subscribe(moved)

    this.subscriptions.add(
      () => entityAdded$.unsubscribe(moved),
      // Heard rather than polled: a restart leaves and re-enters within one tick.
      whenWorldTurns(scene, (isAlive) => this.setRunning(isAlive)),
      this.events.on(EngineEvent.TELEPORT_REQUESTED, (door) => {
        // Others are still here, and what waits is for them.
        if (whoGoes(scene, door)) return
        this.dropAuto()
        this.dropDefeatLists((list) => !list.begun)
      }),
      this.events.on(EngineEvent.ENTITY_DEFEATED, ({ who, playerId }) => {
        const body = bodyOf(scene, who)
        if (body) this.hearDefeat(body, playerId)
      }),
      this.events.on(EngineEvent.PLAYER_TILE_CHANGED, (payload) => {
        if (isLeaving(scene, payload.playerId)) return
        // walk-off the previous tile first, then walk-onto the new one
        const { previous, playerId } = payload
        if (previous) this.hearStepOff(previous, playerId, isHeroOn(scene, previous, [playerId]))
        this.hearStepOnto(payload, playerId, payload.isPushed ?? false)
      }),
      this.events.on(EngineEvent.PLAYER_TILE_CHANGED, moved),
      this.events.on(EngineEvent.PLAYER_ARRIVED, moved),
      this.events.on(EngineEvent.NPC_TILE_CHANGED, moved),
      this.events.on(EngineEvent.TILE_LET_GO, (tile) => {
        // Through a door a plate still comes up, or it is down for good.
        if (!this.isHeldUp()) this.fireWaiting(scene, ({ on }) => on === 'walk-off')
        this.hearStepOff(tile, tile.playerId, false)
      }),

      this.events.on(EngineEvent.PLAYER_ACTION_PRESSED, (hero) => {
        if (isLeaving(scene, hero.playerId)) return
        const carried = carriedBy(heroOf(scene, hero.playerId))
        const all = this.triggerQuery?.entities ?? []
        for (const entity of pressTargets(scene, this.mapResource, all, hero, carried)) {
          const trigger = entity.get(TriggerComponent)
          // The controls are taken from everybody, but not before the next frame.
          if (!trigger || (this.isHeldUp() && canWait(entity))) continue
          this.fire(entity, trigger, 'action-button', hero.playerId)
        }
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    this.nearOnes = null
    this.triggerQuery = null
    this.dueQuery = null
    this.runQuery = null
    this.defeatLists = null
    this.scene = null
  }

  public onUpdate(_elapsed: number): void {
    // Everything but `auto`, and a defeat that had to wait, fires from event-bus subscriptions.
    if (!this.running || !this.scene) return
    this.dropDefeatLists((list, entity) => list.begun && !entity.has(ActionRunComponent))
    this.beginDefeatLists()
    if (this.scene && !isLeaving(this.scene)) this.fireWaiting(this.scene)
    if (this.auto === 'unshown') {
      // `PlayerSystem` has placed the hero in this tick; it is drawn after it.
      this.auto = 'shown'
      return
    }
    if (this.auto === 'shown') this.markAuto()
    this.fireDue()
    if (this.dueQuery?.entities.length) return
    this.hearComeNear(this.scene)
    if (!SessionState.get(this.scene, VisitBegunComponent)) SessionState.set(this.scene, new VisitBegunComponent())
  }

  private setRunning(running: boolean): void {
    if (running === this.running) return
    this.running = running
    if (this.scene) SessionState.unset(this.scene, VisitBegunComponent)
    this.dropAuto()
    this.dropDefeatLists(() => true)
    if (!running) return
    this.beginVisit()
    // A run starts like the first one, so nothing is spent but what a loaded save says is.
    const wentOff = this.wentOff()
    for (const entity of this.triggerQuery?.entities ?? []) {
      entity.removeComponent(TriggerFiredComponent, true)
      if (entity.get(TriggerComponent)?.once && this.isIn(wentOff, entity)) {
        entity.addComponent(new TriggerFiredComponent())
      }
      // Who was near when the game was saved has not come near again.
      if (entity.get(TriggerComponent)?.on !== 'near') continue
      if (this.isIn(wentOff, entity)) entity.addComponent(new HeroNearComponent())
      else entity.removeComponent(HeroNearComponent, true)
    }
    this.hasMoved = true
    this.auto = 'unshown'
  }

  private markAuto(): void {
    this.auto = 'marked'
    const wentOff = this.wentOff()
    for (const entity of this.triggerQuery?.entities ?? []) {
      const trigger = entity.get(TriggerComponent)
      if (trigger?.on !== 'auto' || this.isIn(wentOff, entity)) continue
      if (trigger.once && this.isDoneForGood(entity)) continue
      // What begins by itself belongs to the place it was put on, not to a friend who comes by.
      if (!entity.has(CompanionComponent)) entity.addComponent(new AutoDueComponent())
    }
  }

  /**
   * Start at most one list per frame: `StateSystem` runs first in the next one,
   * so the next list is what its thing holds after the flags the last one set.
   */
  private fireDue(): void {
    const due = this.dueQuery?.entities
    if (!due || due.length === 0) return
    if (this.isHeldUp()) return
    const entity = due[0]
    entity.removeComponent(AutoDueComponent, true)
    const trigger = entity.get(TriggerComponent)
    // Marked at entry, so the thing may no longer be `auto` by now.
    if (trigger?.on !== 'auto') return
    if (trigger.once) this.rememberScene(entity)
    this.fire(entity, trigger, 'auto')
  }

  /** Nothing is measured but after a step or something new, and for the few things a hero is near to. */
  private hearComeNear(scene: Scene): void {
    if (this.isHeldUp()) return
    for (const thing of this.nearOnes?.entities.slice() ?? []) if (!heroNear(scene, thing)) this.letGoOfNear(thing)
    if (!this.hasMoved) return
    this.hasMoved = false
    for (const thing of this.triggerQuery?.entities.slice() ?? []) {
      const trigger = thing.get(TriggerComponent)
      const hero = trigger?.on === 'near' && !thing.has(HeroNearComponent) ? heroNear(scene, thing) : null
      if (!trigger || !hero) continue
      if (this.isHeldUp()) {
        // The list before this one goes first; whoever is near then has come near then.
        this.hasMoved = true
        return
      }
      thing.addComponent(new HeroNearComponent())
      if (!thing.has(TriggerFiredComponent)) this.fire(thing, trigger, 'near', whose(hero))
    }
  }

  /** All heroes have left it. One that goes off once stays spent. */
  private letGoOfNear(thing: Entity): void {
    thing.removeComponent(HeroNearComponent, true)
    const id = thing.get(PlacementIdComponent)?.id
    if (id === undefined || thing.get(TriggerComponent)?.once) return
    const before = this.wentOff()
    if (before.includes(id)) this.writeWentOff(before.filter((other) => other !== id))
  }

  private isHeldUp(): boolean {
    if (this.scene && doesNothingBegin(this.scene)) return true
    return hasBlockingRun(this.runQuery?.entities ?? [])
  }

  /** Take what the list needs from `body` while it is there; it leaves the world right after this. */
  private hearDefeat(body: Entity, playerId: string | undefined): void {
    const trigger = body.get(TriggerComponent)
    if (!this.running || !this.scene || isLeaving(this.scene, playerId) || trigger?.on !== 'defeated') return
    this.scene.world.add(defeatListOf(body, trigger.once, playerId))
    this.beginDefeatLists()
  }

  /** Start the lists of the defeated in the order they fell, until one of them holds the game up. */
  private beginDefeatLists(): void {
    for (const entity of this.defeatLists?.entities.slice() ?? []) {
      const list = entity.get(DefeatListComponent)
      if (!list || list.begun) continue
      if (this.isHeldUp()) return
      list.begun = true
      const { placementId } = list
      if (placementId && list.removesThing) this.events.emit(EngineEvent.THING_REMOVED, { placementId })
      if (placementId && list.once && !this.rememberDefeat(placementId)) continue
      this.events.emit(EngineEvent.TRIGGER_FIRED, { entityId: entity.id, by: 'defeated', playerId: list.playerId })
    }
  }

  private dropDefeatLists(which: (list: DefeatListComponent, entity: Entity) => boolean): void {
    for (const entity of this.defeatLists?.entities.slice() ?? []) {
      const list = entity.get(DefeatListComponent)
      if (list && which(list, entity)) this.scene?.world.remove(entity, false)
    }
  }

  /** Write down that the list of `placementId` ran. `false` = it had before, and does not again. */
  private rememberDefeat(placementId: string): boolean {
    const store = this.scene && SessionState.get(this.scene, GameSaveStateComponent)
    if (!this.scene || !store) return true
    if (store.world.defeatedOnce?.includes(placementId)) return false
    store.commit(({ world }) => {
      world.defeatedOnce = [...(world.defeatedOnce ?? []), placementId]
    })
    SessionState.notifyMutation(this.scene, store)
    return true
  }

  private isDoneForGood(entity: Entity): boolean {
    const id = entity.get(PlacementIdComponent)?.id
    const store = this.scene && SessionState.get(this.scene, GameSaveStateComponent)
    return id !== undefined && store?.world.doneOnce?.includes(id) === true
  }

  /** Write down that the list of `entity` has been told. A state without a list tells nothing, so a later one still can. */
  private rememberScene(entity: Entity): void {
    const id = entity.get(PlacementIdComponent)?.id
    const store = this.scene && SessionState.get(this.scene, GameSaveStateComponent)
    if (!this.scene || !store || id === undefined || !entity.get(EventActionsComponent)?.actions.length) return
    store.commit(({ world }) => {
      world.doneOnce = [...(world.doneOnce ?? []), id]
    })
    SessionState.notifyMutation(this.scene, store)
  }

  private dropAuto(): void {
    this.auto = 'marked'
    for (const entity of this.dueQuery?.entities.slice() ?? []) entity.removeComponent(AutoDueComponent, true)
  }

  private hearStepOff(tile: TileCoord, playerId: string, isStillHeldDown: boolean): void {
    const mayWait = !this.isHeldUp() || this.waiting.leave(playerId, tile)
    if (!isStillHeldDown && mayWait) this.hear(tile, 'walk-off', playerId)
  }

  private hearStepOnto(tile: TileCoord, playerId: string, isPushed: boolean): void {
    if (this.isHeldUp() && !this.waiting.enter(playerId, tile)) return
    this.hear(tile, 'walk-onto', playerId, isPushed)
  }

  /** What a step sets off goes off now, or after the list that holds the game up. */
  private hear({ tileX, tileY }: TileCoord, on: WaitingStep['on'], playerId: string, isPushed = false): void {
    for (const entity of this.triggerQuery?.entities ?? []) {
      const trigger = triggerAt(entity, tileX, tileY, on)
      if (!trigger) continue
      if (this.isHeldUp() && canWait(entity) && !this.isPickedUpOnTheWay(entity, playerId)) {
        this.waiting.add({ entity, on, playerId, tileX, tileY, isPushed })
      } else this.fire(entity, trigger, on, playerId)
    }
  }

  /** A scene that leads somebody over a thing gives it to them, whatever its list would say. */
  private isPickedUpOnTheWay(entity: Entity, playerId: string): boolean {
    return (
      entity.has(ItemComponent) && this.scene !== null && heroOf(this.scene, playerId)?.has(MoveRouteComponent) === true
    )
  }

  /** Nothing holds the game up: make up for what waited, until one of those lists does. */
  private fireWaiting(scene: Scene, is?: (step: WaitingStep) => boolean): void {
    while (!this.isHeldUp()) {
      const step = this.waiting.take(is)
      if (!step) {
        this.waiting.settle()
        return
      }
      const { entity, on, playerId, isPushed } = step
      const trigger = entity.isActive ? triggerAt(entity, step.tileX, step.tileY, on) : null
      // A plate comes up when nobody is on it, and the rest is for whoever still stands there.
      const isDue = on === 'walk-off' ? !isHeroOn(scene, step, []) : isStandingOn(scene, playerId, step)
      if (!trigger || !isDue || (isPushed && entity.has(TeleportComponent))) continue
      this.fire(entity, trigger, on, playerId)
    }
  }

  /** `playerId` = who set it off; nobody for what begins by itself. */
  private fire(entity: Entity, trigger: TriggerComponent, by: FireReason, playerId?: string): void {
    // What was lifted once has to be lifted again, or it is in the way for good. What was read, too.
    const once = trigger.once && !isLiftable(entity) && !isReadAndLifted(entity)
    if (once && !entity.has(TriggerFiredComponent)) {
      entity.addComponent(new TriggerFiredComponent())
    }
    if (once || by === 'auto' || by === 'near') this.rememberWentOff(entity)
    this.events.emit(EngineEvent.TRIGGER_FIRED, { entityId: entity.id, by, playerId })
  }

  /** Every start is a new visit, unless the scene comes from a save. */
  private beginVisit(): void {
    const scene = this.scene
    if (!scene) return
    if (SessionState.get(scene, VisitGoesOnComponent)) SessionState.unset(scene, VisitGoesOnComponent)
    else if (this.wentOff().length > 0) this.writeWentOff([])
  }

  private get mapId(): string | undefined {
    return this.mapResource?.mapData?.id
  }

  private wentOff(): readonly string[] {
    return this.scene ? wentOffOn(this.scene, this.mapId) : []
  }

  private isIn(wentOff: readonly string[], entity: Entity): boolean {
    const id = entity.get(PlacementIdComponent)?.id
    return id !== undefined && wentOff.includes(id)
  }

  /** Before the list begins: a save taken when it is over knows it. */
  private rememberWentOff(entity: Entity): void {
    const id = entity.get(PlacementIdComponent)?.id
    const before = this.wentOff()
    if (id !== undefined && !before.includes(id)) this.writeWentOff([...before, id])
  }

  private writeWentOff(ids: string[]): void {
    const { mapId } = this
    const store = this.scene && SessionState.get(this.scene, GameSaveStateComponent)
    if (!this.scene || !store || mapId === undefined) return
    store.commit(({ world }) => {
      world.wentOff = { ...world.wentOff, [mapId]: ids }
    })
    SessionState.notifyMutation(this.scene, store)
  }
}

/** Whether something is lost when `entity` goes off while a list holds the game up: a list of its own, or a way out. */
function canWait(entity: Entity): boolean {
  return (
    entity.has(TeleportComponent) ||
    entity.has(DialogueComponent) ||
    (entity.get(EventActionsComponent)?.actions.length ?? 0) > 0
  )
}

function isStandingOn(scene: Scene, playerId: string, { tileX, tileY }: TileCoord): boolean {
  const hero = heroOf(scene, playerId)
  if (!hero || sitsOut(hero)) return false
  const { lastTileX, lastTileY } = hero.get(PlayerActorComponent) ?? {}
  return lastTileX === tileX && lastTileY === tileY
}
