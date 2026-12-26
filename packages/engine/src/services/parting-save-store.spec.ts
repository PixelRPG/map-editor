import { describe, expect, it } from '@gjsify/unit'
import type { SaveFile } from '../format/save-file.ts'
import { emptySaveRecord } from '../format/save-record.ts'
import { MemorySaveStore } from './memory-save-store.ts'
import { PartingSaveStore } from './parting-save-store.ts'
import { SaveWrite } from './save-store.ts'

const save = (mapName: string, minute: number): SaveFile => ({
  projectId: 'p',
  projectName: 'Game',
  savedAt: new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString(),
  mapName,
  playTimeMs: 0,
  playerId: null,
  record: emptySaveRecord(),
})

/** A page whose store is never through with a write while the page goes. */
function visit(slots = new MemorySaveStore('p')) {
  const texts = new Map<string, string>()
  const page = { leaves: false }
  const shelf = {
    getItem: (key: string) => texts.get(key) ?? null,
    setItem: (key: string, text: string) => void texts.set(key, text),
    removeItem: (key: string) => void texts.delete(key),
  }
  const store = new PartingSaveStore(slots, 'p', shelf, () => page.leaves)
  return {
    page,
    slots,
    store,
    texts,
    cutOff(file: SaveFile) {
      const { write } = slots
      slots.write = () => new Promise<SaveWrite>(() => {})
      page.leaves = true
      void store.write('auto', file)
      Object.assign(slots, { write })
      page.leaves = false
    },
    async map() {
      const content = await store.read('auto')
      return content && 'file' in content ? content.file.mapName : null
    },
  }
}

export default async () => {
  await describe('a save of a page that goes', async () => {
    await it('is in its slot on the next visit, also when the store was cut off', async () => {
      const { cutOff, map, store, texts } = visit()
      await store.write('auto', save('Meadow', 1))
      cutOff(save('Lake', 2))
      expect(texts.size).toBe(1)
      expect((await store.list()).map(({ kind }) => kind).includes('ok')).toBe(true)
      expect([await map(), texts.size]).toStrictEqual(['Lake', 0])
    })

    await it('leaves nothing behind when the store was quick enough', async () => {
      const { map, page, store, texts } = visit()
      page.leaves = true
      expect(await store.write('auto', save('Meadow', 1))).toBe(SaveWrite.Written)
      expect([await map(), texts.size]).toStrictEqual(['Meadow', 0])
    })

    await it('does not take the place of a later one, nor is it trusted', async () => {
      const { cutOff, map, slots, store, texts } = visit()
      cutOff(save('Lake', 2))
      await slots.write('auto', save('Hill', 3))
      expect([await map(), texts.size]).toStrictEqual(['Hill', 0])
      cutOff(save('Lake', 4))
      for (const key of [...texts.keys()]) texts.set(key, '{"slotId":"auto","text":"{"}')
      expect([await map(), texts.size]).toStrictEqual(['Hill', 0])
      expect(await store.write('1', save('Hill', 5))).toBe(SaveWrite.Written)
    })
  })
}
