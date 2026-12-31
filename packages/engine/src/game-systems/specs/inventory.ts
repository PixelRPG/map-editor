import { itemSpec } from '../../entity/specs/item.ts'
import { outfitSpec } from '../../entity/specs/outfit.ts'
import { DroppedLookSystem } from '../../systems/dropped-look.system.ts'
import { EquipmentSystem } from '../../systems/equipment.system.ts'
import { GAIN_SLOT, GainNewsSystem } from '../../systems/gain-news.system.ts'
import { GearLookSystem } from '../../systems/gear-look.system.ts'
import { InventorySystem } from '../../systems/inventory.system.ts'
import { ItemPickupSystem } from '../../systems/item-pickup.system.ts'
import type { GameSystemSpec } from '../game-system-spec.ts'
import { gearPictures, iconOf } from '../gear-picture.ts'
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
 * `InventorySystem` is its single writer and `PlayerComponent` on a hero
 * names whose bag it is. `GainNewsSystem` tells the player what came into it.
 * `EquipmentSystem` is the single writer of `players[id].equipped`: what
 * a player holds or wears is a slot naming an id from that player's bag.
 * `GearLookSystem` shows what is held and worn, by heroes and by whoever has an `outfit`, `DroppedLookSystem` what was left behind.
 */
export const inventoryGameSystem: GameSystemSpec = {
  id: 'inventory',
  editor: {
    label: N_('Inventory'),
    kidLabel: N_('Picking things up'),
    icon: 'package-x-generic-symbolic',
    base: true,
  },
  components: [itemSpec, outfitSpec],
  reads: { actions: ['give-item', 'take-item', 'change-gold', 'equip', 'unequip', 'open-bag'] },
  pausePages: ['bag'],
  // Under the line about tasks, for what one got often comes with something done.
  hud: [{ id: GAIN_SLOT, kind: 'line', news: true, anchor: 'top', order: 11 }],
  runtime: (ctx) => [
    new ItemPickupSystem(ctx.events, ctx.items),
    new InventorySystem(ctx.events, ctx.items, ctx.localPlayerId),
    new EquipmentSystem(ctx.events, ctx.items, ctx.localPlayerId),
    new GearLookSystem(gearPictures(ctx), ctx.mapResource),
    new DroppedLookSystem(iconOf(ctx)),
    new GainNewsSystem(ctx.events, ctx.items, ctx.languages, ctx.locale, ctx.localPlayerId),
  ],
}
