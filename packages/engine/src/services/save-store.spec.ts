/** What every store decides the same way: the card of a slot, and when a write must leave it alone. */

import { describe, expect, it } from '@gjsify/unit'
import { SaveDamage, type SaveFile, serializeSaveFile } from '../format/save-file.ts'
import { emptySaveRecord, SAVE_RECORD_VERSION } from '../format/save-record.ts'
import { mayRestoreOlder, namedSlots, parseSlot, SaveWrite, slotInfo, slotText, writeRefusal } from './save-store.ts'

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
const none = async () => null
const slot = (file: SaveFile) => parseSlot(serializeSaveFile(file), 'game')

export default async () => {
  await describe('save store — the card of a slot', async () => {
    await it('shows the header and nothing else of the file', async () => {
      const file = { ...save(), later: { big: true } } as SaveFile
      expect(await slotInfo('1', slot(file), none)).toStrictEqual({
        slotId: '1',
        kind: 'ok',
        header: { ...header, newer: false },
      })
    })

    await it('calls the map as the game calls it now, in every language, and as the file does when it is gone', async () => {
      const file = save()
      file.record.players.ana = { mapId: 'cave' } as never
      const slots = [await slotInfo('1', slot(file), none), await slotInfo('2', slot(save()), none)]
      const now = { en: 'Deep cave', de: 'Tiefe Höhle' }
      const names = (mapTitle: (id: string) => typeof now | undefined) =>
        namedSlots(slots, { mapTitle }).map((one) => one.kind === 'ok' && one.header.mapName)
      expect(names((id) => (id === 'cave' ? now : undefined))).toStrictEqual([now, 'Cave'])
      expect(names(() => undefined)).toStrictEqual(['Cave', 'Cave'])
    })

    await it('says when a newer build wrote it, when it is empty and why it does not load', async () => {
      const newer = await slotInfo('2', slot(save(SAVE_RECORD_VERSION + 1)), none)
      expect(newer.kind === 'ok' && newer.header.newer).toBe(true)
      expect(await slotInfo('3', parseSlot(undefined, 'game'), none)).toStrictEqual({ slotId: '3', kind: 'empty' })
      const damaged = { slotId: 'auto', kind: 'damaged', older: null }
      expect(await slotInfo('auto', parseSlot('', 'game'), none)).toStrictEqual({
        ...damaged,
        damage: SaveDamage.Empty,
      })
      expect(await slotInfo('auto', parseSlot(false, 'game'), none)).toStrictEqual({
        ...damaged,
        damage: SaveDamage.Unreadable,
      })
    })

    await it('asks for the older copy of a damaged slot only, and shows it when it loads', async () => {
      let asked = 0
      const older = (content: ReturnType<typeof parseSlot>) => async () => {
        asked++
        return content
      }
      await slotInfo('1', slot(save()), older(slot(save())))
      await slotInfo('1', null, older(slot(save())))
      expect(asked).toBe(0)
      const damaged = { slotId: '1', kind: 'damaged', damage: SaveDamage.Unreadable }
      const broken = parseSlot('{', 'game')
      expect(await slotInfo('1', broken, older(slot(save())))).toStrictEqual({
        ...damaged,
        older: { ...header, newer: false },
      })
      expect(await slotInfo('1', broken, older(broken))).toStrictEqual({ ...damaged, older: null })
      expect(asked).toBe(2)
    })

    await it('puts the older copy back only where the save does not load and the copy does', async () => {
      const [good, broken] = [slot(save()), parseSlot('{', 'game')]
      expect(mayRestoreOlder(broken, good)).toBe(true)
      for (const [content, older] of [
        [good, good],
        [null, good],
        [broken, broken],
        [broken, null],
      ]) {
        expect(mayRestoreOlder(content, older)).toBe(false)
      }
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
