import { describe, expect, it } from '@gjsify/unit'
import type { SaveFile } from '../format/save-file.ts'
import { emptySaveRecord, SAVE_RECORD_VERSION } from '../format/save-record.ts'
import { MemorySaveStore, memorySaves } from './memory-save-store.ts'
import { parseSlot, SAVE_SLOT_IDS, SaveWrite } from './save-store.ts'

const save = (mapName: string, schemaVersion = SAVE_RECORD_VERSION): SaveFile => ({
  projectId: 'p',
  projectName: 'P',
  savedAt: '2026-01-02T03:04:05.000Z',
  mapName,
  playTimeMs: 1,
  playerId: 'local',
  record: { ...emptySaveRecord(), schemaVersion },
})

export default async () => {
  await describe('saves in memory', async () => {
    await it('gives back a copy of what was written, and lists every slot', async () => {
      const store = new MemorySaveStore('p')
      const file = save('here')
      expect(await store.write('2', file)).toBe(SaveWrite.Written)
      file.record.world.flags.later = true
      expect(await store.read('2')).toStrictEqual({ file: save('here') })
      expect(await store.read('1')).toBe(null)
      const list = await store.list()
      expect(list.map(({ slotId }) => slotId)).toStrictEqual([...SAVE_SLOT_IDS])
      expect(list.map(({ kind }) => kind)).toStrictEqual(['empty', 'ok', 'empty', 'empty'])
    })

    await it('tells the text of every save that was written, and of no other', async () => {
      const texts: string[] = []
      const store = memorySaves((text) => texts.push(text))('p')
      await store?.write('auto', save('garden'))
      await store?.write('1', save('newer', SAVE_RECORD_VERSION + 1))
      await store?.write('1', save('refused'))
      expect(texts.map((text) => JSON.parse(text).mapName)).toStrictEqual(['garden', 'newer'])
      expect(parseSlot(texts[0] ?? null, 'p')).toStrictEqual({ file: save('garden') })
    })

    await it('writes over a newer save only when told so, and never a save of another project', async () => {
      const store = new MemorySaveStore('p')
      await store.write('1', save('newer', SAVE_RECORD_VERSION + 1))
      expect(await store.write('1', save('mine'))).toBe(SaveWrite.HoldsNewer)
      expect(await store.write('1', save('mine'), SaveWrite.HoldsDamaged)).toBe(SaveWrite.HoldsNewer)
      expect(await store.write('1', save('mine'), SaveWrite.HoldsNewer)).toBe(SaveWrite.Written)
      expect(await store.write('1', { ...save('x'), projectId: 'q' })).toBe(SaveWrite.Failed)
      // Nothing in it is damaged, so there is nothing to put back.
      expect(await store.restoreOlder('1')).toBe(false)
      expect(await store.remove('1')).toBe(true)
      expect(await store.read('1')).toBe(null)
    })

    await it('is one store per project for as long as the host keeps it', async () => {
      const saves = memorySaves()
      await saves('p')?.write('1', save('here'))
      expect((await saves('p')?.list())?.[0].kind).toBe('ok')
      expect((await saves('q')?.list())?.[0].kind).toBe('empty')
      expect((await memorySaves()('p')?.list())?.[0].kind).toBe('empty')
    })
  })
}
