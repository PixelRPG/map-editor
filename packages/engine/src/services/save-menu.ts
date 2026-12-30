import type { LocalizedText } from '../types/data/LocalizedText.ts'
import type { MenuDetail, MenuPage, MenuRow } from '../types/MenuPage.ts'
import { SaveDamage } from '../format/save-file.ts'
import { BACK_ROW, CONTINUE_ROW, withWayBack } from './menu-build.ts'
import {
  ARRIVED_ELSEWHERE,
  lastSaved,
  MENU_WORDS,
  playTime,
  SAVE_FAILED_WORDS,
  saveRefusedWords,
  SAVE_SLOT_NAMES,
  savedTime,
} from './menu-words.ts'
import type { SavePlace } from './save-load.ts'
import { type SaveFailure, SaveRefusal, type Somebody } from './save-refusal.ts'
import {
  SAVE_SLOT_IDS,
  type SaveHeader,
  type SaveReplace,
  type SaveSlotId,
  type SaveSlotInfo,
  SaveWrite,
} from './save-store.ts'

/*
 * The pages for saving, from what the store says of its slots to plain data.
 * What their rows do is in `SaveMenuSystem`. Design:
 * `docs/concepts/runtime-modes.md` § Pause.
 */

export const SAVE_PAGE = 'save'
/** The saves to go on from. */
export const LOAD_PAGE = 'load'
/** Asks before a save is written over. */
export const SAVE_OVER_PAGE = 'save-over'
/** Asks before the run is given up for a save. */
export const LOAD_OVER_PAGE = 'load-over'
/** What can be done about a save that does not load. */
export const SAVE_DAMAGED_PAGE = 'save-damaged'
/** After a load, when the hero stands somewhere else. */
export const ARRIVED_PAGE = 'arrived'

/** `older` = the older copy could not be put back. */
export type SaveCardFailure = SaveFailure | 'older'

/** What the save page is drawn from. */
export interface SaveCards {
  /** `null` until the store has answered. */
  readonly slots: readonly SaveSlotInfo[] | null
  readonly unreadable?: boolean
  readonly busy?: ReadonlySet<SaveSlotId>
  readonly failures?: ReadonlyMap<SaveSlotId, SaveCardFailure>
  /** Who is away in the middle of a talk, when that kept a save from being taken. */
  readonly who?: Somebody | null
  /** The slots this run came from or was saved into (`RunSaves.slots`). */
  readonly own?: ReadonlySet<SaveSlotId>
  /** They are gone after the run, see `SaveStore.isForTestRun`. */
  readonly isForTestRun?: boolean
}

/** What picking a row of one of the pages is for. */
export type SaveChoice =
  | { kind: 'write'; slotId: SaveSlotId; replace?: SaveReplace }
  | { kind: 'older'; slotId: SaveSlotId }

const WRITE = 'write-'
const WRITE_NEWER = 'write-newer-'
const WRITE_DAMAGED = 'write-damaged-'
const OLDER = 'older-'
const LOAD = 'load-'

/** As many lines as a filled card has, so the page keeps its size when the answer comes. */
const WAITING: readonly MenuDetail[] = [{ text: MENU_WORDS.oneMoment }, { text: '\u00a0' }, { text: '\u00a0' }]

/**
 * Three cards to save into and the autosave, which is only there to be read.
 * The cursor is on a card and not on the way back: whoever comes here wants to
 * save, and a second press must not leave without it. That does no harm, an
 * empty card is filled and any other asks first.
 */
export function savePage(cards: SaveCards, locale: string): MenuPage {
  const rows = SAVE_SLOT_IDS.map((slotId) => card(slotId, cards, locale))
  // Above the cards, where it is read before somebody trusts them.
  if (cards.isForTestRun) rows.unshift({ id: 'test-run', label: MENU_WORDS.savesOfTestRun, kind: 'text' })
  const page = withWayBack(SAVE_PAGE, MENU_WORDS.save, rows)
  const first = lastUsed(cards) ?? SAVE_SLOT_IDS[0]
  return cards.unreadable ? page : { ...page, cursor: page.rows.findIndex(({ id }) => id === first) }
}

