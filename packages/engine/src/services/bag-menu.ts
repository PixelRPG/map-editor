import { ASK_MAX_OPTIONS, type ActionData, type AskOption } from '../types/data/ActionData.ts'
import type { LocalizedText } from '../types/data/LocalizedText.ts'
import { canConsume, type ItemDefinition } from '../types/data/items.ts'

/**
 * The bag as a question: `open-bag` runs this, and a pause button or menu
 * can call the same function. It makes ordinary actions (an `ask`, or a
 * `show-text` for an empty bag), so using an item rides the sequencer's
 * frame stack and no second effect vocabulary exists.
 */

const TEXT = {
  title: { en: 'Your bag', de: 'Dein Beutel' },
  empty: { en: 'Your bag is empty.', de: 'Dein Beutel ist leer.' },
  more: { en: 'More…', de: 'Mehr…' },
  close: { en: 'Close', de: 'Schließen' },
} as const satisfies Record<string, LocalizedText>

/** Answers of a page that lists items and leads on: one answer is spent on "More…". */
export const BAG_PAGE_SIZE = ASK_MAX_OPTIONS - 1

/** One item the player holds and can use. */
export interface UsableBagItem {
  item: ItemDefinition
  qty: number
}

/** The held items that have something to do when used, in project order. An id nobody declared is skipped. */
export function usableBagItems(
  items: readonly ItemDefinition[],
  bag: Readonly<Record<string, number>>,
): UsableBagItem[] {
  const out: UsableBagItem[] = []
  for (const item of items) {
    const qty = bag[item.id] ?? 0
    if (qty > 0 && item.use !== undefined) out.push({ item, qty })
  }
  return out
}

/**
 * What picking `item` runs: its own list, then one `take-item` when it is
 * used up. The take goes through `InventorySystem` like any other, and a
 * key never gets one ({@link canConsume}).
 */
export function useActions(item: ItemDefinition, idPrefix = 'bag'): ActionData[] {
  const use = item.use
  if (!use) return []
  const list = [...use.actions]
  if (use.consumed === true && canConsume(item)) {
    list.push({ id: `${idPrefix}-take-${item.id}`, type: 'take-item', itemId: item.id, qty: 1 })
  }
  return list
}

function labelOf({ item, qty }: UsableBagItem): LocalizedText {
  if (qty <= 1) return item.name
  const suffix = ` ×${qty}`
  if (typeof item.name === 'string') return `${item.name}${suffix}`
  return Object.fromEntries(Object.entries(item.name).map(([locale, text]) => [locale, `${text}${suffix}`]))
}

function page(entries: readonly UsableBagItem[], n: number, idPrefix: string): ActionData {
  const last = entries.length <= ASK_MAX_OPTIONS
  const shown = last ? entries : entries.slice(0, BAG_PAGE_SIZE)
  const options: AskOption[] = shown.map((entry) => ({
    id: `${idPrefix}-${entry.item.id}`,
    label: labelOf(entry),
    actions: useActions(entry.item, idPrefix),
  }))
  let cancelOptionId: string | undefined
  if (!last) {
    options.push({
      id: `${idPrefix}-more-${n}`,
      label: TEXT.more,
      actions: [page(entries.slice(BAG_PAGE_SIZE), n + 1, idPrefix)],
    })
  } else if (options.length < ASK_MAX_OPTIONS) {
    cancelOptionId = `${idPrefix}-close-${n}`
    options.push({ id: cancelOptionId, label: TEXT.close, actions: [] })
  }
  return {
    id: `${idPrefix}-ask-${n}`,
    type: 'ask',
    prompt: TEXT.title,
    options,
    ...(cancelOptionId !== undefined ? { cancelOptionId } : {}),
  }
}

/**
 * The actions that show a player's usable items. More than four paginate:
 * three items and "More…", the last page holds the rest. An empty bag
 * gets a friendly line instead of an empty question.
 */
export function bagMenu(
  items: readonly ItemDefinition[],
  bag: Readonly<Record<string, number>>,
  idPrefix = 'bag',
): ActionData[] {
  const usable = usableBagItems(items, bag)
  if (usable.length === 0) return [{ id: `${idPrefix}-empty`, type: 'show-text', text: TEXT.empty }]
  return [page(usable, 0, idPrefix)]
}
