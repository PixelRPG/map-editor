import { bodyOf } from '../services/body-name.ts'
import { type Entity, type EventEmitter, type Query, type Scene, System, SystemType, type World } from 'excalibur'
import type { TileCoord } from '../services/actor-tile.ts'
import { ActionRunComponent } from '../components/action-run.component.ts'
import {
  AutoDueComponent,
  CompanionComponent,
  DefeatListComponent,
  EventActionsComponent,
  GameSaveStateComponent,
  LOCAL_PLAYER_ID,
  PlacementIdComponent,
  RuntimeModeComponent,
  TileTransformComponent,
  TriggerComponent,
  TriggerFiredComponent,
  VisitBegunComponent,
  VisitGoesOnComponent,
} from '../components/index.ts'
import { hasBlockingRun } from '../services/blocking-run.ts'
import { defeatListOf } from '../services/defeat-list.ts'
import { isHeroOn } from '../services/heroes.ts'
import { actionTargets } from '../services/action-target.ts'
import { triggerAt } from '../services/trigger-at.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

type FireReason = 'walk-onto' | 'walk-off' | 'action-button' | 'auto'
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
 *   player faces, else the nearest thing beside them ({@link actionTargets}).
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
 * Re-fire policy: triggers with `once: true` get a
 * {@link TriggerFiredComponent} marker attached after firing and
 * are skipped on subsequent attempts within the same visit. A map
 * change resets it (fresh entities), and so does a new run. A loaded save
 * goes on with the visit: `PlayerRecord.wentOff` says what has gone off.
 */
export class TriggerSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'decides'

  /** Query handle captured once at initialize — Excalibur caches by signature, but holding the handle avoids re-resolving it per event. */
  private triggerQuery: TriggerQuery | null = null
  private dueQuery: Query<typeof AutoDueComponent> | null = null
  private runQuery: Query<typeof ActionRunComponent> | null = null
  private defeatLists: DefeatListQuery | null = null
  private scene: Scene | null = null
  private running = false
  /** Where the run stands with this map's `auto` triggers: not shown yet, to be marked, or marked. */
  private auto: 'unshown' | 'shown' | 'marked' = 'marked'

  /** Tiles somebody let go of without a step, whose lists wait for a scene to end. */
  private letGo: (TileCoord & { readonly playerId: string })[] = []

  private readonly subscriptions = new SubscriptionScope()

  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly localPlayerId: string = LOCAL_PLAYER_ID,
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

    this.subscriptions.add(
      // Heard rather than polled: a restart leaves and re-enters within one tick.
      SessionState.subscribe(scene, RuntimeModeComponent, (mode) => this.setRunning(mode !== null)),
      this.events.on(EngineEvent.TELEPORT_REQUESTED, () => {
        this.dropAuto()
        this.dropDefeatLists((list) => !list.begun)
      }),
      this.events.on(EngineEvent.ENTITY_DEFEATED, ({ who, playerId }) => {
        const body = bodyOf(scene, who)
        if (body) this.hearDefeat(body, playerId)
      }),
      this.events.on(EngineEvent.PLAYER_TILE_CHANGED, (payload) => {
        // walk-off the previous tile first, then walk-onto the new one
        const { previous, playerId } = payload
        if (previous && !isHeroOn(scene, previous, [playerId])) this.fireMatching(previous, 'walk-off', playerId)
        this.fireMatching(payload, 'walk-onto', playerId)
      }),
      this.events.on(EngineEvent.TILE_LET_GO, (tile) => {
        if (this.isHeldUp()) this.letGo.push(tile)
        else this.fireMatching(tile, 'walk-off', tile.playerId)
      }),

      this.events.on(EngineEvent.PLAYER_ACTION_PRESSED, (hero) => {
        for (const entity of actionTargets(this.triggerQuery?.entities ?? [], hero)) {
          const trigger = entity.get(TriggerComponent)
          if (trigger) this.fire(entity, trigger, 'action-button', hero.playerId)
        }
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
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
    this.fireLetGo(this.scene)
    if (this.auto === 'unshown') {
      // `PlayerSystem` has placed the hero in this tick; it is drawn after it.
      this.auto = 'shown'
      return
    }
    if (this.auto === 'shown') this.markAuto()
    this.fireDue()
    if (this.dueQuery?.entities.length || SessionState.get(this.scene, VisitBegunComponent)) return
    SessionState.set(this.scene, new VisitBegunComponent())
  }

  private setRunning(running: boolean): void {
    if (running === this.running) return
    this.running = running
    if (this.scene) SessionState.unset(this.scene, VisitBegunComponent)
    this.dropAuto()
    this.dropDefeatLists(() => true)
    this.letGo = []
    if (!running) return
    this.beginVisit()
    // A run starts like the first one, so nothing is spent but what a loaded save says is.
    const wentOff = this.wentOff()
    for (const entity of this.triggerQuery?.entities ?? []) {
      entity.removeComponent(TriggerFiredComponent, true)
      if (entity.get(TriggerComponent)?.once && this.isIn(wentOff, entity)) {
        entity.addComponent(new TriggerFiredComponent())
      }
    }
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

  private isHeldUp(): boolean {
    return hasBlockingRun(this.runQuery?.entities ?? [])
  }

  /** Take what the list needs from `body` while it is there; it leaves the world right after this. */
  private hearDefeat(body: Entity, playerId: string | undefined): void {
    const trigger = body.get(TriggerComponent)
    if (!this.running || !this.scene || trigger?.on !== 'defeated') return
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

  /** A seat can be given up while a scene goes on, which lets no other list begin. */
  private fireLetGo(scene: Scene): void {
    while (this.letGo.length > 0 && !this.isHeldUp()) {
      const [tile] = this.letGo.splice(0, 1)
      if (!isHeroOn(scene, tile, [])) this.fireMatching(tile, 'walk-off', tile.playerId)
    }
  }

  private fireMatching({ tileX, tileY }: TileCoord, reason: FireReason, playerId: string): void {
    if (!this.triggerQuery) return
    for (const entity of this.triggerQuery.entities) {
      const trigger = triggerAt(entity, tileX, tileY, reason)
      if (trigger) this.fire(entity, trigger, reason, playerId)
    }
  }

  /** `playerId` = who set it off; nobody for what begins by itself. */
  private fire(entity: Entity, trigger: TriggerComponent, by: FireReason, playerId?: string): void {
    if (trigger.once && !entity.has(TriggerFiredComponent)) {
      entity.addComponent(new TriggerFiredComponent())
    }
    if (trigger.once || by === 'auto') this.rememberWentOff(entity)
    this.events.emit(EngineEvent.TRIGGER_FIRED, { entityId: entity.id, by, playerId })
  }

  /** Every start is a new visit, unless the scene comes from a save. */
  private beginVisit(): void {
    const scene = this.scene
    if (!scene) return
    if (SessionState.get(scene, VisitGoesOnComponent)) SessionState.unset(scene, VisitGoesOnComponent)
    else if (this.wentOff().length > 0) this.writeWentOff([])
  }

  private wentOff(): readonly string[] {
    const store = this.scene && SessionState.get(this.scene, GameSaveStateComponent)
    return store?.players[this.localPlayerId]?.wentOff ?? []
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
    const store = this.scene && SessionState.get(this.scene, GameSaveStateComponent)
    if (!this.scene || !store) return
    store.playerRecord(this.localPlayerId)
    store.commit(({ players }) => {
      players[this.localPlayerId].wentOff = ids
    })
    SessionState.notifyMutation(this.scene, store)
  }
}
