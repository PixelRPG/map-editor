import {
  type ActionData,
  canConsume,
  type ItemDefinition,
  type ItemKind,
  type ItemModifiers,
  isSlotId,
  MODIFIER_KEYS,
  type SlotId,
  type ItemUsage,
  newItemId,
  resolveText,
  withLocaleText,
} from '@pixelrpg/engine'

/** What a successful item edit hands back: the entry it replaced, i.e. the undo step. */
export interface ItemEditResult {
  /** The item as stored now. */
  item: ItemDefinition
  /** The item before, or `null` when it was created (undo = remove it). */
  previous: ItemDefinition | null
}

/** Why a removal was refused, or what to put back to undo it. */
export type ItemRemoveResult =
  | { removed: true; previous: ItemDefinition }
  | { removed: false; reason: 'unknown' }
  | { removed: false; reason: 'in-use'; usage: ItemUsage[] }

/** The slice of the `ProjectStore` the Items section edits through. */
export interface ItemStore {
  items(): readonly ItemDefinition[]
  upsertItem(item: ItemDefinition): ItemEditResult | null
  removeItem(itemId: string): ItemRemoveResult
}

/** The window's side of removing an item: a toast whose Undo runs `undo`, or a refusal. */
export interface ItemRemoveHost {
  reportItemRemoved(name: string, undo: () => void): void
  reportItemInUse(name: string, count: number): void
}

/** What the item dialog edits. Only the name is spoken in the project's default language. */
export interface ItemDraft {
  name: string
  kind: ItemKind
  /** The sprite sheet of the picture; `''` = no picture. */
  spriteSetId: string
  spriteId: number
  /** What a shop charges; 0 = not for sale. */
  price: number
  /** What using it does; empty = it cannot be used from the bag. */
  useActions: ActionData[]
  /** One is taken from the bag after the list ends. */
  useConsumed: boolean
  /** Where gear goes; read for `gear` only. */
  slot: SlotId
  /** What gear adds; 0 = nothing. Read for `gear` only. */
  attack: number
  defense: number
  maxHp: number
}

export const EMPTY_ITEM_DRAFT: Readonly<ItemDraft> = {
  name: '',
  kind: 'thing',
  spriteSetId: '',
  spriteId: 0,
  price: 0,
  useActions: [],
  useConsumed: false,
  slot: 'hand',
  attack: 0,
  defense: 0,
  maxHp: 0,
}

/** The draft an existing item opens the dialog with. */
export function draftOfItem(item: ItemDefinition, defaultLocale: string): ItemDraft {
  return {
    name: resolveText(item.name, defaultLocale, defaultLocale),
    kind: item.kind,
    spriteSetId: item.icon?.spriteSetId ?? '',
    spriteId: item.icon?.spriteId ?? 0,
    price: item.price ?? 0,
    useActions: item.use ? (JSON.parse(JSON.stringify(item.use.actions)) as ActionData[]) : [],
    useConsumed: item.use?.consumed === true,
    slot: isSlotId(item.slot) ? item.slot : 'hand',
    attack: item.modifiers?.attack ?? 0,
    defense: item.modifiers?.defense ?? 0,
    maxHp: item.modifiers?.maxHp ?? 0,
  }
}

/** Whether the dialog may save: an item without a name would read as nothing. */
export function itemDraftComplete(draft: ItemDraft): boolean {
  return draft.name.trim().length > 0
}

/**
 * The item a draft makes. A new one gets a free id; an edit keeps the id,
 * the note, the stack size and the other languages' names, and changes the
 * name only in the default language.
 */
export function itemFromDraft(
  draft: ItemDraft,
  base: ItemDefinition | null,
  list: readonly ItemDefinition[],
  defaultLocale: string,
): ItemDefinition {
  const name = draft.name.trim()
  const item: ItemDefinition = {
    id: base?.id ?? newItemId(list, name),
    name: withLocaleText(base?.name, defaultLocale, name, defaultLocale),
    kind: draft.kind,
  }
  if (base?.note !== undefined) item.note = base.note
  if (base?.stack !== undefined) item.stack = base.stack
  if (draft.spriteSetId) item.icon = { spriteSetId: draft.spriteSetId, spriteId: draft.spriteId }
  if (draft.price > 0) item.price = draft.price
  if (draft.useActions.length > 0) {
    item.use = {
      ...(draft.useConsumed && canConsume(item) ? { consumed: true } : {}),
      actions: draft.useActions,
    }
  }
  if (draft.kind === 'gear') {
    item.slot = draft.slot
    if (base?.swing !== undefined) item.swing = base.swing
    const modifiers: ItemModifiers = {}
    for (const key of MODIFIER_KEYS) if (draft[key] !== 0) modifiers[key] = draft[key]
    if (Object.keys(modifiers).length > 0) item.modifiers = modifiers
  }
  return item
}

/** Create (`base` null) or change an item from the dialog's draft; `null` when nothing was stored. */
export function saveItemDraft(
  store: ItemStore,
  draft: ItemDraft,
  base: ItemDefinition | null,
  defaultLocale: string,
): ItemEditResult | null {
  if (!itemDraftComplete(draft)) return null
  return store.upsertItem(itemFromDraft(draft, base, store.items(), defaultLocale))
}

/**
 * Remove an item at once and offer Undo, or say why it stays. The store
 * refuses an item something still names; the Items list shows where.
 */
export function removeItemWithUndo(
  store: ItemStore,
  host: ItemRemoveHost,
  itemId: string,
  defaultLocale: string,
): ItemRemoveResult {
  const held = store.items().find((i) => i.id === itemId)
  const result = store.removeItem(itemId)
  if (result.removed) {
    const previous = result.previous
    host.reportItemRemoved(resolveText(previous.name, defaultLocale, defaultLocale), () => {
      store.upsertItem(previous)
    })
  } else if ('reason' in result && result.reason === 'in-use') {
    const name = held ? resolveText(held.name, defaultLocale, defaultLocale) : itemId
    host.reportItemInUse(name, result.usage.length)
  }
  return result
}
