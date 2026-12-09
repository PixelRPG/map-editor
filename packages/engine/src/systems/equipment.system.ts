import { type Entity, type EventEmitter, Logger, type Scene, System, SystemType, type World } from 'excalibur'
import { GameSaveStateComponent, LOCAL_PLAYER_ID } from '../components/game-save-state.component.ts'
import { InventoryComponent } from '../components/inventory.component.ts'
import { EquippedHandComponent } from '../components/equipped-hand.component.ts'
import { PlayerComponent } from '../components/player-actor.component.ts'
import { gearSlot, type ItemDefinition, swingOf } from '../types/data/items.ts'
import { ITEM_SLOTS, type SlotId } from '../types/data/slots.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/**
 * The single writer of `players[id].equipped`.
 *
 * The bag is what you own, a slot is what you are using. A slot names an
 * item id that must be in the same player's bag, never a copy, so this
 * system refuses an item the bag does not hold, an item without a slot
 * (or one that is not gear), a slot the item does not fit and a player
 * the record does not know. Equipping into a full slot is a swap: the old
 * item stays in the bag. Nothing moves a quantity.
 *
 * Event-driven, no per-frame work: `EQUIP_REQUESTED` / `UNEQUIP_REQUESTED`
 * (the `equip` / `unequip` actions) are the requests, `INVENTORY_CHANGED`
 * is how it hears the last copy leave a bag (the slot empties) and the
 * first copy arrive (a gear pickup into an empty matching slot equips
 * itself, once). Every change goes through the store's `commit` and ends
 * in one `EQUIPMENT_CHANGED`. Design: `docs/concepts/save-record.md`.
 *
 * It also keeps `EquippedHandComponent` on the actor whose
 * `InventoryComponent` names the player: added, replaced or removed when
 * the hand slot changes, and once on the first frame that finds the actor
 * (a loaded save or a new map has the hand filled before the first swing).
 */
export class EquipmentSystem extends System {
  public readonly systemType = SystemType.Update

  private readonly logger = Logger.getInstance()
  private readonly subscriptions = new SubscriptionScope()
  private readonly items = new Map<string, ItemDefinition>()
  private readonly refused = new Set<string>()
  private scene: Scene | null = null
  private handSynced = false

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
    this.subscriptions.add(
      this.events.on(EngineEvent.EQUIP_REQUESTED, ({ itemId, playerId }) => this.equip(itemId, playerId)),
      this.events.on(EngineEvent.UNEQUIP_REQUESTED, ({ slot, playerId }) => this.unequip(slot, playerId)),
      this.events.on(EngineEvent.EQUIPMENT_CHANGED, ({ playerId, slot }) => {
        if (slot === 'hand') this.syncHand(playerId)
      }),
      this.events.on(EngineEvent.INVENTORY_CHANGED, ({ playerId, itemId, qty, total }) => {
        if (qty < 0 && total === 0) this.release(playerId, itemId)
        else if (qty > 0 && total === qty) this.equip(itemId, playerId, true)
      }),
    )
  }

  private actingPlayer(playerId: string | undefined): string {
    if (playerId !== undefined) return playerId
    for (const entity of this.scene?.entities ?? []) {
      if (entity.has(PlayerComponent)) return entityPlayerId(entity) ?? this.localPlayerId
    }
    return this.localPlayerId
  }

  private refuse(why: string): void {
    if (this.refused.has(why)) return
    this.refused.add(why)
    this.logger.warn(`[EquipmentSystem] ${why}; nothing is held differently`)
  }

  /** `auto`: the request is a pickup equipping itself, which only ever fills an EMPTY slot and stays quiet when it cannot. */
  private equip(itemId: string, requested: string | undefined, auto = false): void {
    const store = this.scene ? SessionState.get(this.scene, GameSaveStateComponent) : undefined
    const slot = gearSlot(this.items.get(itemId))
    if (!this.scene || !store || slot === null) {
      if (!auto && this.scene && store) this.refuse(`"${itemId}" is not gear that has a slot`)
      return
    }
    const owner = this.actingPlayer(requested)
    const mine = store.record.players[owner]
    if (!mine) {
      this.refuse(`player "${owner}" is unknown`)
      return
    }
    if ((mine.bag[itemId] ?? 0) < 1) {
      this.refuse(`"${itemId}" is not in ${owner}'s bag`)
      return
    }
    if (mine.equipped[slot] === itemId) return
    if (auto && mine.equipped[slot] !== undefined) return
    const changed = store.commit((record) => {
      record.players[owner].equipped[slot] = itemId
    })
    if (!changed) return
    SessionState.notifyMutation(this.scene, store)
    this.events.emit(EngineEvent.EQUIPMENT_CHANGED, { playerId: owner, slot, itemId, ...(auto ? { auto } : {}) })
  }

  private unequip(slot: SlotId, requested: string | undefined): void {
    const owner = this.actingPlayer(requested)
    this.empty(owner, slot)
  }

  /** The last copy of `itemId` left `playerId`'s bag: every known slot that names it lets go. */
  private release(playerId: string, itemId: string): void {
    const store = this.scene ? SessionState.get(this.scene, GameSaveStateComponent) : undefined
    const mine = store?.record.players[playerId]
    if (!mine) return
    for (const slot of ITEM_SLOTS) if (mine.equipped[slot] === itemId) this.empty(playerId, slot)
  }

  private empty(owner: string, slot: SlotId): void {
    const scene = this.scene
    const store = scene ? SessionState.get(scene, GameSaveStateComponent) : undefined
    if (!scene || !store) return
    if (!store.record.players[owner]) {
      this.refuse(`player "${owner}" is unknown`)
      return
    }
    const changed = store.commit((record) => {
      delete record.players[owner].equipped[slot]
    })
    if (!changed) return
    SessionState.notifyMutation(scene, store)
    this.events.emit(EngineEvent.EQUIPMENT_CHANGED, { playerId: owner, slot, itemId: null })
  }

  /** Make the actor carrying `playerId`'s bag (any, for `null`) hold exactly what its hand slot names. */
  private syncHand(playerId: string | null): void {
    const scene = this.scene
    const store = scene ? SessionState.get(scene, GameSaveStateComponent) : undefined
    if (!scene || !store) return
    for (const entity of scene.entities) {
      const owner = entity.get(InventoryComponent)?.playerId
      if (owner === undefined || (playerId !== null && owner !== playerId)) continue
      const mine = store.record.players[owner]
      const itemId = mine?.equipped.hand
      const item = itemId === undefined ? undefined : this.items.get(itemId)
      const held = itemId !== undefined && item && gearSlot(item) === 'hand' && (mine?.bag[itemId] ?? 0) >= 1
      if (entity.has(EquippedHandComponent)) entity.removeComponent(EquippedHandComponent, true)
      if (!held) continue
      const swing = swingOf(item)
      entity.addComponent(new EquippedHandComponent(itemId, swing.reachTiles, swing.swingMs, swing.knockbackTiles))
    }
  }

  public dispose(): void {
    this.subscriptions.closeAll()
  }

  public onUpdate(_elapsed: number): void {
    // Reactive, except for one look: a loaded save names a hand item before
    // any event fires, so the first frame that finds the hero fills it.
    if (this.handSynced || !this.scene) return
    for (const entity of this.scene.entities) {
      if (!entity.has(InventoryComponent)) continue
      this.handSynced = true
      this.syncHand(null)
      return
    }
  }
}

function entityPlayerId(entity: Entity): string | undefined {
  return entity.get(InventoryComponent)?.playerId
}
