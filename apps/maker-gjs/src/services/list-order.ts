/** In which order a long list stands. */
export enum ListOrder {
  /** As the parts of the game were made. */
  Made = 'made',
  Name = 'name',
  /** What somebody opened last comes first. */
  Used = 'used',
}

/** The lists that have an order of their own. */
export type OrderedList = 'maps' | 'people' | 'things'

/** What a person chose, and what they opened; {@link storedListMemory} keeps it on disk. */
export interface ListMemory {
  orderOf(list: OrderedList): ListOrder
  setOrder(list: OrderedList, order: ListOrder): void
  /** What was opened in this game, the last one first. */
  usedIn(list: OrderedList): readonly string[]
  use(list: OrderedList, id: string): void
}

interface Named {
  readonly id: string
  readonly name: string
}

/** `values` in `order`; those that were never opened keep their places after the others. */
export function inOrder<T extends Named>(values: readonly T[], order: ListOrder, used: readonly string[]): T[] {
  if (order === ListOrder.Name) {
    return values.toSorted((a, b) =>
      (a.name || a.id).localeCompare(b.name || b.id, undefined, { numeric: true, sensitivity: 'base' }),
    )
  }
  if (order === ListOrder.Used) {
    const place = new Map(used.map((id, i) => [id, i]))
    const placeOf = ({ id }: T) => place.get(id) ?? used.length
    return values.toSorted((a, b) => placeOf(a) - placeOf(b))
  }
  return [...values]
}
