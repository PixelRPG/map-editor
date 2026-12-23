/**
 * The browser store on a real IndexedDB. Neither GJS nor Node has one: there
 * this only checks that such a host cannot save. `npm run test:browser` in
 * this package runs the rest in a headless Chrome.
 */

import { describe, expect, it, on } from '@gjsify/unit'
import { SaveDamage, type SaveFile } from '../format/save-file.ts'
import { emptySaveRecord } from '../format/save-record.ts'
import { indexedDbSaveStore } from './indexed-db-save-store.ts'
import { type SaveStore, SaveWrite } from './save-store.ts'

const save = (projectId: string, mapName: string, schemaVersion = 2): SaveFile => ({
  projectId,
  projectName: 'Game',
  savedAt: null,
  mapName,
  playTimeMs: 0,
  playerId: null,
  record: { ...emptySaveRecord(), schemaVersion },
})

function open(projectId: string): SaveStore {
  const store = indexedDbSaveStore(projectId)
  if (!store) throw new Error('no IndexedDB')
  return store
}

async function mapIn(store: SaveStore, slotId: '1' | '2' = '1'): Promise<string | null> {
  const content = await store.read(slotId)
  return content && 'file' in content ? content.file.mapName : null
}

/** Reach past the store, as another build or a broken disk would. */
async function raw<T>(work: (saves: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('pixelrpg-saves')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  const request = work(db.transaction('saves', 'readwrite').objectStore('saves'))
  await new Promise((resolve) => {
    request.transaction!.oncomplete = resolve
  })
  db.close()
  return request.result
}

export default async () => {
  await on(['Gjs', 'Node.js'], async () => {
    await it('says that a host without IndexedDB cannot save', async () => {
      expect(indexedDbSaveStore('game', null)).toBe(null)
      if (!('indexedDB' in globalThis)) expect(indexedDbSaveStore('game')).toBe(null)
    })
  })

  await on('Browser', async () => {
    await describe('IndexedDB save store', async () => {
      await it('writes, lists, reads and empties a slot', async () => {
        const store = open('a')
        expect((await store.list()).map(({ kind }) => kind)).toStrictEqual(['empty', 'empty', 'empty', 'empty'])
        expect(await store.write('1', save('a', 'Cave'))).toBe(SaveWrite.Written)
        expect(await store.read('1')).toStrictEqual({ file: save('a', 'Cave') })
        expect((await store.list()).map(({ kind }) => kind)).toStrictEqual(['ok', 'empty', 'empty', 'empty'])
        expect(await store.write('1', save('a', 'Wood'))).toBe(SaveWrite.Written)
        expect(JSON.parse(await raw((saves) => saves.get(['a', '1', 'older']))).mapName).toBe('Cave')
        expect(await store.remove('1')).toBe(true)
        expect(await store.read('1')).toBe(null)
        expect(await raw((saves) => saves.count())).toBe(0)
      })

      await it('keeps projects apart, whatever their ids look like', async () => {
        const ids = ['x', 'X', 'x/1', 'x,1', '../x', '', '\ud800', '\ufffd', 'x\0', '__proto__']
        for (const id of ids) expect(await open(id).write('1', save(id, `of ${id}`))).toBe(SaveWrite.Written)
        for (const id of ids) expect(await mapIn(open(id))).toBe(`of ${id}`)
        expect(await raw((saves) => saves.count())).toBe(ids.length)
      })

      await it('shows a broken slot and the good ones beside it', async () => {
        const store = open('broken')
        await store.write('2', save('broken', 'Cave'))
        await raw((saves) => saves.put({ not: 'a text' }, ['broken', '1']))
        await raw((saves) => saves.put('{"cut', ['broken', '3']))
        const slots = await store.list()
        expect(slots.map(({ kind }) => kind)).toStrictEqual(['damaged', 'ok', 'damaged', 'empty'])
        expect(slots[0].kind === 'damaged' && slots[0].damage).toBe(SaveDamage.Unreadable)
      })

      await it('writes over a newer or a damaged save only when told so', async () => {
        const store = open('newer')
        await store.write('1', save('newer', 'Later', 9))
        expect(await store.write('1', save('newer', 'Now'))).toBe(SaveWrite.HoldsNewer)
        expect(await mapIn(store)).toBe('Later')
        expect(await store.write('1', save('newer', 'Now'), SaveWrite.HoldsNewer)).toBe(SaveWrite.Written)
        expect(await mapIn(store)).toBe('Now')
        await raw((saves) => saves.put('', ['newer', '1']))
        expect(await store.write('1', save('newer', 'Again'))).toBe(SaveWrite.HoldsDamaged)
        expect(await store.write('1', save('newer', 'Again'), SaveWrite.HoldsDamaged)).toBe(SaveWrite.Written)
        // The damaged file did not take the place of the older copy.
        expect(JSON.parse(await raw((saves) => saves.get(['newer', '1', 'older']))).mapName).toBe('Later')
      })

      await it('puts the older copy back into a damaged slot, and nowhere else', async () => {
        const store = open('older')
        const older = async () => {
          const [first] = await store.list()
          return first.kind === 'damaged' ? (first.older?.mapName ?? null) : first.kind
        }
        await store.write('1', save('older', 'Old'))
        await store.write('1', save('older', 'New'))
        expect(await store.restoreOlder('1')).toBe(false)
        expect(await mapIn(store)).toBe('New')
        await raw((saves) => saves.put('{"cut', ['older', '1']))
        expect(await older()).toBe('Old')
        expect(await store.restoreOlder('1')).toBe(true)
        expect(await mapIn(store)).toBe('Old')
        await raw((saves) => saves.put('{"cut', ['older', '1', 'older']))
        await raw((saves) => saves.put('{"cut', ['older', '1']))
        expect(await older()).toBe(null)
        expect(await store.restoreOlder('1')).toBe(false)
        expect(await store.restoreOlder('2')).toBe(false)
      })

      await it('takes writes of two stores in turn, and a read gets one of them whole', async () => {
        const [one, two] = [open('turns'), open('turns')]
        const names = Array.from({ length: 20 }, (_, i) => `map ${i}`)
        const writes = names.map((name, i) => (i % 2 ? one : two).write('1', save('turns', name)))
        const seen = await Promise.all(names.map(() => mapIn(one)))
        expect(new Set(await Promise.all(writes))).toStrictEqual(new Set([SaveWrite.Written]))
        for (const name of seen) expect(name === null || names.includes(name)).toBe(true)
        const older = JSON.parse(await raw((saves) => saves.get(['turns', '1', 'older']))).mapName
        expect(names.includes((await mapIn(one)) ?? '')).toBe(true)
        expect(older === (await mapIn(one))).toBe(false)
      })

      await it('leaves both copies as they were when the transaction breaks off half way', async () => {
        const store = open('abort')
        await store.write('1', save('abort', 'Old'))
        await store.write('1', save('abort', 'Good'))
        const put = IDBObjectStore.prototype.put
        let calls = 0
        IDBObjectStore.prototype.put = function (...args: Parameters<typeof put>) {
          const request = put.apply(this, args)
          if (++calls === 2) this.transaction.abort()
          return request
        }
        try {
          expect(await store.write('1', save('abort', 'Lost'))).toBe(SaveWrite.Failed)
        } finally {
          IDBObjectStore.prototype.put = put
        }
        expect(calls).toBe(2)
        expect(await mapIn(store)).toBe('Good')
        expect(JSON.parse(await raw((saves) => saves.get(['abort', '1', 'older']))).mapName).toBe('Old')
      })

      await it('answers, and does not throw, when the database cannot be opened', async () => {
        const broken = {
          open() {
            throw new DOMException('no', 'SecurityError')
          },
        } as unknown as IDBFactory
        const store = indexedDbSaveStore('a', broken)
        if (!store) throw new Error('no store')
        expect((await store.list()).map(({ kind }) => kind)).toStrictEqual(Array(4).fill('damaged'))
        expect(await store.write('1', save('a', 'Cave'))).toBe(SaveWrite.Failed)
        expect(await store.remove('1')).toBe(false)
        expect(await store.restoreOlder('1')).toBe(false)
      })
    })
  })
}
