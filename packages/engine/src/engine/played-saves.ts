/** The saves of a played project, for specs: in memory, and answering when the spec says so. */

import type { SaveFile } from '../format/save-file.ts'
import { emptyPlayerRecord, emptySaveRecord } from '../format/save-record.ts'
import { MemorySaveStore } from '../services/memory-save-store.ts'
import type { SaveSlotId, SaveSlotInfo } from '../services/save-store.ts'

const realTimeout = globalThis.setTimeout
export const settled = () => new Promise<void>((resolve) => realTimeout(resolve, 0))

/** Real saves whose list can be held back, fail, or be damaged. */
export class Saves extends MemorySaveStore {
  public hold = false
  public broken = false
  public readonly damaged = new Set<SaveSlotId>()
  /** The damaged ones with an older copy, and whether that can be put back. */
  public readonly olderCopies = new Map<SaveSlotId, boolean>()
  public lists = 0
  private readonly held: (() => void)[] = []

  override async list(): Promise<SaveSlotInfo[]> {
    this.lists++
    if (this.broken) throw new Error('a store must not do this')
    if (this.hold) await new Promise<void>((resolve) => this.held.push(resolve))
    return (await super.list()).map((slot) => {
      const { slotId } = slot
      if (!this.damaged.has(slotId)) return slot
      const older = slot.kind === 'ok' && this.olderCopies.has(slotId) ? slot.header : null
      return { slotId, kind: 'damaged', damage: 'unreadable', older } as SaveSlotInfo
    })
  }

  override async restoreOlder(slotId: SaveSlotId): Promise<boolean> {
    if (this.hold) await new Promise<void>((resolve) => this.held.push(resolve))
    return this.olderCopies.get(slotId) === true && this.damaged.delete(slotId)
  }

  async release(): Promise<void> {
    for (const answer of this.held.splice(0)) answer()
    await settled()
  }
}

/** Put a save into its slot: on the cave at (4, 3), taken on a day of January, with as much gold as the day has. */
export async function putSave(
  store: Saves,
  slotId: SaveSlotId,
  day: number,
  edit?: (file: SaveFile) => void,
): Promise<void> {
  const file: SaveFile = {
    projectId: 'p',
    projectName: 'P',
    savedAt: new Date(Date.UTC(2026, 0, day)).toISOString(),
    mapName: 'Cave',
    playTimeMs: 60_000,
    playerId: 'local',
    record: emptySaveRecord(),
  }
  const stands = { mapId: 'cave', tileX: 4, tileY: 3, facing: 'left', gold: day } as const
  file.record.players.local = { ...emptyPlayerRecord(), ...stands }
  edit?.(file)
  if ((await store.write(slotId, file)) !== 'written') throw new Error('the save of the spec is not one')
}

/** Timers go off when the spec says so. */
export async function withTimers(run: (pass: (ms: number) => Promise<void>) => Promise<void>): Promise<void> {
  const timers: { at: number; go: () => void }[] = []
  let now = 0
  globalThis.setTimeout = ((go: () => void, ms = 0) => timers.push({ at: now + ms, go })) as never
  try {
    await run(async (ms) => {
      now += ms
      for (const timer of timers.filter(({ at }) => at <= now)) {
        timers.splice(timers.indexOf(timer), 1)
        timer.go()
      }
      await settled()
    })
  } finally {
    globalThis.setTimeout = realTimeout
  }
}
