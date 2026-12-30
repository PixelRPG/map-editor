import type { GameSaveRecord } from '../components/game-save-state.component.ts'
import type { EntityDefinition } from '../types/data/EntityDefinition.ts'
import type { ActionData } from '../types/data/ActionData.ts'
import {
  effectiveLanguages,
  type LocalizedText,
  type ProjectLanguages,
  resolveText,
} from '../types/data/LocalizedText.ts'
import { canConsume, gearSlot, type ItemDefinition } from '../types/data/items.ts'
import { ITEM_SLOTS, type SlotId } from '../types/data/slots.ts'
import type { SpriteRef } from '../types/MenuPage.ts'
import { MENU_WORDS } from './menu-words.ts'
import { pagedAsk } from './paged-ask.ts'

/**
 * What a bag holds and what can be done with it, shown in two places:
 * {@link bagMenu} is the question of an author's `open-bag`, {@link bagRows}
 * the page of the pause menu. The question stays a question in the text box,
 * because an author asks it in the middle of a scene, which goes on after it.
 *
 * Both make ordinary actions, so using an item rides the sequencer's frame
 * stack and no second effect vocabulary exists.
 */

const NOTHING: LocalizedText = { en: 'Nothing yet', de: 'Noch nichts' }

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

/** What of a project a bag is read with. */
export interface BagProject {
  readonly items?: readonly ItemDefinition[]
  /** The things of the project; one that is there to be picked up lends its picture to an item without one. */
  readonly library?: readonly EntityDefinition[]
  /** The default is the language of a name that is not there in the player's. */
  readonly languages?: ProjectLanguages
}