/** The same cards to go on from, the autosave too. One that does not load is there to be read. */
export function loadPage(cards: SaveCards, locale: string): MenuPage {
  const rows = SAVE_SLOT_IDS.map((slotId): MenuRow => {
    const { id, label, details } = card(slotId, cards, locale)
    const loads = !cards.unreadable && !cards.busy?.has(slotId) && isOk(slotId, cards)
    const isWaiting = !cards.unreadable && (!cards.slots || cards.busy?.has(slotId))
    return { id, label, details, ...(!loads && { kind: 'text' }), ...(isWaiting && { isWaiting }) }
  })
  return withWayBack(LOAD_PAGE, MENU_WORDS.load, rows)
}

function isOk(slotId: SaveSlotId, { slots }: SaveCards): boolean {
  return slots?.some((slot) => slot.slotId === slotId && slot.kind === 'ok') ?? false
}

/** The card this run was saved on last or goes on from; `undefined` for none. */
function lastUsed({ slots, own }: SaveCards): SaveSlotId | undefined {
  let last: { slotId: SaveSlotId; at: number } | undefined
  for (const slot of slots ?? []) {
    if (slot.slotId === 'auto' || slot.kind !== 'ok' || !own?.has(slot.slotId)) continue
    const at = Date.parse(slot.header.savedAt ?? '') || 0
    if (!last || at > last.at) last = { slotId: slot.slotId, at }
  }
  return last?.slotId
}

function card(slotId: SaveSlotId, { slots, unreadable, busy, failures, who }: SaveCards, locale: string): MenuRow {
  const row = { id: slotId, label: SAVE_SLOT_NAMES[slotId] }
  const failure = failures?.get(slotId)
  const failed = failure
    ? [{ text: failure === SaveRefusal.Away ? saveRefusedWords(failure, who) : SAVE_FAILED_WORDS[failure] }]
    : []
  if (unreadable) return { ...row, kind: 'text', details: [...failed, { text: MENU_WORDS.savesUnreadable }] }
  const slot = slots?.find((info) => info.slotId === slotId)
  if (!slot || busy?.has(slotId)) {
    return { ...row, kind: 'text', details: WAITING, ...(slotId !== 'auto' && { isWaiting: true }) }
  }
  const details = [...failed, ...contentOf(slot, locale)]
  return slotId === 'auto' ? { ...row, kind: 'text', details } : { ...row, details }
}

function contentOf(slot: SaveSlotInfo, locale: string): MenuDetail[] {
  if (slot.kind === 'empty') return [{ text: MENU_WORDS.saveEmpty }]
  if (slot.kind === 'damaged') return [{ text: damageOf(slot.damage) }]
  const details = headerLines(slot.header, locale)
  return slot.header.newer ? [...details, { text: MENU_WORDS.saveNewer }] : details
}

function headerLines({ mapName, savedAt, playTimeMs }: SaveHeader, locale: string): MenuDetail[] {
  const time = savedTime(savedAt, locale)
  return [...(mapName ? [{ text: mapName }] : []), { text: playTime(playTimeMs) }, ...(time ? [{ text: time }] : [])]
}

/** What a slot says that holds no save of this game. */
export function damageOf(damage: SaveDamage): LocalizedText {
  return damage === SaveDamage.OtherGame ? MENU_WORDS.saveOfOtherGame : MENU_WORDS.saveDamaged
}

/**
 * The page a card leads to: `null` for an empty one, which is written at once.
 * The way back is the lowest row and has the cursor, as in the question before
 * quitting. `canWrite` is false where no run is on that could be saved: there a
 * damaged slot has its older copy to offer and nothing else.
 */
