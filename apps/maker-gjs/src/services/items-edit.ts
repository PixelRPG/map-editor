import {
  type ActionData,
  canConsume,
  type ItemDefinition,
  type ItemKind,
  type ItemLook,
  type ItemModifiers,
  ITEM_SLOTS,
  isSlotId,
  isSwingId,
  MODIFIER_KEYS,
  type SlotId,
  type SwingId,
  type ItemUsage,
  localesOfText,
  type LocalizedText,
  newItemId,
  ownText,
  resolveText,
  type TextLanguages,
  withLocaleText,
  type WornSheet,
} from '@pixelrpg/engine'

import type { DeletedParts } from './deleted-parts.ts'
import type { UndoOffer } from './undo-toasts.ts'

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
  idMark(): string | undefined
  items(): readonly ItemDefinition[]
  upsertItem(item: ItemDefinition, from?: ItemDefinition): ItemEditResult | null
  removeItem(itemId: string): ItemRemoveResult
  readonly deleted: Pick<DeletedParts, 'keep' | 'drop'>
}

/** The window's side of removing an item: a toast with Undo, or a refusal. */
export interface ItemRemoveHost {
  reportItemRemoved(name: string, offer: UndoOffer): void
  reportItemInUse(name: string, count: number): void
}

/** Where the dialog says a piece of gear goes: a slot, or "Nowhere" (kept in the bag, never held). */
export type SlotChoice = SlotId | 'none'

/** The choices in the order the dialog lists them. */
export const SLOT_CHOICES: readonly SlotChoice[] = ['none', ...ITEM_SLOTS]

/** What the item dialog edits. */
export interface ItemDraft {
  /** In the project's default language. */
  name: string
  /** The name in the other languages; an empty one takes it away. */
  otherNames: Readonly<Record<string, string>>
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
  slot: SlotChoice
  /** How a hand item swings; read for gear in a hand only. */
  swing: SwingId
  /** Whoever holds or wears it is seen with it; read for `gear` only. */
  isSeen: boolean
  /** The pictures of it on the figures that wear it; read for gear one wears only. */
  sheets: readonly WornSheet[]
  /** What gear adds; 0 = nothing. Read for `gear` only. */
  attack: number
  defense: number
  maxHp: number
}

export const EMPTY_ITEM_DRAFT: Readonly<ItemDraft> = {
  name: '',
  otherNames: {},
  kind: 'thing',
  spriteSetId: '',
  spriteId: 0,
  price: 0,
  useActions: [],
  useConsumed: false,
  slot: 'hand',
  swing: 'steady',
  isSeen: true,
  sheets: [],
  attack: 0,
  defense: 0,
  maxHp: 0,
}

/** The choice an item opens the slot row with: gear that goes nowhere says so, anything else starts at the hand. */
export function draftSlot(kind: ItemKind, slot: string | undefined): SlotChoice {
  if (isSlotId(slot)) return slot
  return kind === 'gear' ? 'none' : 'hand'
}

/** The swing an item opens the swing row with; an id this build does not know reads as steady. */
export function draftSwing(swing: string | undefined): SwingId {
  return isSwingId(swing) ? swing : 'steady'
}

/** Which rows of the item dialog show for `draft`: the slot row for gear, its effects once it goes somewhere, the swing for a hand, whether one sees it, and the figures it is seen on once somebody wears it. */
export function itemDialogRows(draft: Pick<ItemDraft, 'kind' | 'slot' | 'isSeen' | 'sheets'>): {
  slot: boolean
  effects: boolean
  swing: boolean
  isSeen: boolean
  wearers: boolean
} {
  const gear = draft.kind === 'gear'
  const swing = gear && draft.slot === 'hand'
  const effects = gear && draft.slot !== 'none'
  const isWorn = effects && !swing
  // Clothes nobody has a picture of are not seen anyway.
  const isSeen = swing || (isWorn && (draft.slot === 'head' || draft.sheets.length > 0))
  return { slot: gear, effects, swing, isSeen, wearers: isWorn && draft.isSeen }
}

/** The draft an existing item opens the dialog with. */
export function draftOfItem(item: ItemDefinition, languages: TextLanguages): ItemDraft {
  const first = languages.default
  const others = localesOfText(item.name, languages).filter((code) => code !== first)
  return {
    name: resolveText(item.name, first, first),
    otherNames: Object.fromEntries(others.map((code) => [code, ownText(item.name, code, languages) ?? ''])),
    kind: item.kind,
    spriteSetId: item.icon?.spriteSetId ?? '',
    spriteId: item.icon?.spriteId ?? 0,
    price: item.price ?? 0,
    useActions: item.use ? (JSON.parse(JSON.stringify(item.use.actions)) as ActionData[]) : [],
    useConsumed: item.use?.consumed === true,
    slot: draftSlot(item.kind, item.slot),
    swing: draftSwing(item.swing),
    isSeen: item.look?.isHidden !== true,
    sheets: item.look?.sheets ?? [],
    attack: item.modifiers?.attack ?? 0,
    defense: item.modifiers?.defense ?? 0,
    maxHp: item.modifiers?.maxHp ?? 0,
  }
}

