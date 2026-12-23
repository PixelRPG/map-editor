import { innSpec } from '../../entity/specs/inn.ts'
import { shopSpec } from '../../entity/specs/shop.ts'
import { EconomySystem, GOLD_SLOT } from '../../systems/economy.system.ts'
import type { GameSystemSpec } from '../game-system-spec.ts'
import { N_ } from '../../utils/i18n.ts'

/**
 * `economy` — buying, selling and resting.
 *
 * A thing with a `shop` sells its stock (and buys the player's non-key
 * items at half price); a thing with an `inn` heals the player for gold.
 * Both are opened with the action button, so the thing also needs a
 * `trigger` set to it. Reads `inventory`'s bag and purse and writes to them
 * only through `InventorySystem`'s events, so the single-writer rule holds.
 */
export const economyGameSystem: GameSystemSpec = {
  id: 'economy',
  editor: {
    label: N_('Shops and inns'),
    kidLabel: N_('Buying, selling and resting'),
    icon: 'starred-symbolic',
  },
  requires: ['inventory'],
  components: [shopSpec, innSpec],
  templates: [
    {
      id: 'shop',
      label: N_('Shop'),
      icon: 'starred-symbolic',
      description: N_('Sells things for gold when the player presses the action button.'),
      components: [
        { type: 'visual', spriteSetId: '', spriteId: 0 },
        { type: 'shop', stock: [] },
        { type: 'trigger', on: 'action-button' },
        { type: 'collision' },
      ],
    },
    {
      id: 'inn',
      label: N_('Inn'),
      icon: 'go-home-symbolic',
      description: N_('Heals the player for gold when the player presses the action button.'),
      components: [
        { type: 'visual', spriteSetId: '', spriteId: 0 },
        { type: 'inn', price: 5 },
        { type: 'trigger', on: 'action-button' },
        { type: 'collision' },
      ],
    },
  ],
  hud: [{ id: GOLD_SLOT, kind: 'counter', icon: 'coin', anchor: 'top-right', order: 0 }],
  runtime: (ctx) => [new EconomySystem(ctx.events, ctx.items ?? [], ctx.localPlayerId)],
}
