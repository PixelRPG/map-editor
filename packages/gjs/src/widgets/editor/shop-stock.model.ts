import type { ComponentData, ShopStockEntry } from '@pixelrpg/engine'

// Pure reducers behind the shop's stock list: GTK-free so each edit
// (add / pick / price / move / remove) is unit-testable. Every function
// returns a new list and never touches its input, so the previous list IS
// the undo step.

/** The stock a shop component carries; anything that is not a list is empty. */
export function stockOf(data: ComponentData): ShopStockEntry[] {
  const raw = (data as { stock?: unknown }).stock
  if (!Array.isArray(raw)) return []
  return raw
    .filter((line): line is ShopStockEntry => line !== null && typeof line === 'object')
    .map((line) => ({ ...line, itemId: typeof line.itemId === 'string' ? line.itemId : '' }))
}

/** Append a line with no item yet; the game skips it until one is picked. */
export function addStockLine(stock: readonly ShopStockEntry[]): ShopStockEntry[] {
  return [...stock, { itemId: '' }]
}

export function removeStockLine(stock: readonly ShopStockEntry[], index: number): ShopStockEntry[] {
  return stock.filter((_line, i) => i !== index)
}

/** Move the line at `from` so it ends up at `to` (clamped); a no-op copy when out of range. */
export function moveStockLine(stock: readonly ShopStockEntry[], from: number, to: number): ShopStockEntry[] {
  const next = stock.slice()
  if (from < 0 || from >= next.length) return next
  const [line] = next.splice(from, 1)
  next.splice(Math.max(0, Math.min(to, next.length)), 0, line)
  return next
}

/** Swap the item of line `index`, keeping its price. */
export function setStockItem(stock: readonly ShopStockEntry[], index: number, itemId: string): ShopStockEntry[] {
  return stock.map((line, i) => (i === index ? { ...line, itemId } : line))
}

/**
 * Set the price of line `index`. 0 (or anything that is not a whole
 * number above 0) removes the key: the shop then charges the item's own
 * price, which is what an empty price row means.
 */
export function setStockPrice(stock: readonly ShopStockEntry[], index: number, price: number): ShopStockEntry[] {
  return stock.map((line, i) => {
    if (i !== index) return line
    const { price: _dropped, ...rest } = line
    return Number.isInteger(price) && price > 0 ? { ...rest, price } : rest
  })
}

/** The price a spin row shows: the line's own, or 0 for "use the item's price". */
export function stockPriceShown(line: ShopStockEntry): number {
  return typeof line.price === 'number' && line.price > 0 ? line.price : 0
}

/** A shop of the game, for another one that wants to sell the same. */
export interface ShopChoice {
  /** The thing that sells it. */
  readonly of: string
  readonly name: string
  /** The map it is on, for one that sells something of its own there. */
  readonly mapName?: string
  readonly stock: readonly ShopStockEntry[]
}

/** The lines of another shop whose items `stock` lacks, each item once. `isKnown` leaves out deleted items. */
export function goodsToTake(
  stock: readonly ShopStockEntry[],
  other: readonly ShopStockEntry[],
  isKnown: (itemId: string) => boolean,
): ShopStockEntry[] {
  const sold = new Set(stock.map(({ itemId }) => itemId))
  return other
    .filter(({ itemId }) => itemId !== '' && isKnown(itemId) && !sold.has(itemId) && sold.add(itemId))
    .map((line) => ({ ...line }))
}

const sameLine = (a: ShopStockEntry) => (b: ShopStockEntry) => a.itemId === b.itemId && a.price === b.price

/** Whether one of the `taken` lines is still there as it was taken. */
export function hasGoods(stock: readonly ShopStockEntry[], taken: readonly ShopStockEntry[]): boolean {
  return taken.some((line) => stock.some(sameLine(line)))
}

/** Without the `taken` lines. One with another price by now is somebody's own and stays. */
export function withoutGoods(stock: readonly ShopStockEntry[], taken: readonly ShopStockEntry[]): ShopStockEntry[] {
  return stock.filter((line) => !taken.some(sameLine(line)))
}