/** Whether the dialog may save: an item without a name would read as nothing. */
export function itemDraftComplete(draft: ItemDraft): boolean {
  return draft.name.trim().length > 0
}

/** What the draft is called, in all its languages. */
export const draftNameText = (draft: Pick<ItemDraft, 'name' | 'otherNames'>, { default: first }: TextLanguages) =>
  ({ [first]: draft.name, ...draft.otherNames }) satisfies LocalizedText

/** Calls the draft `text`. A name emptied in another language stays as an empty one: that takes it away from the item. */
export function nameDraft(
  draft: Pick<ItemDraft, 'name' | 'otherNames'>,
  text: LocalizedText,
  languages: TextLanguages,
): void {
  const say = (code: string) => ownText(text, code, languages) ?? ''
  const known = languages.others.filter((code) => say(code) || Object.hasOwn(draft.otherNames, code))
  draft.name = say(languages.default)
  draft.otherNames = Object.fromEntries(known.map((code) => [code, say(code)]))
}

/** `name` with what the dialog says in the other languages; one it does not know of stays. */
function withOtherNames(name: LocalizedText, others: ItemDraft['otherNames'], languages: TextLanguages): LocalizedText {
  return Object.entries(others).reduce<LocalizedText>((now, [code, typed]) => {
    const words = typed.trim()
    if (words === (ownText(now, code, languages) ?? '')) return now
    if (words) return withLocaleText(now, code, words, languages)
    return typeof now === 'string' ? now : Object.fromEntries(Object.entries(now).filter(([key]) => key !== code))
  }, name)
}

/**
 * The item a draft makes. A new one gets a free id; an edit keeps the id,
 * the note and the stack size, and changes the name in the languages it was
 * written in. A name left as the dialog showed it stays
 * as it was: it may be another language's, shown because this one has none.
 */
export function itemFromDraft(
  draft: ItemDraft,
  base: ItemDefinition | null,
  list: readonly ItemDefinition[],
  languages: TextLanguages,
  mark?: string,
): ItemDefinition {
  const name = draft.name.trim()
  const untouched = base !== null && name === draftOfItem(base, languages).name.trim()
  const item: ItemDefinition = {
    id: base?.id ?? newItemId(list, name, mark),
    name: withOtherNames(
      untouched ? base.name : withLocaleText(base?.name, languages.default, name, languages),
      draft.otherNames,
      languages,
    ),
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
  if (draft.kind === 'gear' && draft.slot !== 'none') {
    item.slot = draft.slot
    // A swing id a newer build wrote stays while the author leaves the row on "Steady".
    if (draft.slot === 'hand') {
      if (draft.swing !== 'steady') item.swing = draft.swing
      else if (base?.swing !== undefined && !isSwingId(base.swing)) item.swing = base.swing
    }
    const look = lookOf(draft, base?.look)
    if (look) item.look = look
    const modifiers: ItemModifiers = {}
    for (const key of MODIFIER_KEYS) if (draft[key] !== 0) modifiers[key] = draft[key]
    if (Object.keys(modifiers).length > 0) item.modifiers = modifiers
  }
  return item
}

/** What a newer build wrote beside it stays. */
function lookOf({ isSeen, sheets, slot }: ItemDraft, base: ItemLook | undefined): ItemLook | undefined {
  const { isHidden: _before, sheets: _drawn, ...rest } = base ?? {}
  const look: ItemLook = {
    ...rest,
    ...(!isSeen && { isHidden: true }),
    ...(slot !== 'hand' && sheets.length > 0 && { sheets }),
  }
  return Object.keys(look).length > 0 ? look : undefined
}

/** What the dialog holds, and what it held when it was opened; `id` is `null` for a new item. */
export interface ItemForm {
  readonly id: string | null
  readonly draft: ItemDraft
  readonly opened: ItemDraft
  /** The sheets somebody drew in the form so far. They go with it unless the item is saved with them. */
  readonly drawn?: readonly string[]
}

/**
 * Create or change an item from the dialog. A change writes only what was
 * changed in the dialog: somebody else may have worked on the same item since
 * it was opened. `null` when nothing was stored, because the name is empty or
 * the item is gone; it is never made a second time.
 */
export function saveItemForm(store: ItemStore, form: ItemForm, languages: TextLanguages): ItemEditResult | null {
  if (!itemDraftComplete(form.draft)) return null
  const items = store.items()
  if (form.id === null) return store.upsertItem(itemFromDraft(form.draft, null, items, languages, store.idMark()))
  const now = items.find(({ id }) => id === form.id)
  if (!now) return null
  const [from, to] = [form.opened, form.draft].map((draft) => itemFromDraft(draft, now, items, languages))
  return store.upsertItem(to, from)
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
    store.deleted.keep({ kind: 'item', item: previous })
    host.reportItemRemoved(resolveText(previous.name, defaultLocale, defaultLocale), {
      undo: () => {
        if (store.upsertItem(previous)) store.deleted.drop('item', itemId)
      },
      left: () => store.items().some((item) => item.id === itemId),
    })
  } else if ('reason' in result && result.reason === 'in-use') {
    const name = held ? resolveText(held.name, defaultLocale, defaultLocale) : itemId
    host.reportItemInUse(name, result.usage.length)
  }
  return result
}
