import { type Entity, type EventEmitter, type Query, type Scene, System, SystemType, type World } from 'excalibur'
import { ActionRunComponent } from '../components/action-run.component.ts'
import {
  AutoDueComponent,
  GameSaveStateComponent,
  LOCAL_PLAYER_ID,
  PlacementIdComponent,
  RuntimeModeComponent,
  TileTransformComponent,
  TriggerComponent,
  TriggerFiredComponent,
  VisitGoesOnComponent,
} from '../components/index.ts'
import { adjacentTile, triggerAt } from '../services/trigger-at.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

type FireReason = 'walk-onto' | 'walk-off' | 'action-button' | 'auto'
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
 * - `walk-off` — fires on the **previous** tile when the same event
 *   arrives, before updating the tracked position.
 * - `action-button` — fires on the tile adjacent to the player in
 *   the facing direction when `player-action-pressed` arrives.
 * - `auto` — fires without the player doing anything: once when a run
 *   begins on this map, and once each time a run enters it. It waits one
 *   frame, so the hero stands there and the map has been drawn. Several
 *   fire one after another in the order the map lists them, one per frame
 *   and each when no blocking run is left; leaving the map drops those still waiting.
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

  /** Query handle captured once at initialize — Excalibur caches by signature, but holding the handle avoids re-resolving it per event. */
  private triggerQuery: TriggerQuery | null = null
  private dueQuery: Query<typeof AutoDueComponent> | null = null
  private runQuery: Query<typeof ActionRunComponent> | null = null
  private scene: Scene | null = null
  private running = false
  /** Where the run stands with this map's `auto` triggers: not shown yet, to be marked, or marked. */
  private auto: 'unshown' | 'shown' | 'marked' = 'marked'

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

    this.subscriptions.add(
      // Heard rather than polled: a restart leaves and re-enters within one tick.
      SessionState.subscribe(scene, RuntimeModeComponent, (mode) => this.setRunning(mode !== null)),
      this.events.on(EngineEvent.TELEPORT_REQUESTED, () => this.dropAuto()),
      this.events.on(EngineEvent.PLAYER_TILE_CHANGED, (payload) => {
        // walk-off the previous tile first, then walk-onto the new one
        if (payload.previous) {
          this.fireMatching(payload.previous.tileX, payload.previous.tileY, 'walk-off')
        }
        this.fireMatching(payload.tileX, payload.tileY, 'walk-onto')
      }),

      this.events.on(EngineEvent.PLAYER_ACTION_PRESSED, ({ tileX, tileY, facing }) => {
        const adj = adjacentTile(tileX, tileY, facing)
        this.fireMatching(adj.tileX, adj.tileY, 'action-button')
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    this.triggerQuery = null
    this.dueQuery = null
    this.runQuery = null
    this.scene = null
  }

  public onUpdate(_elapsed: number): void {
    // Everything but `auto` fires from event-bus subscriptions.
    if (!this.running || !this.scene) return
    if (this.auto === 'unshown') {
      // `PlayerSystem` has placed the hero in this tick; it is drawn after it.
      this.auto = 'shown'
      return
    }
    if (this.auto === 'shown') this.markAuto()
    this.fireDue()
  }

  private setRunning(running: boolean): void {
    if (running === this.running) return
    this.running = running
    this.dropAuto()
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
      if (entity.get(TriggerComponent)?.on === 'auto' && !this.isIn(wentOff, entity))
        entity.addComponent(new AutoDueComponent())
    }
  }

  /**
   * Start at most one list per frame: `StateSystem` runs first in the next one,
   * so the next list is what its thing holds after the flags the last one set.
   */
  private fireDue(): void {
    const due = this.dueQuery?.entities
    if (!due || due.length === 0) return
    if (this.runQuery?.entities.some((e) => e.get(ActionRunComponent)?.blocking)) return
    const entity = due[0]
    entity.removeComponent(AutoDueComponent, true)
    const trigger = entity.get(TriggerComponent)
    // Marked at entry, so the thing may no longer be `auto` by now.
    if (trigger?.on === 'auto') this.fire(entity, trigger, 'auto')
  }

  private dropAuto(): void {
    this.auto = 'marked'
    for (const entity of this.dueQuery?.entities.slice() ?? []) entity.removeComponent(AutoDueComponent, true)
  }

  private fireMatching(tileX: number, tileY: number, reason: FireReason): void {
    if (!this.triggerQuery) return
    for (const entity of this.triggerQuery.entities) {
      const trigger = triggerAt(entity, tileX, tileY, reason)
      if (trigger) this.fire(entity, trigger, reason)
    }
  }

  private fire(entity: Entity, trigger: TriggerComponent, by: FireReason): void {
    if (trigger.once && !entity.has(TriggerFiredComponent)) {
      entity.addComponent(new TriggerFiredComponent())
    }
    if (trigger.once || by === 'auto') this.rememberWentOff(entity)
    this.events.emit(EngineEvent.TRIGGER_FIRED, { entityId: entity.id, by })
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
