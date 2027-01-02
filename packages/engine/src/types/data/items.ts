import { type ActionData, isActionData } from './ActionData.ts'
import { isLocalizedText, type LocalizedText } from './LocalizedText.ts'
import { isSlotId, type SlotId } from './slots.ts'
import { isStableId, stableIdFromName, unusedId } from './stable-id.ts'
import { validRecords } from './valid-records.ts'

/**
 * What an item is for. `thing` is carried and used up or kept, `key`
 * opens something and is never sold or dropped, `gear` is worn or held.
 * Later steps give each kind its reader; the kind is stored now so an
 * author can sort the list.
 */
export const ITEM_KINDS = ['thing', 'key', 'gear'] as const
export type ItemKind = (typeof ITEM_KINDS)[number]

/** How many of one item a bag holds when the definition does not say. */
export const DEFAULT_ITEM_STACK = 99

/**
 * One kind of item the game knows, as project data. A `give-item` action,
 * an `item` component, a hostile's drop and a `has-item` condition name an
 * item by its `id`, so renaming it never breaks a chest.
 *
 * `slot` and `modifiers` are honoured for `kind: 'gear'` only: another
 * kind that carries them validates with a warning ({@link itemWarning})
 * and stays inert, the dormant pattern.
 */
export interface ItemDefinition {
  /** Stable id (the key for references, edits and sync). Unique within the project. */
  id: string
  /** What the player reads. */
  name: LocalizedText
  /** Author-facing remark; never shown in the game. */
  note?: string
  kind: ItemKind
  /** The picture; absent = the game draws a placeholder. */
  icon?: { spriteSetId: string; spriteId: number }
  /** What a shop charges; absent = not for sale. */
  price?: number
  /** The most of it one bag holds; absent = {@link DEFAULT_ITEM_STACK}. */
  stack?: number
  /**
   * What happens when the player uses it from the bag: the list runs like
   * an `ask` answer does, and `consumed` takes one from the bag after it
   * ends. A key is never consumed, whatever this says ({@link canConsume}).
   */
  use?: ItemUse
  /** Where gear is held or worn; read by `EquipmentSystem`. */
  slot?: SlotId
  /** What holding the gear adds to the holder's numbers; read by `StatsSystem`. */
  modifiers?: ItemModifiers
  /**
   * How a hand item swings; absent = `steady`. Honoured for `slot: 'hand'`
   * gear only. Typed as text so an id a newer build wrote survives a round trip.
   */
  swing?: SwingId | string
  /** How gear is seen on whoever holds or wears it; absent = it is seen. */
  look?: ItemLook
  /**
   * Only in the project of a run that goes on: it was deleted there. Whoever has one keeps it, with its name
   * and its picture, until they use it or give it away, and nobody gets another one. In the file of a game, and
   * in an edit of two who build together, it is an error ({@link itemError}).
   */
  isGone?: boolean
}

/** How gear is seen on a figure. */
export interface ItemLook {
  /** It is not seen, at rest and in a swing: a letter in the hand is no sword. */
  isHidden?: boolean
  /** Pictures of it on somebody, for the figures it was drawn for. Without one, clothes are not seen, and a hat is its icon. */
  sheets?: readonly WornSheet[]
}

/** Gear drawn for one figure: a sheet laid out like that figure's own, which is drawn over it. */
export interface WornSheet {
  /** The id of the figure's own sheet: whoever wears that sheet has these on. */
  figure: string
  /** The sheet with the gear. */
  spriteSetId: string
}

/** The sheet that shows `item` on whoever looks like the sheet `figure`; nothing where none was drawn for it. */
export function wornSheetOf(item: Pick<ItemDefinition, 'look'>, figure: string): string | undefined {
  return item.look?.sheets?.find((sheet) => sheet.figure === figure)?.spriteSetId
}

const isWornSheet = (value: unknown): value is WornSheet => {
  const { figure, spriteSetId } = (value ?? {}) as Partial<Record<keyof WornSheet, unknown>>
  return typeof figure === 'string' && figure !== '' && typeof spriteSetId === 'string' && spriteSetId !== ''
}

/** The item `itemId` of `items`. Asked anew each time: in a run that goes on it may be another one by then. */
export function itemIn(items: readonly ItemDefinition[], itemId: string): ItemDefinition | undefined {
  return items.find(({ id }) => id === itemId)
}

