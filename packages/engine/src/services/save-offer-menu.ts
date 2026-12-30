import type { MenuRow } from '../types/MenuPage.ts'
import { MENU_WORDS, playTime, SAVE_FAILED_WORDS, SAVE_SLOT_NAMES } from './menu-words.ts'
import { damageOf } from './save-menu.ts'
import type { SaveHeader, SaveSlotId, SaveSlotInfo } from './save-store.ts'

/*
 * The rows of a page that offers to go on from a save, from what the store says
 * to plain data. The title and the end of a game share them.
 */

export const CONTINUE_GAME_ROW = 'continue-game'
export const LOOK_AGAIN_ROW = 'look-again'
const BROKEN = 'broken-'

/** What the rows are drawn from. */
export interface OfferedSaves {
  /** `null` until the store has answered; empty on a host without one. */
  readonly slots: readonly SaveSlotInfo[] | null
  /** The store has no answer to give. */
  readonly unreadable?: boolean
  /** They became known after the player was told that they could not be read. */
  readonly isLate?: boolean
  /** Slots that did not load although they looked well. */
  readonly failed?: ReadonlySet<SaveSlotId>
  /** Slots whose older copy could not be put back. */
  readonly notRestored?: ReadonlySet<SaveSlotId>
  /** How the player begins, on its way; a slot = that save is being loaded. */
  readonly begun?: SaveSlotId | 'other' | null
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
 * Going on, then the `others`, then what is wrong with a save. Nothing can be
 * picked until it is known whether there is a save, so no row ever moves away
 * under a finger or takes the cursor. Known late, going on takes the place of
 * "Look for saves again" and is no higher than that.
 */
export function offerRows(saves: OfferedSaves, others: readonly MenuRow[]): MenuRow[] {
  const { slots, unreadable, begun } = saves
  if (unreadable) {
    const details = [{ text: MENU_WORDS.savesUnreadable }]
    return [{ id: LOOK_AGAIN_ROW, label: MENU_WORDS.lookAgain, details }, ...others]
  }
  if (!slots) return [{ id: 'waiting', label: MENU_WORDS.oneMoment, kind: 'text' }]
  const newest = newestSave(slots, saves.failed)
  const first = newest ? [continueRow(newest, begun === newest.slotId, saves.isLate)] : []
  return [...first, ...others, ...brokenRows(slots, saves)]
}

/** Has as many lines while it loads, so the page keeps its size. */
function continueRow({ slotId, header }: NewestSave, isLoading: boolean, isLate = false): MenuRow {
  const all = [
    SAVE_SLOT_NAMES[slotId],
    ...(header.mapName ? [header.mapName] : []),
    playTime(header.playTimeMs),
    ...(header.newer ? [MENU_WORDS.saveNewer] : []),
  ]
  const lines = isLate ? [header.newer ? MENU_WORDS.saveNewer : SAVE_SLOT_NAMES[slotId]] : all
  const details = lines.map((text, i) => ({ text: !isLoading ? text : i === 0 ? MENU_WORDS.oneMoment : '\u00a0' }))
  return { id: CONTINUE_GAME_ROW, label: MENU_WORDS.continueGame, details }
}

/** The saves that cannot be gone on with, below everything else. One with an older copy leads to that. */
function brokenRows(slots: readonly SaveSlotInfo[], { failed, notRestored }: OfferedSaves): MenuRow[] {
  return slots.flatMap((slot): MenuRow[] => {
    const { slotId, kind } = slot
    const text = kind === 'damaged' ? damageOf(slot.damage) : failed?.has(slotId) ? MENU_WORDS.saveNotOpened : null
    if (!text) return []
    const details = [...(notRestored?.has(slotId) ? [{ text: SAVE_FAILED_WORDS.older }] : []), { text }]
    const row = { id: `${BROKEN}${slotId}`, label: SAVE_SLOT_NAMES[slotId], details }
    return [kind === 'damaged' && slot.older ? row : { ...row, kind: 'text' }]
  })
}

/** The damaged slot with an older copy that `row` stands for. */
export function repairableSlot(slots: readonly SaveSlotInfo[] | null, row: string): SaveSlotInfo | null {
  const slot = slots?.find(({ slotId }) => row === `${BROKEN}${slotId}`)
  return slot?.kind === 'damaged' && slot.older ? slot : null
}
