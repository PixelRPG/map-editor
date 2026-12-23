import GLib from '@girs/glib-2.0'
import {
  mayRestoreOlder,
  type ParsedSaveFile,
  parseSlot,
  SAVE_SLOT_IDS,
  type SaveFile,
  type SaveSlotId,
  type SaveSlotInfo,
  type SaveStore,
  SaveWrite,
  slotInfo,
  slotText,
  writeRefusal,
} from '@pixelrpg/engine'
import { type SaveFileOps, saveFileOps } from './save-file-ops.ts'
import { SerialQueue } from './serial-queue.ts'

/** An id that is its folder's name as it is. No capitals: some disks take `A` and `a` for the same. */
const PLAIN_ID = /^[a-z0-9][a-z0-9-]{0,63}$/

/** One queue per slot for the whole process, so two stores of one project take turns too. */
const queues = new Map<string, SerialQueue>()

/** Where the saves of this user's games are, one folder per project. */
export function savesRoot(): string {
  return GLib.build_filenamev([GLib.get_user_data_dir(), 'pixelrpg', 'saves'])
}

/**
 * The folder of a project inside the saves folder. A plain id is its own
 * name. Any other becomes what is readable of it, `_` and a checksum of the
 * whole id: never a path, never the folder of another id, since a plain one
 * has no `_`.
 */
export function saveFolderName(projectId: string): string {
  if (PLAIN_ID.test(projectId)) return projectId
  const readable = projectId
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '')
    .slice(0, 32)
  // As JSON the id has no NUL and no broken character, which would be cut or evened out on the way.
  const checksum = GLib.compute_checksum_for_string(GLib.ChecksumType.SHA256, JSON.stringify(projectId), -1)
  return `${readable}_${checksum}`
}

/**
 * The saves of a project as files: `<slot>.json`, and `<slot>.json.bak`, the
 * one before it. A new save is written beside them, flushed to the disk and
 * then renamed over the old one, so whatever goes wrong and whenever, the
 * slot holds the old save or the new one. Design:
 * `docs/concepts/save-record.md` § The save store.
 */
export class FileSaveStore implements SaveStore {
  private readonly folder: string

  constructor(
    private readonly projectId: string,
    root: string = savesRoot(),
    private readonly files: SaveFileOps = saveFileOps,
  ) {
    this.folder = GLib.build_filenamev([root, saveFolderName(projectId)])
  }

  async list(): Promise<SaveSlotInfo[]> {
    const slots: SaveSlotInfo[] = []
    // One after the other: only one record is in memory at a time.
    for (const slotId of SAVE_SLOT_IDS) {
      const readOlder = async () => this.parse(await this.stored(this.olderPath(slotId)))
      slots.push(await slotInfo(slotId, await this.read(slotId), readOlder))
    }
    return slots
  }

  async read(slotId: SaveSlotId): Promise<ParsedSaveFile | null> {
    return this.parse(await this.stored(this.path(slotId)))
  }

  async write(slotId: SaveSlotId, file: SaveFile, replace?: SaveWrite): Promise<SaveWrite> {
    const text = slotText(file, this.projectId)
    if (text === null) return SaveWrite.Failed
    return this.inTurn(slotId, async () => {
      const path = this.path(slotId)
      const stored = await this.stored(path)
      const content = this.parse(stored)
      const refusal = writeRefusal(content, replace)
      if (refusal) return refusal
      try {
        // Only a save that loads is worth being the older copy.
        if (typeof stored === 'string' && content && 'file' in content) await this.put(this.olderPath(slotId), stored)
        await this.put(path, text)
        return SaveWrite.Written
      } catch (error) {
        console.warn(`[save-store] slot ${slotId} could not be written:`, error)
        return SaveWrite.Failed
      }
    })
  }

  async restoreOlder(slotId: SaveSlotId): Promise<boolean> {
    return this.inTurn(slotId, async () => {
      const older = await this.stored(this.olderPath(slotId))
      if (typeof older !== 'string' || !mayRestoreOlder(await this.read(slotId), this.parse(older))) return false
      try {
        await this.put(this.path(slotId), older)
        return true
      } catch (error) {
        console.warn(`[save-store] the older copy of slot ${slotId} could not be put back:`, error)
        return false
      }
    })
  }

  async remove(slotId: SaveSlotId): Promise<boolean> {
    return this.inTurn(slotId, async () => {
      try {
        // The older copy first: cut off in between, the save itself is still there.
        await this.files.remove(this.olderPath(slotId))
        await this.files.remove(this.path(slotId))
        return true
      } catch (error) {
        console.warn(`[save-store] slot ${slotId} could not be emptied:`, error)
        return false
      }
    })
  }

  private parse(stored: string | null | false): ParsedSaveFile | null {
    return parseSlot(stored, this.projectId)
  }

  /** The text of a file, `null` for none, `false` for something that is there and cannot be read. */
  private async stored(path: string): Promise<string | null | false> {
    try {
      return await this.files.read(path)
    } catch (error) {
      console.warn(`[save-store] ${GLib.path_get_basename(path)} could not be read:`, error)
      return false
    }
  }

  /** Write aside, flush, rename. The name aside is this write's own, so another process cannot mix into it. */
  private async put(path: string, text: string): Promise<void> {
    const aside = `${path}.${GLib.uuid_string_random()}.part`
    try {
      await this.files.writeFlushed(aside, text)
      await this.files.rename(aside, path)
    } catch (error) {
      await this.files.remove(aside).catch(() => undefined)
      throw error
    }
  }

  private path(slotId: SaveSlotId): string {
    return GLib.build_filenamev([this.folder, `${slotId}.json`])
  }

  private olderPath(slotId: SaveSlotId): string {
    return `${this.path(slotId)}.bak`
  }

  private inTurn<T>(slotId: SaveSlotId, task: () => Promise<T>): Promise<T> {
    const path = this.path(slotId)
    const queue = queues.get(path) ?? new SerialQueue()
    queues.set(path, queue)
    return queue.run(task)
  }
}