/** How many of the item `itemId` a bag holds; nothing for one the project does not know. */
export function stackIn(items: readonly ItemDefinition[], itemId: string): number | undefined {
  const item = itemIn(items, itemId)
  return item && (item.stack ?? DEFAULT_ITEM_STACK)
}

/** The swings a hand item can have. Pinned like `ITEM_SLOTS`: an id a newer build adds stays in the data and resolves to steady. */
export const ITEM_SWINGS = ['quick', 'steady', 'long'] as const
export type SwingId = (typeof ITEM_SWINGS)[number]

/** What one swing is: how far it reaches, how long it takes, how hard it pushes. */
export interface SwingPreset {
  reachTiles: number
  swingMs: number
  knockbackTiles: number
}

/** `steady` is what an authored `weapon` defaults to. */
export const SWING_PRESETS: Readonly<Record<SwingId, SwingPreset>> = {
  quick: { reachTiles: 1, swingMs: 150, knockbackTiles: 0.3 },
  steady: { reachTiles: 1, swingMs: 250, knockbackTiles: 0.5 },
  long: { reachTiles: 2, swingMs: 400, knockbackTiles: 0.6 },
}

export function isSwingId(value: unknown): value is SwingId {
  return typeof value === 'string' && (ITEM_SWINGS as readonly string[]).includes(value)
}

/** The swing an item gives: its own preset when it is hand gear that names a known one, else `steady`. Total. */
export function swingOf(item: Pick<ItemDefinition, 'kind' | 'slot' | 'swing'> | undefined | null): SwingPreset {
  if (!item || gearSlot(item) !== 'hand' || !isSwingId(item.swing)) return SWING_PRESETS.steady
  return SWING_PRESETS[item.swing]
}

/** What a piece of gear adds while it sits in a slot. A negative number takes away. */
export interface ItemModifiers {
  attack?: number
  defense?: number
  maxHp?: number
}

/** The keys of {@link ItemModifiers}, in the order the editor lists them. */
export const MODIFIER_KEYS = ['attack', 'defense', 'maxHp'] as const

/** The most (or least) one modifier may add. */
export const MODIFIER_LIMIT = 99

/** The slot a worn or held item goes in, or `null` for anything that is not usable gear. */
export function gearSlot(item: Pick<ItemDefinition, 'kind' | 'slot'> | undefined): SlotId | null {
  return item?.kind === 'gear' && isSlotId(item.slot) ? item.slot : null
}

/** What gear adds, every key present (0 = nothing); all zero for an item that is not usable gear. */
export function gearModifiers(
  item: Pick<ItemDefinition, 'kind' | 'slot' | 'modifiers'> | undefined,
): Required<ItemModifiers> {
  const out = { attack: 0, defense: 0, maxHp: 0 }
  if (!item || gearSlot(item) === null) return out
  for (const key of MODIFIER_KEYS) out[key] = item.modifiers?.[key] ?? 0
  return out
}

/** The list an item runs when it is used, and whether using it uses it up. */
export interface ItemUse {
  consumed?: boolean
  actions: ActionData[]
}

/**
 * Whether using, selling or dropping may take this item away. The one
 * answer every such path asks, so a key stays a key everywhere.
 */
export function canConsume(item: Pick<ItemDefinition, 'kind'>): boolean {
  return item.kind !== 'key'
}

function isItemKind(value: unknown): value is ItemKind {
  return typeof value === 'string' && (ITEM_KINDS as readonly string[]).includes(value)
}

/** Is `value` an id an item may carry? */
export function isItemId(value: unknown): value is string {
  return isStableId(value)
}

function nameIsEmpty(name: LocalizedText): boolean {
  return typeof name === 'string' ? name.trim().length === 0 : !Object.values(name).some((t) => t.trim().length > 0)
}

function isWholeNumber(value: unknown, min: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min
}

