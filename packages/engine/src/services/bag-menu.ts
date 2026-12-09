import type { GameSaveRecord } from '../components/game-save-state.component.ts'
import { ASK_MAX_OPTIONS, type ActionData, type AskOption } from '../types/data/ActionData.ts'
import { type LocalizedText, resolveText } from '../types/data/LocalizedText.ts'
import { canConsume, gearSlot, type ItemDefinition } from '../types/data/items.ts'
import { ITEM_SLOTS, type SlotId } from '../types/data/slots.ts'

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
  nothing: { en: 'Nothing yet', de: 'Noch nichts' },
} as const satisfies Record<string, LocalizedText>

/** What a gear answer says, per slot, and what the header says about each slot in use. `{name}` is the item's name. */
const GEAR_TEXT = {
  en: {
    verb: { hand: 'Hold {name}', body: 'Wear {name}', charm: 'Put on {name}' },
    off: 'Take off {name}',
    using: { hand: 'holding the {name}', body: 'wearing the {name}', charm: 'carrying the {name}' },
    header: 'You are {list}',
  },
  de: {
    verb: { hand: '{name} in die Hand nehmen', body: '{name} anziehen', charm: '{name} umlegen' },
    off: '{name} ablegen',
    using: { hand: 'In der Hand: {name}', body: 'Am Körper: {name}', charm: 'Als Glücksbringer: {name}' },
    header: '{list}',
  },
} as const

/** A language whose gear sentences are written; every other one reads the English ones. */
function gearText(locale: string): (typeof GEAR_TEXT)[keyof typeof GEAR_TEXT] {
  return locale.split('-')[0] === 'de' ? GEAR_TEXT.de : GEAR_TEXT.en
}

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

/** One slot of a player and what sits in it; `itemId` is `null` when it is empty. */
export interface EquippedRow {
  slot: SlotId
  itemId: string | null
  /** The item's name, or "Nothing yet". */
  name: LocalizedText
}

/**
 * One row per slot for `playerId`, in `ITEM_SLOTS` order. A slot that names
 * an item the bag no longer holds, or one nobody declared, reads as empty:
 * the record can lag behind the bag for a frame, and a panel must not show
 * something the player cannot use.
 */
