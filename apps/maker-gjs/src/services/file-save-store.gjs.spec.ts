/**
 * The saves on a real directory, a new one per case and never the user's.
 * The cut-off cases run the real steps and stop after each in turn, as a
 * killed process would. GJS only: the node target stubs `gi`.
 */

import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import { describe, expect, it, on } from '@gjsify/unit'
import {
  emptySaveRecord,
  SaveDamage,
  type SaveFile,
  type SaveStore,
  SaveWrite,
  serializeSaveFile,
} from '@pixelrpg/engine'
import { FileSaveStore, saveFolderName, savesRoot } from './file-save-store.ts'
import { type SaveFileOps, saveFileOps } from './save-file-ops.ts'

const save = (mapName: string, schemaVersion = 2, projectId = 'game'): SaveFile => ({
  projectId,
  projectName: 'Game',
  savedAt: null,
  mapName,
  playTimeMs: 0,
  playerId: null,
  record: { ...emptySaveRecord(), schemaVersion },
})

const join = (...parts: string[]) => GLib.build_filenamev(parts)
const put = (path: string, text: string | Uint8Array) => {
  GLib.mkdir_with_parents(GLib.path_get_dirname(path), 0o700)
  GLib.file_set_contents(path, text)
}

function names(folder: string): string[] {
  const found: string[] = []
  const entries = Gio.File.new_for_path(folder).enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null)
  for (let info = entries.next_file(null); info; info = entries.next_file(null)) found.push(info.get_name())
  return found.sort()
}

function removeTree(path: string): void {
  const file = Gio.File.new_for_path(path)
  if (file.query_file_type(Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null) === Gio.FileType.DIRECTORY) {
    for (const name of names(path)) removeTree(join(path, name))
  }
  file.delete(null)
}

async function inFolder(test: (root: string) => Promise<void>): Promise<void> {
  const root = GLib.dir_make_tmp('pixelrpg-saves-XXXXXX')
  try {
    await test(root)
  } finally {
    removeTree(root)
  }
}

async function mapIn(store: SaveStore): Promise<string | null> {
  const content = await store.read('1')
  return content && 'file' in content ? content.file.mapName : null
}

const mapInFile = async (path: string) => JSON.parse((await saveFileOps.read(path)) ?? '{}').mapName

/** The real steps up to number `last`; that one stops half way or just before it is done, and nothing works after it. */
function diesAt(last: number): { ops: SaveFileOps; steps: () => number } {
  let count = 0
  const step = async (done: () => Promise<void>, half?: () => Promise<void>) => {
    count++
    if (count < last) return done()
    if (count === last) await half?.()
    throw new Error('killed')
  }
  return {
    steps: () => count,
    ops: {
      read: saveFileOps.read,
      writeFlushed: (path, text) =>
        step(
          () => saveFileOps.writeFlushed(path, text),
          () => saveFileOps.writeFlushed(path, text.slice(0, text.length / 2)),
        ),
      rename: (from, to) => step(() => saveFileOps.rename(from, to)),
      remove: (path) => step(() => saveFileOps.remove(path)),
    },
  }
}