/** Why `value` is not a valid {@link ItemDefinition}, or `null` when it is. */
export function itemError(value: unknown): string | null {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) return 'not an object'
  const v = value as Record<string, unknown>
  if (!isItemId(v.id)) return 'id is required (letters, digits, - and _)'
  if (!isLocalizedText(v.name) || nameIsEmpty(v.name)) return 'name is required'
  if (v.note !== undefined && typeof v.note !== 'string') return 'note must be text'
  if (!isItemKind(v.kind)) return `unknown kind "${String(v.kind)}"`
  if (v.icon !== undefined) {
    const icon = v.icon as Record<string, unknown> | null
    if (icon == null || typeof icon !== 'object' || Array.isArray(icon)) return 'icon is not an object'
    if (typeof icon.spriteSetId !== 'string' || icon.spriteSetId.length === 0) return 'icon needs a spriteSetId'
    if (!isWholeNumber(icon.spriteId, 0)) return 'icon needs a spriteId'
  }
  if (v.price !== undefined && !isWholeNumber(v.price, 0)) return 'price must be a whole number, 0 or more'
  if (v.stack !== undefined && !isWholeNumber(v.stack, 1)) return 'stack must be a whole number, 1 or more'
  if (v.use !== undefined) {
    const use = v.use as Record<string, unknown> | null
    if (use == null || typeof use !== 'object' || Array.isArray(use)) return 'use is not an object'
    if (use.consumed !== undefined && typeof use.consumed !== 'boolean') return 'use.consumed must be yes or no'
    if (!Array.isArray(use.actions) || !use.actions.every(isActionData)) return 'use needs a list of valid actions'
  }
  if (v.isGone !== undefined) return 'isGone is for a run only'
  if (v.slot !== undefined && typeof v.slot !== 'string') return 'slot must be text'
  if (v.swing !== undefined && typeof v.swing !== 'string') return 'swing must be text'
  if (v.look !== undefined) {
    const look = v.look as Record<string, unknown> | null
    if (look == null || typeof look !== 'object' || Array.isArray(look)) return 'look is not an object'
    if (look.isHidden !== undefined && typeof look.isHidden !== 'boolean') return 'look.isHidden must be yes or no'
    if (look.sheets !== undefined && !(Array.isArray(look.sheets) && look.sheets.every(isWornSheet)))
      return 'look.sheets needs a figure and a spriteSetId in each'
  }
  if (v.modifiers !== undefined) {
    const m = v.modifiers as Record<string, unknown> | null
    if (m == null || typeof m !== 'object' || Array.isArray(m)) return 'modifiers is not an object'
    for (const key of MODIFIER_KEYS) {
      const n = m[key]
      if (n !== undefined && !(typeof n === 'number' && Number.isInteger(n) && Math.abs(n) <= MODIFIER_LIMIT))
        return `modifiers.${key} must be a whole number from -${MODIFIER_LIMIT} to ${MODIFIER_LIMIT}`
    }
  }
  return null
}

/**
 * Why a VALID item will not do what its author may expect, or `null`:
 * a `slot` or `modifiers` on something that is not gear, a slot this
 * build does not know, modifiers with no slot. Reported, never rejected
 * — the item stays in the project and stays inert.
 */
export function itemWarning(item: ItemDefinition): string | null {
  const carries = item.slot !== undefined || item.modifiers !== undefined || item.swing !== undefined
  if (item.kind !== 'gear')
    return carries ? `"${item.id}" is not gear; its slot, modifiers and swing are ignored` : null
  if (item.slot !== undefined && !isSlotId(item.slot))
    return `"${item.id}" names the unknown slot "${item.slot}"; it cannot be held`
  if (item.slot === undefined && item.modifiers !== undefined)
    return `"${item.id}" has modifiers but no slot; they are ignored`
  if (item.swing !== undefined && item.slot !== 'hand')
    return `"${item.id}" is not held in the hand; its swing is ignored`
  if (item.swing !== undefined && !isSwingId(item.swing))
    return `"${item.id}" names the unknown swing "${item.swing}"; it swings steadily`
  return null
}

export function isItemDefinition(value: unknown): value is ItemDefinition {
  return itemError(value) === null
}

/** The valid entries of `list`, see {@link validRecords}. */
export function sanitizeItems(list: readonly unknown[]): ItemDefinition[] {
  return validRecords(list, isItemDefinition)
}

/**
 * The id an old project's free-text item name becomes, see
 * {@link stableIdFromName}: a map can be rewritten without seeing the
 * project.
 */
export function itemIdFromName(name: string): string {
  return stableIdFromName(name, 'item')
}

/** A new id for an item called `name` that no entry of `list` uses; `mark` as in `markedId`. */
export function newItemId(list: readonly ItemDefinition[], name: string, mark?: string): string {
  return unusedId(list, itemIdFromName(name.trim() || 'item'), mark)
}
