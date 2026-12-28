import { ShopComponent, type ShopStockEntry } from '../../components/shop.component.ts'
import type { ComponentData } from '../../types/data/index.ts'
import type { LocalizedText } from '../../types/data/LocalizedText.ts'
import type { ComponentSpec } from '../component-spec.ts'
import { N_ } from '../../utils/i18n.ts'

interface ShopData extends ComponentData {
  type: 'shop'
  stock: ShopStockEntry[]
  line?: LocalizedText
}

/**
 * Shop — what a thing sells. A line without a `price` charges the item's own;
 * a line whose item has neither is skipped with a load warning
 * (`EconomySystem`), so one forgotten price never blocks a project. So is a
 * line with an empty `itemId`: it is there, and its item is still to be chosen.
 * `line` is what the shopkeeper says first; absent or empty = "Welcome!".
 */
export const shopSpec: ComponentSpec = {
  type: 'shop',
  system: 'economy',
  editor: { label: N_('Shop'), icon: 'starred-symbolic', markerColor: '#ffaa33', basic: true },
  needs: [{ type: 'trigger', on: 'action-button' }],
  fields: [
    { key: 'stock', label: N_('For sale'), input: 'json', basic: true, default: [] },
    { key: 'line', label: N_('Greeting'), input: 'localized-text', basic: true },
  ],
  validate: (data) => {
    const stock = (data as { stock?: unknown }).stock
    if (!Array.isArray(stock)) return ['stock must be a list']
    const errors: string[] = []
    stock.forEach((line, i) => {
      const l = line as { itemId?: unknown; price?: unknown } | null
      if (l == null || typeof l !== 'object' || typeof l.itemId !== 'string')
        errors.push(`stock line ${i} needs an item`)
      else if (l.price !== undefined && !(typeof l.price === 'number' && Number.isInteger(l.price) && l.price >= 0))
        errors.push(`stock line ${i}: price must be a whole number, 0 or more`)
    })
    return errors
  },
  build: (data) =>
    new ShopComponent(
      ((data as ShopData).stock ?? []).map((l) => ({ ...l })),
      (data as ShopData).line,
    ),
}