export default async () => {
  await on('Gjs', async () => {
    await describe('save folder', async () => {
      const ids = [
        ...['game', 'Game', 'GAME', 'a/b', 'a_b', 'a-b', 'ab', 'a b', '..', '.', '', '/', '/etc', '../../x', 'a\\b'],
        ...[
          'x\0',
          'x\0y',
          '\ud800',
          '\ufffd',
          'ä',
          'a\u0308',
          'con.',
          'x'.repeat(64),
          'x'.repeat(65),
          'x'.repeat(5000),
        ],
      ]

      await it('is one plain name for any id', async () => {
        for (const id of ids) expect(/^[a-z0-9_-]{1,100}$/.test(saveFolderName(id))).toBe(true)
        expect(saveFolderName('zelda-like')).toBe('zelda-like')
      })

      await it('is never shared, not even with the name another id was given', async () => {
        const all = [...ids, ...ids.map(saveFolderName)]
        const different = new Set(all)
        expect(new Set([...different].map(saveFolderName)).size).toBe(different.size)
      })

      await it('is in the user data folder, and strange ids stay inside it', async () => {
        expect(savesRoot()).toBe(join(GLib.get_user_data_dir(), 'pixelrpg', 'saves'))
        await inFolder(async (root) => {
          for (const id of ids) {
            expect(await new FileSaveStore(id, join(root, 'saves')).write('1', save(id, 2, id))).toBe(SaveWrite.Written)
          }
          for (const id of ids) expect(await mapIn(new FileSaveStore(id, join(root, 'saves')))).toBe(id)
          expect(names(root)).toStrictEqual(['saves'])
          expect(names(join(root, 'saves'))).toHaveLength(ids.length)
        })
      })
    })

    await describe('file save store', async () => {
      await it('writes, lists, reads and empties a slot', async () => {
        await inFolder(async (root) => {
          const store = new FileSaveStore('game', root)
          expect((await store.list()).map(({ kind }) => kind)).toStrictEqual(['empty', 'empty', 'empty', 'empty'])
          expect(names(root)).toStrictEqual([])
          expect(await store.write('1', save('Cäve'))).toBe(SaveWrite.Written)
          expect(await store.read('1')).toStrictEqual({ file: save('Cäve') })
          expect(await store.write('1', save('Wood'))).toBe(SaveWrite.Written)
          expect(names(join(root, 'game'))).toStrictEqual(['1.json', '1.json.bak'])
          expect(await mapInFile(join(root, 'game', '1.json.bak'))).toBe('Cäve')
          expect(await store.remove('1')).toBe(true)
          expect(names(join(root, 'game'))).toStrictEqual([])
          expect(await store.remove('1')).toBe(true)
        })
      })

      await it('shows the good slots beside anything strange in the folder', async () => {
        await inFolder(async (root) => {
          const store = new FileSaveStore('game', root)
          const at = (name: string) => join(root, 'game', name)
          await store.write('2', save('Cave'))
          put(at('1.json'), new Uint8Array([0xff, 0xfe, 0x00]))
          GLib.mkdir_with_parents(join(at('3.json'), 'inside'), 0o700)
          put(at('auto.json'), serializeSaveFile(save('Elsewhere', 2, 'other')))
          for (const name of ['4.json', '1.json.x.part', 'notes.txt', '.hidden']) put(at(name), '{')
          const slots = await store.list()
          expect(slots.map(({ kind }) => kind)).toStrictEqual(['damaged', 'ok', 'damaged', 'damaged'])
          expect(slots.map((slot) => slot.kind === 'damaged' && slot.damage)).toStrictEqual([
            SaveDamage.Unreadable,
            false,
            SaveDamage.Unreadable,
            SaveDamage.OtherGame,
          ])
        })
      })

      await it('does not wait for a pipe that has the name of a save', async () => {
        await inFolder(async (root) => {
          GLib.mkdir_with_parents(join(root, 'game'), 0o700)
          const made = Gio.Subprocess.new(['mkfifo', join(root, 'game', '1.json')], Gio.SubprocessFlags.NONE)
          expect(made.wait_check(null)).toBe(true)
          expect((await new FileSaveStore('game', root).list())[0].kind).toBe('damaged')
        })
      })

      await it('writes over a newer or a damaged save only when told so', async () => {
        await inFolder(async (root) => {
          const store = new FileSaveStore('game', root)
          const path = join(root, 'game', '1.json')
          await store.write('1', save('Later', 9))
          expect(await store.write('1', save('Now'))).toBe(SaveWrite.HoldsNewer)
          expect(await mapIn(store)).toBe('Later')
          expect(await store.write('1', save('Now'), SaveWrite.HoldsNewer)).toBe(SaveWrite.Written)
          expect(await mapIn(store)).toBe('Now')
          put(path, '{"cut')
          expect(await store.write('1', save('Again'))).toBe(SaveWrite.HoldsDamaged)
          expect(await saveFileOps.read(path)).toBe('{"cut')
          expect(await store.write('1', save('Again'), SaveWrite.HoldsDamaged)).toBe(SaveWrite.Written)
          // The damaged file did not take the place of the older copy.
          expect(await mapInFile(`${path}.bak`)).toBe('Later')
        })
      })

      await it('shows the older copy of a damaged slot and puts it back', async () => {
        await inFolder(async (root) => {
          const store = new FileSaveStore('game', root)
          const path = join(root, 'game', '1.json')
          const older = async () => {
            const [first] = await store.list()
            return first.kind === 'damaged' ? (first.older?.mapName ?? null) : first.kind
          }
          await store.write('1', save('Old'))
          await store.write('1', save('New'))
          expect(await store.restoreOlder('1')).toBe(false)
          expect(await mapIn(store)).toBe('New')
          put(path, '{"cut')
          expect(await older()).toBe('Old')
          expect(await store.restoreOlder('1')).toBe(true)
          expect(await mapIn(store)).toBe('Old')
          expect(await mapInFile(`${path}.bak`)).toBe('Old')
          put(path, '{"cut')
          put(`${path}.bak`, '{"cut too')
          expect(await older()).toBe(null)
          expect(await store.restoreOlder('1')).toBe(false)
          expect(await saveFileOps.read(path)).toBe('{"cut')
          expect(await store.restoreOlder('2')).toBe(false)
        })
      })

      await it('keeps the older copy when a new game starts on a damaged slot', async () => {
        await inFolder(async (root) => {
          const store = new FileSaveStore('game', root)
          const path = join(root, 'game', '1.json')
          await store.write('1', save('Old'))
          await store.write('1', save('New'))
          put(path, '{"cut')
          expect(await store.write('1', save('Fresh'), SaveWrite.HoldsDamaged)).toBe(SaveWrite.Written)
          expect(await mapInFile(`${path}.bak`)).toBe('Old')
        })
      })
    })

    await describe('file save store — a write that fails', async () => {
      await it('leaves a save that loads, wherever it is cut off', async () => {
        let cutOff = 0
        for (let last = 1; ; last++) {
          let written = false
          await inFolder(async (root) => {
            const before = new FileSaveStore('game', root)
            await before.write('1', save('Older'))
            await before.write('1', save('Old'))
            const { ops, steps } = diesAt(last)
            const result = await new FileSaveStore('game', root, ops).write('1', save('New'))
            written = result === SaveWrite.Written
            if (!written) expect(steps() >= last).toBe(true)
            expect(await mapIn(before)).toBe(written ? 'New' : 'Old')
            const older = await mapInFile(join(root, 'game', '1.json.bak'))
            expect(older === 'Old' || (!written && older === 'Older')).toBe(true)
            expect((await before.list()).map(({ kind }) => kind)).toStrictEqual(['ok', 'empty', 'empty', 'empty'])
            // What the cut left behind is in nobody's way.
            expect(await before.write('1', save('Next'))).toBe(SaveWrite.Written)
            expect(await mapIn(before)).toBe('Next')
          })
          if (written) break
          cutOff++
        }
        // Aside and rename, for the older copy and for the save.
        expect(cutOff).toBe(4)
      })

      await it('keeps the save when it is emptied only half way', async () => {
        await inFolder(async (root) => {
          const store = new FileSaveStore('game', root)
          await store.write('1', save('Older'))
          await store.write('1', save('Old'))
          for (const last of [1, 2]) {
            expect(await new FileSaveStore('game', root, diesAt(last).ops).remove('1')).toBe(false)
            expect(await mapIn(store)).toBe('Old')
          }
        })
      })

      await it('leaves the damaged file or the older copy in the slot, wherever putting it back is cut off', async () => {
        for (const last of [1, 2, 3]) {
          await inFolder(async (root) => {
            const store = new FileSaveStore('game', root)
            const path = join(root, 'game', '1.json')
            await store.write('1', save('Old'))
            await store.write('1', save('New'))
            put(path, '{"cut')
            const done = await new FileSaveStore('game', root, diesAt(last).ops).restoreOlder('1')
            expect(done).toBe(last === 3)
            if (!done) expect(await saveFileOps.read(path)).toBe('{"cut')
            expect(await mapInFile(`${path}.bak`)).toBe('Old')
            expect(done || (await store.restoreOlder('1'))).toBe(true)
            expect(await mapIn(store)).toBe('Old')
          })
        }
      })

      await it('says so when the disk refuses, and cleans up after itself', async () => {
        await inFolder(async (root) => {
          put(join(root, 'file'), 'x')
          expect(await new FileSaveStore('game', join(root, 'file')).write('1', save('New'))).not.toBe(
            SaveWrite.Written,
          )
          const store = new FileSaveStore('game', root)
          await store.write('1', save('Old'))
          // A folder where the older copy goes: the rename fails, for root too.
          GLib.mkdir_with_parents(join(root, 'game', '1.json.bak', 'inside'), 0o700)
          expect(await store.write('1', save('New'))).toBe(SaveWrite.Failed)
          expect(await mapIn(store)).toBe('Old')
          expect(names(join(root, 'game'))).toStrictEqual(['1.json', '1.json.bak'])
        })
      })

      await it('refuses a file this project could not load, and touches nothing', async () => {
        await inFolder(async (root) => {
          const store = new FileSaveStore('game', root)
          expect(await store.write('1', save('Cave', 2, 'other'))).toBe(SaveWrite.Failed)
          expect(names(root)).toStrictEqual([])
        })
      })
    })

    await describe('file save store — at the same time', async () => {
      await it('takes writes in turn, each as it was when it was asked for', async () => {
        await inFolder(async (root) => {
          const [one, two] = [new FileSaveStore('game', root), new FileSaveStore('game', root)]
          const file = save('')
          const writes = Array.from({ length: 12 }, (_, i) => {
            file.mapName = `map ${i}`
            return (i % 2 ? one : two).write('1', file)
          })
          file.mapName = 'too late'
          for (const result of await Promise.all(writes)) expect(result).toBe(SaveWrite.Written)
          expect(await mapIn(one)).toBe('map 11')
          expect(await mapInFile(join(root, 'game', '1.json.bak'))).toBe('map 10')
          expect(names(join(root, 'game'))).toStrictEqual(['1.json', '1.json.bak'])
        })
      })

      await it('gives a reader the old save or the new one, whole', async () => {
        await inFolder(async (root) => {
          const store = new FileSaveStore('game', root)
          const big = (name: string): SaveFile => {
            const file = save(name)
            for (let i = 0; i < 5000; i++) file.record.world.flags[`flag ${i}`] = name
            return file
          }
          await store.write('1', big('map 0'))
          let writing = true
          const writes = (async () => {
            for (let i = 1; i <= 15; i++) await store.write('1', big(`map ${i}`))
            writing = false
          })()
          const seen = new Set<string>()
          while (writing) {
            const content = await store.read('1')
            if (!content || !('file' in content)) throw new Error('a read found no save')
            const { mapName, record } = content.file
            expect(Object.values(record.world.flags).every((value) => value === mapName)).toBe(true)
            seen.add(mapName)
          }
          await writes
          expect(seen.size > 1).toBe(true)
        })
      })
    })
  })
}
