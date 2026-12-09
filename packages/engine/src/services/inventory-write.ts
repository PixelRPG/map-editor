import type { EventEmitter, Scene } from 'excalibur'
import { GameSaveStateComponent } from '../components/game-save-state.component.ts'
import { gearSlot, type ItemDefinition } from '../types/data/items.ts'
import { isSlotId, type SlotId } from '../types/data/slots.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { isRuntimeModeActive } from './runtime-mode.ts'

/**
 * The Game memory panel's writes to a player's bag, purse and gear, the
 * way {@link writeFlag} is its write to a flag.
 *
 * Each one emits the event an action emits (`give-item` / `take-item`,
 * `change-gold`, `equip` / `unequip`), so `InventorySystem` and
 * `EquipmentSystem` stay the one writer of their half of the save record
 * and every listener hears the same `INVENTORY_CHANGED`, `GOLD_CHANGED`
 * and `EQUIPMENT_CHANGED` the game itself would send. The events are
 * handled synchronously, so the record already holds the result when the
 * call returns.
 *
 * Refused (returns `false`) rather than thrown, because the caller is a UI
 * row that can be one frame behind the run: outside a run, for a player
 * the record does not know, for an item the project never declared, for a
 * negative or fractional amount and, for gear, an item the bag does not
 * hold or a slot it does not fit.
 *
 * Not `Command`s: a run's state is local, un-persisted runtime state, not
 * part of the shared document (`docs/concepts/save-record.md`).
 */

function playerOf(scene: Scene, playerId: string) {
  if (!isRuntimeModeActive(scene)) return null
  return SessionState.get(scene, GameSaveStateComponent)?.record.players[playerId] ?? null
}

function isCount(value: number): boolean {
  return Number.isInteger(value) && value >= 0
}

/** Make `playerId` hold exactly `qty` of `itemId` (0 empties the stack). */
export function writeBagItem(
  events: EventEmitter<EngineEventMap>,
  scene: Scene,
  items: readonly ItemDefinition[],
  playerId: string,
  itemId: string,
  qty: number,
): boolean {
  const player = playerOf(scene, playerId)
  if (!player || !isCount(qty) || !items.some((i) => i.id === itemId)) return false
  const delta = qty - (player.bag[itemId] ?? 0)
  if (delta > 0) events.emit(EngineEvent.ITEM_PICKED_UP, { itemId, qty: delta, playerId })
  else if (delta < 0) events.emit(EngineEvent.ITEM_TAKEN, { itemId, qty: -delta, playerId })
  return true
}

/** Make `playerId` hold exactly `amount` gold. */
export function writeGold(
  events: EventEmitter<EngineEventMap>,
  scene: Scene,
  playerId: string,
  amount: number,
): boolean {
  const player = playerOf(scene, playerId)
  if (!player || !isCount(amount)) return false
  const delta = amount - player.gold
  if (delta !== 0) events.emit(EngineEvent.GOLD_CHANGE_REQUESTED, { amount: delta, playerId })
  return true
}

/** Put `itemId` into `slot` of `playerId` (a swap if the slot is full), or empty the slot for `null`. */
export function writeEquipped(
  events: EventEmitter<EngineEventMap>,
  scene: Scene,
  items: readonly ItemDefinition[],
  playerId: string,
  slot: SlotId,
  itemId: string | null,
): boolean {
  const player = playerOf(scene, playerId)
  if (!player || !isSlotId(slot)) return false
  if (itemId === null) {
    events.emit(EngineEvent.UNEQUIP_REQUESTED, { slot, playerId })
    return true
  }
  const item = items.find((i) => i.id === itemId)
  if (!item || gearSlot(item) !== slot || (player.bag[itemId] ?? 0) < 1) return false
  events.emit(EngineEvent.EQUIP_REQUESTED, { itemId, playerId })
  return true
}
