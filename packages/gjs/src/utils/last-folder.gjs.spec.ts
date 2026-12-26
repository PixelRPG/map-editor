import Gio from '@girs/gio-2.0'
import type Gtk from '@girs/gtk-4.0'
import { describe, expect, it } from '@gjsify/unit'
import { type FileFor, openWhereLast, rememberFolder } from './last-folder.ts'

/** Where a window for files of this kind opens; `null` = GTK chooses. */
function opensIn(what: FileFor): string | null {
  let folder: string | null = null
  const dialog = {
    set_initial_folder: (at: Gio.File) => {
      folder = at.get_path()
    },
  }
  openWhereLast(dialog as Pick<Gtk.FileDialog, 'set_initial_folder'>, what)
  return folder
}

export default async () => {
  await describe('the window for files', async () => {
    await it('opens where the last file of its kind came from', async () => {
      rememberFolder(Gio.File.new_for_path('/music/birds.ogg'), 'sounds')
      expect(opensIn('sounds')).toBe('/music')
      expect(opensIn('games')).toBe(null)
      rememberFolder(null, 'sounds')
      expect(opensIn('sounds')).toBe('/music')
    })
  })
}
