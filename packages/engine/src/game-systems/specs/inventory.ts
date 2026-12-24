import { itemSpec } from '../../entity/specs/item.ts'
import { EquipmentSystem } from '../../systems/equipment.system.ts'
import { InventorySystem } from '../../systems/inventory.system.ts'
import { ItemPickupSystem } from '../../systems/item-pickup.system.ts'
import type { GameSystemSpec } from '../game-system-spec.ts'
import { N_ } from '../../utils/i18n.ts'

/**
 * `inventory` — things the player can pick up.
 *
 * Base (no switch): the `item` component and its pickup system already
 * ship and already work, and every other system that wants a bag
 * (combat, the economy, turn-based encounters) wants this one, not a
 * copy of it. Moving `item` out of `core` and under a named owner is what
 * makes that reuse a `requires` line later instead of a merge.
 *
 * The bag lives in the save record (`players[id].bag` / `.gold`);
 * `InventorySystem` is its single writer and `InventoryComponent` on the
 * player actor names whose bag it is. `ITEM_PICKED_UP` keeps its toast.
 * `EquipmentSystem` is the single writer of `players[id].equipped`: what
 * a player holds or wears is a slot naming an id from that player's bag.
 */
export const inventoryGameSystem: GameSystemSpec = {
  id: 'inventory',
  editor: {
    label: N_('Inventory'),
    kidLabel: N_('Picking things up'),
    icon: 'package-x-generic-symbolic',
    base: true,
  },
  components: [itemSpec],
  reads: { actions: ['give-item', 'take-item', 'change-gold', 'equip', 'unequip', 'open-bag'] },
  pausePages: ['bag'],
  runtime: (ctx) => [
    new ItemPickupSystem(ctx.events, ctx.items),
    new InventorySystem(ctx.events, ctx.items, ctx.localPlayerId),
    new EquipmentSystem(ctx.events, ctx.items, ctx.localPlayerId),
  ],
}
