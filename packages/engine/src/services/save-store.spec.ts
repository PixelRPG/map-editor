/** What every store decides the same way: the card of a slot, and when a write must leave it alone. */

import { describe, expect, it } from '@gjsify/unit'
import { SaveDamage, type SaveFile, serializeSaveFile } from '../format/save-file.ts'
import { emptySaveRecord, SAVE_RECORD_VERSION } from '../format/save-record.ts'
import { parseSlot, SaveWrite, slotInfo, slotText, writeRefusal } from './save-store.ts'

const header = {
  projectId: 'game',
  projectName: 'Game',
  savedAt: '2026-01-02T03:04:05Z',
  mapName: 'Cave',
  playTimeMs: 5,
  playerId: 'ana',
}
const save = (schemaVersion = SAVE_RECORD_VERSION): SaveFile => ({
  ...header,
  record: { ...emptySaveRecord(), schemaVersion },
})
const slot = (file: SaveFile) => parseSlot(serializeSaveFile(file), 'game')

export default async () => {
  await describe('save store — the card of a slot', async () => {
    await it('shows the header and nothing else of the file', async () => {
      const file = { ...save(), later: { big: true } } as SaveFile
      expect(slotInfo('1', slot(file))).toStrictEqual({ slotId: '1', kind: 'ok', header: { ...header, newer: false } })
    })

    await it('says when a newer build wrote it, when it is empty and why it does not load', async () => {
      const newer = slotInfo('2', slot(save(SAVE_RECORD_VERSION + 1)))
      expect(newer.kind === 'ok' && newer.header.newer).toBe(true)
      expect(slotInfo('3', parseSlot(undefined, 'game'))).toStrictEqual({ slotId: '3', kind: 'empty' })
      const damaged = { slotId: 'auto', kind: 'damaged' }
      expect(slotInfo('auto', parseSlot('', 'game'))).toStrictEqual({ ...damaged, damage: SaveDamage.Empty })
      expect(slotInfo('auto', parseSlot(false, 'game'))).toStrictEqual({ ...damaged, damage: SaveDamage.Unreadable })
    })
  })

  await describe('save store — writing over what is there', async () => {
    await it('goes ahead on an empty slot and over a save of this build', async () => {
      expect(writeRefusal(null)).toBe(null)
      expect(writeRefusal(slot(save()))).toBe(null)
    })

    await it('needs the word for exactly what the slot holds', async () => {
      const newer = slot(save(SAVE_RECORD_VERSION + 1))
      const damaged = parseSlot('{', 'game')
      expect(writeRefusal(newer)).toBe(SaveWrite.HoldsNewer)
      expect(writeRefusal(newer, SaveWrite.HoldsDamaged)).toBe(SaveWrite.HoldsNewer)
      expect(writeRefusal(newer, SaveWrite.HoldsNewer)).toBe(null)
      expect(writeRefusal(damaged)).toBe(SaveWrite.HoldsDamaged)
      expect(writeRefusal(damaged, SaveWrite.HoldsNewer)).toBe(SaveWrite.HoldsDamaged)
      expect(writeRefusal(damaged, SaveWrite.HoldsDamaged)).toBe(null)
    })

    await it('has no text for a file that could not be loaded again', async () => {
      expect(slotText(save(), 'game')).toBe(serializeSaveFile(save()))
      expect(slotText(save(), 'other')).toBe(null)
      expect(slotText({ ...save(), record: null as never }, 'game')).toBe(null)
      const loop: Record<string, unknown> = {}
      loop.self = loop
      expect(slotText({ ...save(), loop } as unknown as SaveFile, 'game')).toBe(null)
    })
  })
}
