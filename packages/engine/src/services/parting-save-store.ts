import type { ParsedSaveFile, SaveFile } from '../format/save-file.ts'
import {
  parseSlot,
  SAVE_SLOT_IDS,
  type SaveSlotId,
  type SaveSlotInfo,
  type SaveStore,
  SaveWrite,
  slotText,
} from './save-store.ts'

/** Where a page can put a text down at once, and find it on its next visit: `localStorage`. */
export type PartingShelf = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

interface Parting {
  readonly slotId: SaveSlotId
  readonly text: string
  readonly replace?: SaveWrite
}

/**
 * A store that takes time, for a page that has none left. A browser may end a
 * page it closes before a transaction is through (measured in Chrome: 9 of 24
 * times), so what is saved while the page goes is also put on a shelf that
 * answers at once. If it is still there on the next visit, it goes into its
 * slot before anybody looks, by the rules of every other write.
 */
export class PartingSaveStore implements SaveStore {
  private taking: Promise<void> | null = null

  constructor(
    private readonly store: SaveStore,
    private readonly projectId: string,
    private readonly shelf: PartingShelf,
    private readonly isLeaving: () => boolean,
  ) {}

  get isForTestRun(): boolean | undefined {
    return this.store.isForTestRun
  }

  async list(): Promise<SaveSlotInfo[]> {
    await this.takeIn()
    return this.store.list()
  }

  async read(slotId: SaveSlotId): Promise<ParsedSaveFile | null> {
    await this.takeIn()
    return this.store.read(slotId)
  }

  async restoreOlder(slotId: SaveSlotId): Promise<boolean> {
    await this.takeIn()
    return this.store.restoreOlder(slotId)
  }

  async remove(slotId: SaveSlotId): Promise<boolean> {
    await this.takeIn()
    return this.store.remove(slotId)
  }

  async write(slotId: SaveSlotId, file: SaveFile, replace?: Parameters<SaveStore['write']>[2]): Promise<SaveWrite> {
    // Nothing may be waited for before it is on the shelf.
    const put = this.isLeaving() ? this.putDown(slotId, file, replace) : null
    if (!put) await this.takeIn()
    const result = await this.store.write(slotId, file, replace)
    if (put && result !== SaveWrite.Failed) this.clear(put)
    return result
  }

  private putDown(slotId: SaveSlotId, file: SaveFile, replace?: SaveWrite): string | null {
    const text = slotText(file, this.projectId)
    if (text === null) return null
    const put = JSON.stringify({ slotId, text, replace } satisfies Parting)
    try {
      this.shelf.setItem(this.key, put)
      return put
    } catch {
      // Full or forbidden: the store itself may still be quick enough.
      return null
    }
  }

  private takeIn(): Promise<void> {
    this.taking ??= this.moveIntoSlot().finally(() => {
      this.taking = null
    })
    return this.taking
  }

  private async moveIntoSlot(): Promise<void> {
    const put = this.look()
    if (put === null) return
    const parting = partingOf(put)
    const content = parting && parseSlot(parting.text, this.projectId)
    if (parting && content && 'file' in content) {
      const now = await this.store.read(parting.slotId)
      const isNews = !now || !('file' in now) || timeOf(content.file) > timeOf(now.file)
      const replace = parting.replace as Parameters<SaveStore['write']>[2]
      if (isNews && (await this.store.write(parting.slotId, content.file, replace)) === SaveWrite.Failed) return
    }
    this.clear(put)
  }

  /** Only what was looked at: another tab may have put its own there since. */
  private clear(put: string): void {
    if (this.look() === put) this.shelf.removeItem(this.key)
  }

  private look(): string | null {
    try {
      return this.shelf.getItem(this.key)
    } catch {
      return null
    }
  }

  private get key(): string {
    return `pixelrpg-parting-save/${this.projectId}`
  }
}

const timeOf = ({ savedAt }: SaveFile): number => Date.parse(savedAt ?? '') || 0

function partingOf(put: string): Parting | null {
  try {
    const parting = JSON.parse(put) as Partial<Parting> | null
    const isWhole = typeof parting?.text === 'string' && SAVE_SLOT_IDS.includes(parting.slotId as SaveSlotId)
    return isWhole ? (parting as Parting) : null
  } catch {
    return null
  }
}
