/** A run with others on the disk and on the bus. The bus is one of its own, so nothing is said on the one of the desktop. */

import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import { describe, expect, it, on } from '@gjsify/unit'

import { gameAt, newRunId, RunFilesOnDisk, RunNamesOnBus } from './run-files.ts'
import { saveFileOps } from './save-file-ops.ts'

const modeOf = (path: string) => {
  const info = Gio.File.new_for_path(path).query_info('unix::mode', Gio.FileQueryInfoFlags.NONE, null)
  return (info.get_attribute_uint32('unix::mode') & 0o777).toString(8)
}
const isThere = (path: string) => GLib.file_test(path, GLib.FileTest.EXISTS)

export default async () => {
  await on('Gjs', async () => {
    await describe('a run with others on the disk', async () => {
      const folder = GLib.build_filenamev([GLib.dir_make_tmp('runs-XXXXXX'), 'pixelrpg-maker', 'runs'])
      const files = new RunFilesOnDisk(() => folder)
      const at = (...names: string[]) => GLib.build_filenamev([folder, ...names])

      await it('can be read by this user alone, also after it was written anew', async () => {
        const id = newRunId()
        for (const text of ['one', 'two']) {
          await files.write(id, 'run.json', text)
          expect([await files.read(id, 'run.json'), modeOf(at(id, 'run.json'))]).toStrictEqual([text, '600'])
        }
        expect([modeOf(folder), modeOf(at(id))]).toStrictEqual(['700', '700'])
        expect(await files.ids()).toStrictEqual([id])
        await files.remove(id)
        await files.remove(id)
        expect([await files.ids(), isThere(at(id))]).toStrictEqual([[], false])
      })

      await it('is as it was before when the app goes away in the middle of writing', async () => {
        const id = newRunId()
        await files.write(id, 'save.json', 'the one before')
        const cut = new RunFilesOnDisk(() => folder, {
          ...saveFileOps,
          writeFlushed: async (path, text, isPrivate) => {
            await saveFileOps.writeFlushed(path, text.slice(0, 5), isPrivate)
            throw new Error('gone')
          },
        })
        await cut.write(id, 'save.json', 'the new one').catch(() => undefined)
        expect(await files.read(id, 'save.json')).toBe('the one before')
        // What was left beside it is in nobody's way.
        await files.write(id, 'save.json', 'the next one')
        expect(await files.read(id, 'save.json')).toBe('the next one')
        await cut.write(id, 'save.json', 'the last one').catch(() => undefined)
        await files.remove(id)
        expect(isThere(at(id))).toBe(false)
      })

      await it('is not mixed up with anything else that lies there', async () => {
        GLib.mkdir_with_parents(at('something'), 0o700)
        expect(await files.ids()).toStrictEqual([])
        expect(await new RunFilesOnDisk(() => at('nowhere')).ids()).toStrictEqual([])
      })
    })

    await describe('the game a run is of', async () => {
      await it('is told by the project file, if there is one', async () => {
        const file = GLib.build_filenamev([GLib.dir_make_tmp('game-XXXXXX'), 'game-project.json'])
        expect(await gameAt(file)).toBe(null)
        for (const [text, id] of [
          ['{"id":"garden"}', 'garden'],
          ['{"id":7}', null],
          ['{"id', null],
          ['null', null],
        ] as const) {
          GLib.file_set_contents(file, text)
          expect(await gameAt(file)).toBe(id)
        }
      })
    })

    await describe('the name of a run that is on', async () => {
      await it('belongs to one app, and is free again as soon as that one is gone', async () => {
        const server = Gio.TestDBus.new(Gio.TestDBusFlags.NONE)
        server.up()
        const flags = Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION
        const app = () => {
          const bus = Gio.DBusConnection.new_for_address_sync(server.get_bus_address() ?? '', flags, null, null)
          bus.set_exit_on_close(false)
          return { bus, names: new RunNamesOnBus('org.pixelrpg.maker', () => bus) }
        }
        const [first, second] = [app(), app()]
        const id = newRunId()
        expect(await second.names.isTaken(id)).toBe(false)
        expect([await first.names.claim(id), await first.names.claim(id)]).toStrictEqual([true, true])
        expect([await second.names.isTaken(id), await second.names.claim(id)]).toStrictEqual([true, false])
        await first.names.release(id)
        expect(await second.names.isTaken(id)).toBe(false)
        await first.names.claim(id)
        first.bus.close_sync(null)
        expect([await second.names.isTaken(id), await second.names.claim(id)]).toStrictEqual([false, true])
        // Without a bus nobody can tell, so it counts as one that is on.
        expect([await first.names.isTaken(id), await first.names.claim(id)]).toStrictEqual([true, false])
        second.bus.close_sync(null)
        server.down()
      })
    })
  })
}
