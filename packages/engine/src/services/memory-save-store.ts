import type { ParsedSaveFile, SaveFile } from '../format/save-file.ts'
import {
  mayRestoreOlder,
  type OpenSaveStore,
  parseSlot,
  SAVE_SLOT_IDS,
  type SaveReplace,
  type SaveSlotId,
  type SaveSlotInfo,
  type SaveStore,
  SaveWrite,
  slotInfo,
  slotText,
  writeRefusal,
} from './save-store.ts'

/** Saves that are gone with the object: a test run can save and load, and nothing reaches the disk. */
export class MemorySaveStore implements SaveStore {
  readonly isForTestRun = true
  private readonly texts = new Map<SaveSlotId, string>()
  private readonly olderTexts = new Map<SaveSlotId, string>()

  /** `onWritten` hears of every save, with its text as it stands in the slot. */
  constructor(
    private readonly projectId: string,
    private readonly onWritten: (text: string) => void = () => {},
  ) {}

  list(): Promise<SaveSlotInfo[]> {
    return Promise.all(
      SAVE_SLOT_IDS.map((slotId) => slotInfo(slotId, this.content(slotId), async () => this.older(slotId))),
    )
  }

  async read(slotId: SaveSlotId): Promise<ParsedSaveFile | null> {
    return this.content(slotId)
  }

  async write(slotId: SaveSlotId, file: SaveFile, replace?: SaveReplace): Promise<SaveWrite> {
    const text = slotText(file, this.projectId)
    if (text === null) return SaveWrite.Failed
    const content = this.content(slotId)
    const refusal = writeRefusal(content, replace)
    if (refusal) return refusal
    const before = this.texts.get(slotId)
    if (before !== undefined && content && 'file' in content) this.olderTexts.set(slotId, before)
    this.texts.set(slotId, text)
    this.onWritten(text)
    return SaveWrite.Written
  }

  async restoreOlder(slotId: SaveSlotId): Promise<boolean> {
    const older = this.olderTexts.get(slotId)
    if (older === undefined || !mayRestoreOlder(this.content(slotId), this.older(slotId))) return false
    this.texts.set(slotId, older)
    return true
  }

  async remove(slotId: SaveSlotId): Promise<boolean> {
    this.texts.delete(slotId)
    this.olderTexts.delete(slotId)
    return true
  }

  private content(slotId: SaveSlotId): ParsedSaveFile | null {
    return parseSlot(this.texts.get(slotId), this.projectId)
  }

  private older(slotId: SaveSlotId): ParsedSaveFile | null {
    return parseSlot(this.olderTexts.get(slotId), this.projectId)
  }
}

/** A host's saves in memory, for as long as it keeps what this returns. */
export function memorySaves(onWritten?: (text: string) => void): OpenSaveStore {
  const stores = new Map<string, SaveStore>()
  return (projectId) => {
    const store = stores.get(projectId) ?? new MemorySaveStore(projectId, onWritten)
    stores.set(projectId, store)
    return store
  }
}
