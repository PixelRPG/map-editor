import type { MenuPage, MenuRow } from '../types/MenuPage.ts'
import { OPTIONS_ROW, QUIT_ROW } from './menu-build.ts'
import { MENU_WORDS, playTime, SAVE_SLOT_NAMES } from './menu-words.ts'
import { OPTION_WORDS } from './options-words.ts'
import { damageOf } from './save-menu.ts'
import type { SaveHeader, SaveSlotId, SaveSlotInfo } from './save-store.ts'

/*
 * The title page, from what the store says of its slots to plain data. What
 * its rows do is in `TitleSystem`. Design: `docs/concepts/runtime-modes.md`
 * § The title page.
 */

export const TITLE_PAGE = 'title'
export const CONTINUE_GAME_ROW = 'continue-game'
export const LOOK_AGAIN_ROW = 'look-again'
export const NEW_GAME_ROW = 'new-game'

/** What the title page is drawn from. */
export interface TitleMenuInput {
  /** What the project is called. */
  readonly name: string
  /** `null` until the store has answered; empty on a host without one. */
  readonly slots: readonly SaveSlotInfo[] | null
  /** The store has no answer to give. */
  readonly unreadable?: boolean
  /** Slots that did not load although they looked well. */
  readonly failed?: ReadonlySet<SaveSlotId>
  /** The save that is being loaded. */
  readonly loading?: SaveSlotId | null
  /** There is something to choose. */
  readonly options?: boolean
  /** The host has somewhere to go to. */
  readonly quit?: boolean
}

export interface NewestSave {
  readonly slotId: SaveSlotId
  readonly header: SaveHeader
}

/** The save the player went on with last, of those that load. One that does not say when counts as the oldest. */
export function newestSave(
  slots: readonly SaveSlotInfo[] | null,
  failed: ReadonlySet<SaveSlotId> = new Set(),
): NewestSave | null {
  let newest: NewestSave | null = null
  for (const slot of slots ?? []) {
    if (slot.kind !== 'ok' || failed.has(slot.slotId)) continue
    if (!newest || timeOf(slot.header) > timeOf(newest.header)) newest = slot
  }
  return newest
}

function timeOf({ savedAt }: SaveHeader): number {
  return savedAt === null ? Number.NEGATIVE_INFINITY : Date.parse(savedAt)
}

/**
 * How a game begins. Nothing can be picked until it is known whether there is
 * a save, so no row ever moves away under a finger or takes the cursor.
 */
export function titlePage(input: TitleMenuInput): MenuPage {
  const { name, slots, unreadable, failed, options, quit } = input
  const page = { id: TITLE_PAGE, title: name, cursor: 0 }
  if (!slots && !unreadable) return { ...page, rows: [{ id: 'waiting', label: MENU_WORDS.oneMoment, kind: 'text' }] }

  const rows: MenuRow[] = []
  const newest = newestSave(slots, failed)
  if (unreadable) {
    rows.push({ id: LOOK_AGAIN_ROW, label: MENU_WORDS.lookAgain, details: [{ text: MENU_WORDS.savesUnreadable }] })
  } else if (newest) {
    rows.push(continueRow(newest, input.loading === newest.slotId))
  }
  rows.push({ id: NEW_GAME_ROW, label: MENU_WORDS.newGame })
  if (options) rows.push({ id: OPTIONS_ROW, label: OPTION_WORDS.options })
  if (quit) rows.push({ id: QUIT_ROW, label: MENU_WORDS.quit })
  return { ...page, rows: [...rows, ...brokenRows(slots ?? [], failed)] }
}

/** Has as many lines while it loads, so the page keeps its size. */
function continueRow({ slotId, header }: NewestSave, isLoading: boolean): MenuRow {
  const lines = [
    SAVE_SLOT_NAMES[slotId],
    ...(header.mapName ? [header.mapName] : []),
    playTime(header.playTimeMs),
    ...(header.newer ? [MENU_WORDS.saveNewer] : []),
  ]
  const details = lines.map((text, i) => ({ text: !isLoading ? text : i === 0 ? MENU_WORDS.oneMoment : '\u00a0' }))
  return { id: CONTINUE_GAME_ROW, label: MENU_WORDS.continueGame, details }
}

/** The saves that cannot be gone on with, below everything that can be picked. */
function brokenRows(slots: readonly SaveSlotInfo[], failed: ReadonlySet<SaveSlotId> = new Set()): MenuRow[] {
  return slots.flatMap((slot): MenuRow[] => {
    const { slotId, kind } = slot
    const text = kind === 'damaged' ? damageOf(slot.damage) : failed.has(slotId) ? MENU_WORDS.saveNotOpened : null
    return text ? [{ id: `broken-${slotId}`, label: SAVE_SLOT_NAMES[slotId], kind: 'text', details: [{ text }] }] : []
  })
}
