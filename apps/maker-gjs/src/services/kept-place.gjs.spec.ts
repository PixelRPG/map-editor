import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import { describe, expect, it, on } from '@gjsify/unit'

import { KeptPlaceFile } from './kept-place.ts'

const PLACE = { code: 'k7m2p9qr', who: 'Mia', ticket: 'ticket-1', heardAt: 1_000_000 }

export default async () => {
  await on('Gjs', async () => {
    await describe('the place in a friend’s run, on the disk', async () => {
      const folder = GLib.dir_make_tmp('place-XXXXXX')
      const file = GLib.build_filenamev([folder, 'below', 'place.json'])
      const store = () => new KeptPlaceFile(() => file)

      await it('is there after the app was closed, and gone once it is given up', async () => {
        expect(store().get()).toBe(null)
        store().keep(PLACE)
        store().keep({ ...PLACE, heardAt: 1_010_000 })
        expect(store().get()).toStrictEqual({ ...PLACE, heardAt: 1_010_000 })
        store().forget()
        store().forget()
        expect([store().get(), GLib.file_test(file, GLib.FileTest.EXISTS)]).toStrictEqual([null, false])
      })

      await it('can be read by this user alone, also after it was written anew', async () => {
        for (const heardAt of [1, 2]) {
          store().keep({ ...PLACE, heardAt })
          const info = Gio.File.new_for_path(file).query_info('unix::mode', Gio.FileQueryInfoFlags.NONE, null)
          expect((info.get_attribute_uint32('unix::mode') & 0o777).toString(8)).toBe('600')
        }
      })

      await it('is none when the file says nonsense', async () => {
        for (const text of [
          '',
          '{',
          'null',
          '[]',
          '{"code":1,"ticket":"a","heardAt":1}',
          '{"code":"a","ticket":1,"heardAt":1}',
          '{"code":"a","ticket":"b"}',
        ]) {
          GLib.file_set_contents(file, text)
          expect(store().get()).toBe(null)
        }
        GLib.file_set_contents(file, JSON.stringify({ ...PLACE, who: 7 }))
        expect(store().get()?.who).toBe(null)
      })
    })
  })
}
