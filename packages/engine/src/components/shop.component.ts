import { Component } from 'excalibur'
import type { LocalizedText } from '../types/data/LocalizedText.ts'

/** One line of a shop's stock: an item id and an optional price of its own. */
export interface ShopStockEntry {
  itemId: string
  /** Absent = the item's own `price`. */
  price?: number
}

/**
 * What a thing sells. Pure data: `EconomySystem` reads it when the action
 * button is pressed at the thing and builds the buy/sell list from it.
 */
export class ShopComponent extends Component {
  constructor(
    public stock: ShopStockEntry[],
    public line?: LocalizedText,
  ) {
    super()
  }
}