export function equippedRows(
  record: Pick<GameSaveRecord, 'players'>,
  playerId: string,
  project: { items?: readonly ItemDefinition[] },
): EquippedRow[] {
  const player = record.players[playerId]
  const items = project.items ?? []
  return ITEM_SLOTS.map((slot) => {
    const id = player?.equipped[slot]
    const item = id === undefined ? undefined : items.find((i) => i.id === id)
    if (!player || !item || (player.bag[item.id] ?? 0) < 1) return { slot, itemId: null, name: TEXT.nothing }
    return { slot, itemId: item.id, name: item.name }
  })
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

function suffixed(name: LocalizedText, suffix: string): LocalizedText {
  if (typeof name === 'string') return `${name}${suffix}`
  return Object.fromEntries(Object.entries(name).map(([locale, text]) => [locale, `${text}${suffix}`]))
}

/** The locales a text built from `names` has to spell out: the written ones and each name's own. */
function localesOf(names: readonly LocalizedText[]): string[] {
  const out = new Set(['en', 'de'])
  for (const name of names) if (typeof name === 'object') for (const locale of Object.keys(name)) out.add(locale)
  return [...out]
}

function fillName(template: string, name: string): string {
  return template.replace('{name}', name)
}

/** One answer of the bag: an item to use, or gear to take up or put down. */
type BagEntry =
  | { kind: 'use'; entry: UsableBagItem }
  | { kind: 'hold'; item: ItemDefinition; slot: SlotId }
  | { kind: 'release'; item: ItemDefinition; slot: SlotId }

function entryId(entry: BagEntry, idPrefix: string): string {
  if (entry.kind === 'use') return `${idPrefix}-${entry.entry.item.id}`
  return `${idPrefix}-${entry.kind === 'hold' ? 'hold' : 'off'}-${entry.item.id}`
}

function entryLabel(entry: BagEntry): LocalizedText {
  if (entry.kind === 'use') {
    const { item, qty } = entry.entry
    return qty <= 1 ? item.name : suffixed(item.name, ` ×${qty}`)
  }
  const name = entry.item.name
  const locales = localesOf([name])
  return Object.fromEntries(
    locales.map((locale) => {
      const text = gearText(locale)
      const template = entry.kind === 'release' ? text.off : text.verb[entry.slot]
      return [locale, fillName(template, resolveText(name, locale, 'en'))]
    }),
  )
}

function entryActions(entry: BagEntry, idPrefix: string): ActionData[] {
  if (entry.kind === 'use') return useActions(entry.entry.item, idPrefix)
  if (entry.kind === 'hold') return [{ id: `${idPrefix}-equip-${entry.item.id}`, type: 'equip', itemId: entry.item.id }]
  return [{ id: `${idPrefix}-unequip-${entry.slot}`, type: 'unequip', slot: entry.slot }]
}

function page(entries: readonly BagEntry[], n: number, idPrefix: string, prompt: LocalizedText): ActionData {
  const last = entries.length <= ASK_MAX_OPTIONS
  const shown = last ? entries : entries.slice(0, BAG_PAGE_SIZE)
  const options: AskOption[] = shown.map((entry) => ({
    id: entryId(entry, idPrefix),
    label: entryLabel(entry),
    actions: entryActions(entry, idPrefix),
  }))
  let cancelOptionId: string | undefined
  if (!last) {
    options.push({
      id: `${idPrefix}-more-${n}`,
      label: TEXT.more,
      actions: [page(entries.slice(BAG_PAGE_SIZE), n + 1, idPrefix, prompt)],
    })
  } else if (options.length < ASK_MAX_OPTIONS) {
    cancelOptionId = `${idPrefix}-close-${n}`
    options.push({ id: cancelOptionId, label: TEXT.close, actions: [] })
  }
  return {
    id: `${idPrefix}-ask-${n}`,
    type: 'ask',
    prompt,
    options,
    ...(cancelOptionId !== undefined ? { cancelOptionId } : {}),
  }
}

/** What the player is using, as a sentence in each language; the plain title when nothing is. */
function header(rows: readonly EquippedRow[]): LocalizedText {
  const worn = rows.filter((row) => row.itemId !== null)
  if (worn.length === 0) return TEXT.title
  return Object.fromEntries(
    localesOf(worn.map((row) => row.name)).map((locale) => {
      const text = gearText(locale)
      const parts = worn.map((row) => fillName(text.using[row.slot], resolveText(row.name, locale, 'en')))
      const list =
        locale.split('-')[0] === 'de'
          ? parts.join(', ')
          : parts.length > 1
            ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`
            : parts[0]
      return [locale, text.header.replace('{list}', list)]
    }),
  )
}

/** Gear first-come in project order: take up what the bag holds, put down what is in use. Usable items follow as ever. */
function bagEntries(
  items: readonly ItemDefinition[],
  bag: Readonly<Record<string, number>>,
  equipped: Readonly<Partial<Record<SlotId, string>>>,
): BagEntry[] {
  const out: BagEntry[] = []
  for (const item of items) {
    const qty = bag[item.id] ?? 0
    if (qty < 1) continue
    const slot = gearSlot(item)
    if (slot !== null) out.push({ kind: equipped[slot] === item.id ? 'release' : 'hold', item, slot })
    if (item.use !== undefined) out.push({ kind: 'use', entry: { item, qty } })
  }
  return out
}

/**
 * The actions that show a player's bag: one question whose header names
 * what is in use ("Your bag" when nothing is). Gear answers are verbs for its slot (Hold, Wear, Put
 * on, and Take off for what is already in use) and go through the `equip`
 * / `unequip` actions, so `EquipmentSystem` stays the one writer; a usable
 * item keeps its name as the answer. More than four paginate: three
 * answers and "More…", the last page holds the rest. A bag with nothing to
 * do gets a friendly line instead of an empty question.
 */
export function bagMenu(
  project: { items?: readonly ItemDefinition[] },
  record: Pick<GameSaveRecord, 'players'>,
  playerId: string,
  idPrefix = 'bag',
): ActionData[] {
  const player = record.players[playerId]
  const entries = bagEntries(project.items ?? [], player?.bag ?? {}, player?.equipped ?? {})
  if (entries.length === 0) return [{ id: `${idPrefix}-empty`, type: 'show-text', text: TEXT.empty }]
  return [page(entries, 0, idPrefix, header(equippedRows(record, playerId, project)))]
}
