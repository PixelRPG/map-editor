import { type ActionData, isActionData } from './ActionData.ts'
import { isLocalizedText, type LocalizedText } from './LocalizedText.ts'
import { isSlotId, type SlotId } from './slots.ts'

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

const ITEM_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/

export function isItemKind(value: unknown): value is ItemKind {
  return typeof value === 'string' && (ITEM_KINDS as readonly string[]).includes(value)
}

/** Is `value` an id an item may carry? */
export function isItemId(value: unknown): value is string {
  return typeof value === 'string' && ITEM_ID.test(value)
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
  if (v.slot !== undefined && typeof v.slot !== 'string') return 'slot must be text'
  if (v.swing !== undefined && typeof v.swing !== 'string') return 'swing must be text'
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

/**
 * The entries of `list` that are valid, first occurrence of each id wins,
 * only the known fields copied — the same guard flags get, so a peer
 * cannot make the project unsaveable.
 */
export function sanitizeItems(list: readonly unknown[]): ItemDefinition[] {
  const seen = new Set<string>()
  const out: ItemDefinition[] = []
  for (const item of list) {
    if (!isItemDefinition(item) || seen.has(item.id)) continue
    seen.add(item.id)
    out.push({
      id: item.id,
      name: typeof item.name === 'string' ? item.name : { ...item.name },
      ...(item.note !== undefined ? { note: item.note } : {}),
      kind: item.kind,
      ...(item.icon !== undefined
        ? { icon: { spriteSetId: item.icon.spriteSetId, spriteId: item.icon.spriteId } }
        : {}),
      ...(item.price !== undefined ? { price: item.price } : {}),
      ...(item.stack !== undefined ? { stack: item.stack } : {}),
      ...(item.slot !== undefined ? { slot: item.slot } : {}),
      ...(item.swing !== undefined ? { swing: item.swing } : {}),
      ...(item.modifiers !== undefined ? { modifiers: copyModifiers(item.modifiers) } : {}),
      ...(item.use !== undefined
        ? {
            use: {
              ...(item.use.consumed !== undefined ? { consumed: item.use.consumed } : {}),
              actions: JSON.parse(JSON.stringify(item.use.actions)) as ActionData[],
            },
          }
        : {}),
    })
  }
  return out
}

function copyModifiers(m: ItemModifiers): ItemModifiers {
  const out: ItemModifiers = {}
  for (const key of MODIFIER_KEYS) if (m[key] !== undefined) out[key] = m[key]
  return out
}

/** FNV-1a, 32 bit — a stable, dependency-free hash for ids. */
function fnv1a(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}

/**
 * The id an old project's free-text item name becomes. Deterministic and
 * idempotent: a name that already looks like an id is kept as it is, any
 * other name becomes a readable slug plus a hash of the original, so two
 * names never share an id and a map can be rewritten without seeing the
 * project.
 */
export function itemIdFromName(name: string): string {
  if (ITEM_ID.test(name)) return name
  const slug = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '')
  return `${slug || 'item'}-${fnv1a(name)}`
}

/** A new id for an item called `name` that no entry of `list` uses. */
export function newItemId(list: readonly ItemDefinition[], name: string): string {
  const taken = new Set(list.map((i) => i.id))
  const base = itemIdFromName(name.trim() || 'item')
  if (!taken.has(base)) return base
  for (let n = 2; ; n++) {
    const candidate = `${base.slice(0, 58)}-${n}`
    if (!taken.has(candidate)) return candidate
  }
}
