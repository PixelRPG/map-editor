import { type EventEmitter, Logger, type Scene, System, SystemType, type World } from 'excalibur'
import { heroesIn } from '../services/heroes.ts'
import { looksOn } from '../services/looks-on.ts'
import { PlayerComponent } from '../components/player-actor.component.ts'
import { GameSaveStateComponent, LOCAL_PLAYER_ID } from '../components/game-save-state.component.ts'
import { EquippedHandComponent } from '../components/equipped-hand.component.ts'
import { WornGearComponent } from '../components/worn-gear.component.ts'
import type { PlayerRecord } from '../format/save-record.ts'
import { gearSlot, type ItemDefinition, itemIn, swingOf } from '../types/data/items.ts'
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
 * It also keeps `EquippedHandComponent` and `WornGearComponent` on the hero of each player: added,
 * replaced or removed when a slot changes, and once on the first frame that finds the hero
 * (a loaded save or a new map has the hand filled before the first swing).
 */
export class EquipmentSystem extends System {
  public readonly systemType = SystemType.Update
  /** Puts the thing into the hand and on the head; what is worn changes only where the run is led. */
  public readonly kind = 'shows'

  private readonly logger = Logger.getInstance()
  private readonly subscriptions = new SubscriptionScope()
  private readonly refused = new Set<string>()
  private scene: Scene | null = null
  /** A hero has come whose slots were not looked at yet. */
  private hasNewHero = true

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
    const { entityAdded$ } = world.queryManager.createQuery([PlayerComponent])
    const onHero = () => {
      this.hasNewHero = true
    }
    entityAdded$.subscribe(onHero)
    this.subscriptions.add(
      () => entityAdded$.unsubscribe(onHero),
      this.events.on(EngineEvent.EQUIP_REQUESTED, ({ itemId, playerId }) => this.equip(itemId, playerId)),
      this.events.on(EngineEvent.UNEQUIP_REQUESTED, ({ slot, playerId }) => this.unequip(slot, playerId)),
      this.events.on(EngineEvent.EQUIPMENT_CHANGED, ({ playerId }) => this.syncHero(playerId)),
      this.events.on(EngineEvent.ITEMS_RENEWED, () => this.syncHero(null)),
      this.events.on(EngineEvent.INVENTORY_CHANGED, ({ playerId, itemId, qty, total, handed }) => {
        if (qty < 0 && total === 0) this.release(playerId, itemId)
        // Whoever gets their things back uses what they used before, which `LeftThingsSystem` asks for.
        else if (handed !== 'back' && qty > 0 && total === qty) this.equip(itemId, playerId, true)
      }),
    )
  }

  private refuse(why: string): void {
    if (this.refused.has(why)) return
    this.refused.add(why)
    this.logger.warn(`[EquipmentSystem] ${why}; nothing is held differently`)
  }

  /** `auto`: the request is a pickup equipping itself, which only ever fills an EMPTY slot and stays quiet when it cannot. */
  private equip(itemId: string, requested: string | undefined, auto = false): void {
    const store = this.scene ? SessionState.get(this.scene, GameSaveStateComponent) : undefined
    const slot = gearSlot(itemIn(this.items, itemId))
    if (this.scene && looksOn(this.scene)) return
    if (!this.scene || !store || slot === null) {
      if (!auto && this.scene && store) this.refuse(`"${itemId}" is not gear that has a slot`)
      return
    }
    const owner = requested ?? this.localPlayerId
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
    this.empty(requested ?? this.localPlayerId, slot)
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
    if (!scene || !store || looksOn(scene)) return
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

  /** Make the hero of `playerId` (every hero, for `null`) hold and wear exactly what their slots name. */
  private syncHero(playerId: string | null): void {
    const scene = this.scene
    const store = scene ? SessionState.get(scene, GameSaveStateComponent) : undefined
    if (!scene || !store) return
    for (const entity of heroesIn(scene)) {
      const owner = entity.get(PlayerComponent)?.playerId
      if (owner === undefined || (playerId !== null && owner !== playerId)) continue
      if (entity.has(EquippedHandComponent)) entity.removeComponent(EquippedHandComponent, true)
      if (entity.has(WornGearComponent)) entity.removeComponent(WornGearComponent, true)
      const { hand, ...worn } = this.inUse(store.record.players[owner])
      if (hand) {
        const { reachTiles, swingMs, knockbackTiles } = swingOf(itemIn(this.items, hand))
        entity.addComponent(new EquippedHandComponent(hand, reachTiles, swingMs, knockbackTiles))
      }
      if (Object.keys(worn).length > 0) entity.addComponent(new WornGearComponent(worn))
    }
  }

  /** What each slot names, as far as it is in the bag and belongs there. */
  private inUse(player: Pick<PlayerRecord, 'bag' | 'equipped'> | undefined): Partial<Record<SlotId, string>> {
    const used = ITEM_SLOTS.flatMap((slot) => {
      const itemId = player?.equipped[slot]
      if (itemId === undefined || gearSlot(itemIn(this.items, itemId)) !== slot) return []
      return (player?.bag[itemId] ?? 0) >= 1 ? [[slot, itemId] as const] : []
    })
    return Object.fromEntries(used)
  }

  public dispose(): void {
    this.subscriptions.closeAll()
  }

  public onUpdate(_elapsed: number): void {
    // Reactive, except for one look: a loaded save names a hand item before
    // any event fires, so the first frame that finds a hero fills it.
    if (!this.hasNewHero || !this.scene || heroesIn(this.scene).length === 0) return
    this.hasNewHero = false
    this.syncHero(null)
  }
}
