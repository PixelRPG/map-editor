import { ItemComponent } from '../../components/index.ts'
import type { ComponentData } from '../../types/data/index.ts'
import type { ComponentSpec } from '../component-spec.ts'
import { N_ } from '../../utils/i18n.ts'

/** Item — pickup granting an inventory item (mirrors `ItemProperties`). */
interface ItemData extends ComponentData {
  type: 'item'
  itemId: string
  qty?: number
  pickupSound?: string
}

export const itemSpec: ComponentSpec = {
  type: 'item',
  system: 'inventory',
  editor: { label: N_('Item pickup'), icon: 'package-x-generic-symbolic', markerColor: '#ffcc33', basic: true },
  needs: [{ type: 'trigger', on: 'walk-onto' }],
  fields: [
    { key: 'itemId', label: N_('Item'), input: 'item', required: true, basic: true },
    { key: 'qty', label: N_('Quantity'), input: 'int', unit: 'count', basic: true, default: 1, min: 1 },
    { key: 'pickupSound', label: N_('Pickup sound'), input: 'sound' },
  ],
  build: (data) => {
    const d = data as ItemData
    return new ItemComponent(d.itemId, d.qty ?? 1, d.pickupSound)
  },
}