/** One item the player holds and can use. */
export interface UsableBagItem {
  item: ItemDefinition
  qty: number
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
    if (!player || !item || (player.bag[item.id] ?? 0) < 1) return { slot, itemId: null, name: NOTHING }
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

/** One thing in the bag: an item to use, gear to take up or put down, or something that is only carried. */
type BagEntry = UsableBagItem &
  ({ kind: 'use' } | { kind: 'keep' } | { kind: 'hold'; slot: SlotId } | { kind: 'release'; slot: SlotId })

const ID_PART = { use: '', hold: 'hold-', release: 'off-', keep: 'keep-' } as const

function entryId({ kind, item }: BagEntry, idPrefix: string): string {
  return `${idPrefix}-${ID_PART[kind]}${item.id}`
}

function entryLabel(entry: BagEntry, fallback: string): LocalizedText {
  const { item, qty } = entry
  const name = qty <= 1 ? item.name : suffixed(item.name, ` ×${qty}`)
  if (entry.kind === 'use' || entry.kind === 'keep') return name
  const locales = localesOf([name])
  return Object.fromEntries(
    locales.map((locale) => {
      const text = gearText(locale)
      const template = entry.kind === 'release' ? text.off : text.verb[entry.slot]
      return [locale, fillName(template, resolveText(name, locale, fallback))]
    }),
  )
}

function entryActions(entry: BagEntry, idPrefix: string): ActionData[] {
  if (entry.kind === 'keep') return []
  if (entry.kind === 'use') return useActions(entry.item, idPrefix)
  if (entry.kind === 'hold') return [{ id: `${idPrefix}-equip-${entry.item.id}`, type: 'equip', itemId: entry.item.id }]
  return [{ id: `${idPrefix}-unequip-${entry.slot}`, type: 'unequip', slot: entry.slot }]
}

function page(entries: readonly BagEntry[], idPrefix: string, prompt: LocalizedText, fallback: string): ActionData {
  return pagedAsk({
    entries,
    prompt,
    idPrefix,
    optionOf: (entry) => ({
      id: entryId(entry, idPrefix),
      label: entryLabel(entry, fallback),
      actions: entryActions(entry, idPrefix),
    }),
  })
}

/** What the player is using, as a sentence in each language; the plain title when nothing is. */
function header(rows: readonly EquippedRow[], fallback: string): LocalizedText {
  const worn = rows.filter((row) => row.itemId !== null)
  if (worn.length === 0) return MENU_WORDS.yourBag
  return Object.fromEntries(
    localesOf(worn.map((row) => row.name)).map((locale) => {
      const text = gearText(locale)
      const parts = worn.map((row) => fillName(text.using[row.slot], resolveText(row.name, locale, fallback)))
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

/** Everything in the bag in project order: gear to take up or put down, things to use, and the rest. */
function bagEntries(project: BagProject, record: Pick<GameSaveRecord, 'players'>, playerId: string): BagEntry[] {
  const { bag, equipped } = record.players[playerId] ?? { bag: {}, equipped: {} }
  const out: BagEntry[] = []
  for (const item of project.items ?? []) {
    const qty = bag[item.id] ?? 0
    if (qty < 1) continue
    const slot = gearSlot(item)
    if (slot !== null) out.push({ kind: equipped[slot] === item.id ? 'release' : 'hold', item, qty, slot })
    if (item.use !== undefined) out.push({ kind: 'use', item, qty })
    else if (slot === null) out.push({ kind: 'keep', item, qty })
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
  project: BagProject,
  record: Pick<GameSaveRecord, 'players'>,
  playerId: string,
  idPrefix = 'bag',
): ActionData[] {
  const fallback = effectiveLanguages(project.languages).default
  const entries = bagEntries(project, record, playerId).filter(({ kind }) => kind !== 'keep')
  if (entries.length === 0) return [{ id: `${idPrefix}-empty`, type: 'show-text', text: MENU_WORDS.bagEmpty }]
  return [page(entries, idPrefix, header(equippedRows(record, playerId, project), fallback), fallback)]
}

/** One line of the bag as a page. */
export interface BagRow {
  readonly id: string
  readonly label: LocalizedText
  readonly picture?: SpriteRef
  /** `use` plays the item's list, `gear` changes what is worn, `keep` is only carried. */
  readonly kind: 'use' | 'gear' | 'keep'
}

/** Everything `playerId` carries, in the words and the order of {@link bagMenu}, with what has nothing to do as well. */
export function bagRows(project: BagProject, record: Pick<GameSaveRecord, 'players'>, playerId: string): BagRow[] {
  const fallback = effectiveLanguages(project.languages).default
  return bagEntries(project, record, playerId).map((entry) => {
    const idle = entryActions(entry, 'bag').length === 0
    const kind = idle ? 'keep' : entry.kind === 'use' ? 'use' : 'gear'
    const picture = itemPicture(entry.item, project.library)
    return { id: entryId(entry, 'bag'), label: entryLabel(entry, fallback), kind, ...(picture && { picture }) }
  })
}

/** The same to be read only, so each thing is there once and by its name. */
export function bagThings(project: BagProject, record: Pick<GameSaveRecord, 'players'>, playerId: string): BagRow[] {
  const { bag } = record.players[playerId] ?? { bag: {} }
  return (project.items ?? []).flatMap((item): BagRow[] => {
    const qty = bag[item.id] ?? 0
    if (qty < 1) return []
    const entry: BagEntry = { kind: 'keep', item, qty }
    const picture = itemPicture(item, project.library)
    return [{ id: entryId(entry, 'bag'), label: entryLabel(entry, ''), kind: 'keep', ...(picture && { picture }) }]
  })
}

/** What `item` looks like: its own picture, or the one of the thing a player picks it up as. */
export function itemPicture(item: ItemDefinition, library: readonly EntityDefinition[] = []): SpriteRef | undefined {
  if (item.icon) return item.icon
  for (const { components } of library) {
    if (!components.some((part) => part.type === 'item' && part.itemId === item.id)) continue
    const visual = components.find(({ type }) => type === 'visual')
    if (visual?.spriteSetId) return { spriteSetId: String(visual.spriteSetId), spriteId: Number(visual.spriteId ?? 0) }
  }
  return undefined
}

/** What picking the row `id` of {@link bagRows} runs; nothing when the bag no longer has it. */
export function bagRowActions(
  project: BagProject,
  record: Pick<GameSaveRecord, 'players'>,
  playerId: string,
  id: string,
): ActionData[] {
  const picked = bagEntries(project, record, playerId).find((entry) => entryId(entry, 'bag') === id)
  return picked ? entryActions(picked, 'bag') : []
}

/** What `playerId` wears and holds, as one line of names; `null` for nothing. */
export function wornNames(
  project: BagProject,
  record: Pick<GameSaveRecord, 'players'>,
  playerId: string,
): LocalizedText | null {
  const names = equippedRows(record, playerId, project).flatMap(({ itemId, name }) => (itemId === null ? [] : [name]))
  if (names.length === 0) return null
  const fallback = effectiveLanguages(project.languages).default
  const line = (locale: string) => names.map((name) => resolveText(name, locale, fallback)).join(', ')
  return Object.fromEntries(localesOf(names).map((locale) => [locale, line(locale)]))
}
