import {
  type ParsedSaveFile,
  parseSaveFile,
  SaveDamage,
  type SaveFile,
  serializeSaveFile,
} from '../format/save-file.ts'
import type { LocalizedText } from '../types/data/LocalizedText.ts'
import { SAVE_RECORD_VERSION } from '../format/save-record.ts'

/** The places of a project a save goes to: three the player picks, and the autosave. */
export const SAVE_SLOT_IDS = ['1', '2', '3', 'auto'] as const
export type SaveSlotId = (typeof SAVE_SLOT_IDS)[number]

/** What a card shows of a save: the file without its record. */
export interface SaveHeader extends Omit<SaveFile, 'record' | 'mapName'> {
  /** As the file says it, or, from {@link namedSlots}, as the game calls the map now. */
  mapName: LocalizedText
  /** Where the hero stood, when the file says it. */
  mapId?: string
  /** A newer build wrote it: it loads, and some of it may not show. */
  newer: boolean
}

export type SaveSlotInfo =
  | { slotId: SaveSlotId; kind: 'empty' }
  | { slotId: SaveSlotId; kind: 'ok'; header: SaveHeader }
  /** `older` is the older copy when that one loads: {@link SaveStore.restoreOlder} puts it back. */
  | { slotId: SaveSlotId; kind: 'damaged'; damage: SaveDamage; older: SaveHeader | null }

/** What became of a write. Anything but `Written` left the slot as it was. */
export enum SaveWrite {
  Written = 'written',
  /** Refused: the slot holds a save of a newer build. */
  HoldsNewer = 'holds-newer',
  /** Refused: the slot holds a file that cannot be loaded. */
  HoldsDamaged = 'holds-damaged',
  /** It could not be written, or what was to be written could not be read again. */
  Failed = 'failed',
}

/**
 * The saves of one project on this host. No method rejects. Design:
 * `docs/concepts/save-record.md` § The save store.
 */
export interface SaveStore {
  /** The saves are for trying things out and go when the test run ends; the save page says so. */
  readonly isForTestRun?: boolean
  /** Every slot in the order of {@link SAVE_SLOT_IDS}. One bad file never hides the others. */
  list(): Promise<SaveSlotInfo[]>
  /** The save in a slot, why it cannot be loaded, or `null` for an empty slot. */
  read(slotId: SaveSlotId): Promise<ParsedSaveFile | null>
  /**
   * Put `file`, as it is at the time of the call, into a slot. The save that
   * was there stays whole until the new one is, and is then kept as the older
   * copy. A save of a newer build and a damaged file are not written over:
   * the answer says which it is, and a caller that means it passes that
   * answer back as `replace`. It covers that one case and no other.
   */
  write(slotId: SaveSlotId, file: SaveFile, replace?: SaveReplace): Promise<SaveWrite>
  /**
   * Put the older copy back into a slot whose own file does not load. That
   * file stays until the copy is in its place, and the copy stays as well.
   * `false` when there was nothing to do or it failed; the slot is then as it was.
   */
  restoreOlder(slotId: SaveSlotId): Promise<boolean>
  /** Empty a slot, its older copy included, whatever it holds. `false` when that failed. */
  remove(slotId: SaveSlotId): Promise<boolean>
}

/** What a caller may allow {@link SaveStore.write} to write over. */
export type SaveReplace = SaveWrite.HoldsNewer | SaveWrite.HoldsDamaged

/** What a running game needs from outside to save itself. */
export interface SaveHost {
  /** The project the run plays. */
  readonly projectId: string
  readonly projectName: string
  /** {@link projectName} in every language it has. */
  readonly title: LocalizedText
  /** What the project calls a map; `undefined` when it does not say. */
  mapName(mapId: string): string | undefined
  /** {@link mapName} in every language it has. */
  mapTitle(mapId: string): LocalizedText | undefined
  /** `null` = this host cannot save. */
  store(): SaveStore | null
  /** Whether somebody else's game is played here. */
  isGuest(): boolean
}

/** How a host opens the saves of a project; `null` = it cannot save. */
export type OpenSaveStore = (projectId: string) => SaveStore | null

/** What a slot holds, from the text stored there. `null` or `undefined` is an empty slot. */
export function parseSlot(stored: unknown, projectId: string): ParsedSaveFile | null {
  if (stored === null || stored === undefined) return null
  return typeof stored === 'string' ? parseSaveFile(stored, projectId) : { damaged: SaveDamage.Unreadable }
}

/** `slots` with the maps called as the game calls them now, so a card speaks the language of the run. */
export function namedSlots(slots: SaveSlotInfo[], host: Pick<SaveHost, 'mapTitle'>): SaveSlotInfo[] {
  const named = (header: SaveHeader): SaveHeader => ({
    ...header,
    mapName: (header.mapId && host.mapTitle(header.mapId)) || header.mapName,
  })
  return slots.map((slot) => {
    if (slot.kind === 'ok') return { ...slot, header: named(slot.header) }
    return slot.kind === 'damaged' && slot.older ? { ...slot, older: named(slot.older) } : slot
  })
}

/** The card of a slot. `readOlder` is asked for a damaged slot only, so the others cost one read. */
export async function slotInfo(
  slotId: SaveSlotId,
  content: ParsedSaveFile | null,
  readOlder: () => Promise<ParsedSaveFile | null>,
): Promise<SaveSlotInfo> {
  if (!content) return { slotId, kind: 'empty' }
  if ('file' in content) return { slotId, kind: 'ok', header: headerOf(content.file) }
  const older = await readOlder()
  return {
    slotId,
    kind: 'damaged',
    damage: content.damaged,
    older: older && 'file' in older ? headerOf(older.file) : null,
  }
}

/** Whether the older copy may take the place of what a slot holds: only of a file that does not load. */
export function mayRestoreOlder(content: ParsedSaveFile | null, older: ParsedSaveFile | null): boolean {
  return content !== null && 'damaged' in content && older !== null && 'file' in older
}

/** Why a write must leave the slot alone, or `null` when it may go ahead. */
export function writeRefusal(
  content: ParsedSaveFile | null,
  replace?: SaveWrite,
): SaveWrite.HoldsNewer | SaveWrite.HoldsDamaged | null {
  if (!content) return null
  const holds = 'damaged' in content ? SaveWrite.HoldsDamaged : isNewer(content.file) ? SaveWrite.HoldsNewer : null
  return holds === replace ? null : holds
}

/** The text to store for `file`, or `null` when this project could not load it again. */
export function slotText(file: SaveFile, projectId: string): string | null {
  try {
    const text = serializeSaveFile(file)
    return 'file' in parseSaveFile(text, projectId) ? text : null
  } catch {
    return null
  }
}

/** Copies the values one by one, so a card holds on to nothing of the record. */
export function headerOf(file: SaveFile): SaveHeader {
  const { projectId, projectName, savedAt, mapName, playTimeMs, playerId } = file
  const mapId = playerId === null ? null : file.record.players[playerId]?.mapId
  return {
    projectId,
    projectName,
    savedAt,
    mapName,
    ...(mapId && { mapId }),
    playTimeMs,
    playerId,
    newer: isNewer(file),
  }
}

/** Whether a newer build wrote `file`, or went on in it at some point. */
export function isNewer(file: SaveFile): boolean {
  return file.record.schemaVersion > SAVE_RECORD_VERSION
}
