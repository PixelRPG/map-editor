import { type Entity, type EventEmitter, type Query, type Scene, System, SystemType, type World } from 'excalibur'
import { ActionRunComponent } from '../components/action-run.component.ts'
import {
  AutoDueComponent,
  RuntimeModeComponent,
  TileTransformComponent,
  TriggerComponent,
  TriggerFiredComponent,
} from '../components/index.ts'
import type { Facing } from '../types/data/index.ts'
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
 * change resets it (fresh entities), and so does a new run.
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

  constructor(private readonly events: EventEmitter<EngineEventMap>) {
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
    // A run starts like the first one, so nothing is spent yet.
    for (const entity of this.triggerQuery?.entities ?? []) entity.removeComponent(TriggerFiredComponent, true)
    this.auto = 'unshown'
  }

  private markAuto(): void {
    this.auto = 'marked'
    for (const entity of this.triggerQuery?.entities ?? []) {
      if (entity.get(TriggerComponent)?.on === 'auto') entity.addComponent(new AutoDueComponent())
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
      const t = entity.get(TileTransformComponent)
      if (!t || t.tileX !== tileX || t.tileY !== tileY) continue
      const trigger = entity.get(TriggerComponent)
      if (!trigger || trigger.on !== reason || this.isSpent(entity, trigger)) continue
      this.fire(entity, trigger, reason)
    }
  }

  private isSpent(entity: Entity, trigger: TriggerComponent): boolean {
    return trigger.once && entity.has(TriggerFiredComponent)
  }

  private fire(entity: Entity, trigger: TriggerComponent, by: FireReason): void {
    if (trigger.once && !entity.has(TriggerFiredComponent)) {
      entity.addComponent(new TriggerFiredComponent())
    }
    this.events.emit(EngineEvent.TRIGGER_FIRED, { entityId: entity.id, by })
  }
}

/** Helper: tile adjacent to (tileX, tileY) in the given facing direction. */
function adjacentTile(tileX: number, tileY: number, facing: Facing): { tileX: number; tileY: number } {
  switch (facing) {
    case 'up':
      return { tileX, tileY: tileY - 1 }
    case 'down':
      return { tileX, tileY: tileY + 1 }
    case 'left':
      return { tileX: tileX - 1, tileY }
    case 'right':
      return { tileX: tileX + 1, tileY }
  }
}
