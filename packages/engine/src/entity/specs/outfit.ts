import { OutfitComponent } from '../../components/outfit.component.ts'
import { ITEM_SLOTS, type SlotId } from '../../types/data/index.ts'
import { N_ } from '../../utils/i18n.ts'
import type { ComponentSpec, FieldDescriptor } from '../component-spec.ts'

const LABELS: Readonly<Record<SlotId, string>> = {
  hand: N_('In the hand'),
  head: N_('On the head'),
  body: N_('Clothes'),
  charm: N_('Lucky charm'),
}

const field = (slot: SlotId): FieldDescriptor => ({
  key: slot,
  label: LABELS[slot],
  input: 'item',
  slot,
  basic: true,
})

/** Outfit — somebody who is no hero is seen with things of the game in the hand and on them. It changes no hit. */
export const outfitSpec: ComponentSpec = {
  type: 'outfit',
  system: 'inventory',
  editor: {
    label: N_('Wears and holds'),
    icon: 'avatar-default-symbolic',
    basic: true,
    about: N_('Only for the look: it makes nobody stronger, and nobody can take it away.'),
  },
  fields: ITEM_SLOTS.map(field),
  build: (data) => {
    const worn = ITEM_SLOTS.flatMap((slot) => {
      const itemId = data[slot]
      return typeof itemId === 'string' && itemId !== '' ? [[slot, itemId] as const] : []
    })
    return worn.length > 0 ? new OutfitComponent(Object.fromEntries(worn)) : null
  },
}
