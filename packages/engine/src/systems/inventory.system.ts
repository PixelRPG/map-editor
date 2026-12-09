import { type Entity, type EventEmitter, Logger, type Scene, System, SystemType, type World } from 'excalibur'
import { GameSaveStateComponent, LOCAL_PLAYER_ID, emptyPlayerRecord } from '../components/game-save-state.component.ts'
import { InventoryComponent } from '../components/inventory.component.ts'
import { PlayerComponent } from '../components/player-actor.component.ts'
import { DEFAULT_ITEM_STACK, type ItemDefinition } from '../types/data/items.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/**
 * The single writer of `players[id].bag`, `players[id].gold` and
 * `world.removedThings`.
 *
 * Folds `ITEM_PICKED_UP`, `ITEM_TAKEN` and `GOLD_CHANGE_REQUESTED` into the
 * acting player's half of the save record through the store's one
 * mutation path (`commit`), so the revision rises exactly when something
 * changed. Event-driven: nothing runs per frame and nothing is allocated
 * between events. Design: `docs/concepts/save-record.md`.
 *
 * A grant clamps at the item's `stack`, a take clamps at what the bag
 * holds, gold never goes below zero, and an id the project does not
 * declare is refused and logged once. `INVENTORY_CHANGED` / `GOLD_CHANGED`
 * carry what actually moved, never what was asked for, and are not
 * emitted for a write that changed nothing.
 */
export class InventorySystem extends System {
  public readonly systemType = SystemType.Update

  private readonly logger = Logger.getInstance()
  private readonly subscriptions = new SubscriptionScope()
  private readonly stacks = new Map<string, number>()
  private readonly refused = new Set<string>()
  private scene: Scene | null = null
  private marked = false

  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    items: readonly ItemDefinition[] = [],
    private readonly localPlayerId: string = LOCAL_PLAYER_ID,
  ) {
    super()
    for (const item of items) this.stacks.set(item.id, item.stack ?? DEFAULT_ITEM_STACK)
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene

    this.subscriptions.add(
      // The actor is spawned after the systems, so it is marked on the
      // first tile it reports rather than at initialisation.
      this.events.on(EngineEvent.PLAYER_TILE_CHANGED, () => {
        const actor = playerActor(scene)
        if (actor && !actor.has(InventoryComponent)) actor.addComponent(new InventoryComponent(this.localPlayerId))
      }),
      this.events.on(EngineEvent.ITEM_PICKED_UP, ({ itemId, qty, playerId }) => this.change(itemId, qty, playerId)),
      this.events.on(EngineEvent.ITEM_TAKEN, ({ itemId, qty, playerId }) => this.change(itemId, -qty, playerId)),
      this.events.on(EngineEvent.THING_REMOVED, ({ placementId }) => this.remove(placementId)),
      this.events.on(EngineEvent.GOLD_CHANGE_REQUESTED, ({ amount, playerId }) => this.changeGold(amount, playerId)),
    )
  }

  /** Whose bag a write without a player means: the one the local actor carries. */
  private actingPlayer(playerId: string | undefined): string {
    if (playerId !== undefined) return playerId
    const actor = this.scene ? playerActor(this.scene) : null
    return actor?.get(InventoryComponent)?.playerId ?? this.localPlayerId
  }

  private change(itemId: string, delta: number, playerId: string | undefined): void {
    const scene = this.scene
    const store = scene ? SessionState.get(scene, GameSaveStateComponent) : undefined
    if (!scene || !store || !Number.isInteger(delta) || delta === 0) return
    const stack = this.stacks.get(itemId)
    if (stack === undefined) {
      if (!this.refused.has(itemId)) {
        this.refused.add(itemId)
        this.logger.warn(`[InventorySystem] "${itemId}" is not a declared item; the bag is left alone`)
      }
      return
    }
    const owner = this.actingPlayer(playerId)
    let moved = 0
    let total = 0
    const changed = store.commit((record) => {
      record.players[owner] ??= emptyPlayerRecord()
      const mine = record.players[owner]
      const before = mine.bag[itemId] ?? 0
      total = Math.max(0, Math.min(stack, before + delta))
      moved = total - before
      if (total === 0) delete mine.bag[itemId]
      else mine.bag[itemId] = total
    })
    if (!changed) return
    SessionState.notifyMutation(scene, store)
    if (moved !== 0) this.events.emit(EngineEvent.INVENTORY_CHANGED, { playerId: owner, itemId, qty: moved, total })
  }

  private remove(placementId: string): void {
    const scene = this.scene
    const store = scene ? SessionState.get(scene, GameSaveStateComponent) : undefined
    if (!scene || !store) return
    const changed = store.commit((record) => {
      if (!record.world.removedThings.includes(placementId)) record.world.removedThings.push(placementId)
    })
    if (changed) SessionState.notifyMutation(scene, store)
  }

  private changeGold(amount: number, playerId: string | undefined): void {
    const scene = this.scene
    const store = scene ? SessionState.get(scene, GameSaveStateComponent) : undefined
    if (!scene || !store || !Number.isInteger(amount) || amount === 0) return
    const owner = this.actingPlayer(playerId)
    let moved = 0
    let total = 0
    const changed = store.commit((record) => {
      record.players[owner] ??= emptyPlayerRecord()
      const mine = record.players[owner]
      total = Math.max(0, mine.gold + amount)
      moved = total - mine.gold
      mine.gold = total
    })
    if (!changed) return
    SessionState.notifyMutation(scene, store)
    this.events.emit(EngineEvent.GOLD_CHANGED, { playerId: owner, amount: moved, total })
  }

  public dispose(): void {
    this.subscriptions.closeAll()
  }

  public onUpdate(_elapsed: number): void {
    // One look until the hero exists, so the bag is named before the first tile change.
    if (this.marked || !this.scene) return
    const actor = playerActor(this.scene)
    if (!actor) return
    this.marked = true
    if (!actor.has(InventoryComponent)) actor.addComponent(new InventoryComponent(this.localPlayerId))
  }
}

function playerActor(scene: Scene): Entity | null {
  for (const entity of scene.entities) if (entity.has(PlayerComponent)) return entity
  return null
}