export function cardPage(slot: SaveSlotInfo, locale: string, canWrite = true): MenuPage | null {
  const { slotId } = slot
  if (slot.kind === 'empty') return null
  if (slot.kind === 'damaged') {
    const older: MenuRow[] = slot.older
      ? [{ id: `${OLDER}${slotId}`, label: MENU_WORDS.useOlder, details: headerLines(slot.older, locale) }]
      : []
    const again = canWrite ? [{ id: `${WRITE_DAMAGED}${slotId}`, label: MENU_WORDS.startAgain }] : []
    return question(SAVE_DAMAGED_PAGE, damageOf(slot.damage), [...older, ...again], MENU_WORDS.back)
  }
  const { newer } = slot.header
  const content: MenuRow = {
    id: 'content',
    label: SAVE_SLOT_NAMES[slotId],
    kind: 'text',
    details: headerLines(slot.header, locale),
  }
  const over = { id: `${newer ? WRITE_NEWER : WRITE}${slotId}`, label: MENU_WORDS.saveOver }
  const title = newer ? MENU_WORDS.saveOverNewerQuestion : MENU_WORDS.saveOverQuestion
  return question(SAVE_OVER_PAGE, title, [content, over], MENU_WORDS.keepSave)
}

/**
 * Asks before the save of `slot` takes the place of the run: what came after the
 * last save is lost, and `sinceSaveMs` says when that was (`null` = never).
 */
export function loadOverPage(
  slot: SaveSlotInfo & { kind: 'ok' },
  sinceSaveMs: number | null,
  locale: string,
): MenuPage {
  const { slotId, header } = slot
  const rows: MenuRow[] = [
    { id: 'content', label: SAVE_SLOT_NAMES[slotId], kind: 'text', details: headerLines(header, locale) },
    { id: 'lost', label: MENU_WORDS.loadLoses, kind: 'text', details: [{ text: lastSaved(sinceSaveMs) }] },
    { id: `${LOAD}${slotId}`, label: MENU_WORDS.load },
  ]
  return question(LOAD_OVER_PAGE, MENU_WORDS.loadQuestion, rows, MENU_WORDS.keepPlaying)
}

/** The save a row of {@link loadOverPage} is for. */
export function loadChoiceOf(id: string): SaveSlotId | undefined {
  return SAVE_SLOT_IDS.find((slotId) => id === `${LOAD}${slotId}`)
}

/** Tells the player that the hero does not stand where they were. */
export function arrivedPage(place: Exclude<SavePlace, SavePlace.Saved>): MenuPage {
  const rows: MenuRow[] = [
    { id: 'told', label: ARRIVED_ELSEWHERE[place], kind: 'text' },
    { id: CONTINUE_ROW, label: MENU_WORDS.continue },
  ]
  return { id: ARRIVED_PAGE, rows, cancel: CONTINUE_ROW, cursor: 1, comesByItself: true }
}

function question(id: string, title: LocalizedText, choices: readonly MenuRow[], back: LocalizedText): MenuPage {
  return { id, title, rows: [...choices, { id: BACK_ROW, label: back }], cursor: choices.length }
}

/** What the row `id` of a {@link cardPage} is for; `null` for one that changes nothing. */
export function saveChoiceOf(id: string): SaveChoice | null {
  const slotOf = (prefix: string) => SAVE_SLOT_IDS.find((slotId) => id === `${prefix}${slotId}`)
  const plain = slotOf(WRITE)
  if (plain) return { kind: 'write', slotId: plain }
  const newer = slotOf(WRITE_NEWER)
  if (newer) return { kind: 'write', slotId: newer, replace: SaveWrite.HoldsNewer }
  const damaged = slotOf(WRITE_DAMAGED)
  if (damaged) return { kind: 'write', slotId: damaged, replace: SaveWrite.HoldsDamaged }
  const older = slotOf(OLDER)
  return older ? { kind: 'older', slotId: older } : null
}
