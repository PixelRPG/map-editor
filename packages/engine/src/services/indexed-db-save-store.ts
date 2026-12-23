import type { ParsedSaveFile } from '../format/save-file.ts'
import {
  mayRestoreOlder,
  parseSlot,
  SAVE_SLOT_IDS,
  type SaveSlotId,
  type SaveSlotInfo,
  type SaveStore,
  SaveWrite,
  slotInfo,
  slotText,
  writeRefusal,
} from './save-store.ts'

const DATABASE = 'pixelrpg-saves'
const SAVES = 'saves'

/**
 * The saves of a project in the browser; `null` where the page has no
 * IndexedDB. A slot is a text under the key `[projectId, slotId]`, its older
 * copy one under `[projectId, slotId, 'older']`: a key of parts cannot run
 * into another project's, whatever is in the id.
 */
export function indexedDbSaveStore(projectId: string, factory: IDBFactory | null = pageIndexedDb()): SaveStore | null {
  return factory && new IndexedDbSaveStore(projectId, factory)
}

/** Merely asking for it throws in a sandboxed frame. */
function pageIndexedDb(): IDBFactory | null {
  try {
    return globalThis.indexedDB ?? null
  } catch {
    return null
  }
}

/**
 * Every write is one transaction, which the browser applies whole or not at
 * all and in turn with those of other tabs. So the check of what the slot
 * holds, the older copy and the new save cannot come apart.
 */
class IndexedDbSaveStore implements SaveStore {
  constructor(
    private readonly projectId: string,
    private readonly factory: IDBFactory,
  ) {}

  async list(): Promise<SaveSlotInfo[]> {
    const slots: SaveSlotInfo[] = []
    // One after the other: only one record is in memory at a time.
    for (const slotId of SAVE_SLOT_IDS) {
      slots.push(await slotInfo(slotId, await this.read(slotId), () => this.parsed(this.olderKey(slotId))))
    }
    return slots
  }

  read(slotId: SaveSlotId): Promise<ParsedSaveFile | null> {
    return this.parsed(this.key(slotId))
  }

  private async parsed(key: string[]): Promise<ParsedSaveFile | null> {
    try {
      const stored = await this.transact<unknown>('readonly', (saves, answer) => {
        const request = saves.get(key)
        request.onsuccess = () => answer(request.result)
      })
      return parseSlot(stored, this.projectId)
    } catch (error) {
      console.warn(`[save-store] slot ${key[1]} could not be read:`, error)
      // Not a text: there may be a save, and nobody can say what it is.
      return parseSlot(false, this.projectId)
    }
  }

  async write(slotId: SaveSlotId, file: Parameters<SaveStore['write']>[1], replace?: SaveWrite): Promise<SaveWrite> {
    const text = slotText(file, this.projectId)
    if (text === null) return SaveWrite.Failed
    try {
      return await this.transact<SaveWrite>('readwrite', (saves, answer) => {
        const request = saves.get(this.key(slotId))
        request.onsuccess = () => {
          const content = parseSlot(request.result, this.projectId)
          const refusal = writeRefusal(content, replace)
          if (refusal) return answer(refusal)
          if (content && 'file' in content) saves.put(request.result, this.olderKey(slotId))
          saves.put(text, this.key(slotId))
          answer(SaveWrite.Written)
        }
      })
    } catch (error) {
      console.warn(`[save-store] slot ${slotId} could not be written:`, error)
      return SaveWrite.Failed
    }
  }

  async restoreOlder(slotId: SaveSlotId): Promise<boolean> {
    try {
      return await this.transact<boolean>('readwrite', (saves, answer) => {
        const current = saves.get(this.key(slotId))
        const older = saves.get(this.olderKey(slotId))
        older.onsuccess = () => {
          const [content, copy] = [current, older].map(({ result }) => parseSlot(result, this.projectId))
          const may = mayRestoreOlder(content, copy)
          if (may) saves.put(older.result, this.key(slotId))
          answer(may)
        }
      })
    } catch (error) {
      console.warn(`[save-store] the older copy of slot ${slotId} could not be put back:`, error)
      return false
    }
  }

  async remove(slotId: SaveSlotId): Promise<boolean> {
    try {
      return await this.transact<boolean>('readwrite', (saves, answer) => {
        saves.delete(this.olderKey(slotId))
        saves.delete(this.key(slotId))
        answer(true)
      })
    } catch (error) {
      console.warn(`[save-store] slot ${slotId} could not be emptied:`, error)
      return false
    }
  }

  private key(slotId: SaveSlotId): string[] {
    return [this.projectId, slotId]
  }

  private olderKey(slotId: SaveSlotId): string[] {
    return [...this.key(slotId), 'older']
  }

  /** Run `work` in one transaction. Its answer counts only once the transaction is on disk. */
  private async transact<T>(
    mode: IDBTransactionMode,
    work: (saves: IDBObjectStore, answer: (value: T) => void) => void,
  ): Promise<T> {
    const db = await this.open()
    try {
      return await new Promise<T>((resolve, reject) => {
        const transaction = db.transaction(SAVES, mode, { durability: 'strict' })
        let answered: { value: T } | null = null
        transaction.oncomplete = () => (answered ? resolve(answered.value) : reject(new Error('no answer')))
        transaction.onabort = () => reject(transaction.error)
        work(transaction.objectStore(SAVES), (value) => {
          answered = { value }
        })
      })
    } finally {
      db.close()
    }
  }

  private open(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const request = this.factory.open(DATABASE, 1)
      request.onupgradeneeded = () => request.result.createObjectStore(SAVES)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  }
}
