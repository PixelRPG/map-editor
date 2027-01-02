import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import type { SoundShelf } from '@pixelrpg/engine'

/** One folder for each app that runs, or the second would empty the one of the first. */
const ownFolder = () =>
  GLib.build_filenamev([
    GLib.get_user_cache_dir(),
    'pixelrpg-maker',
    'friends-sounds',
    Gio.Application.get_default()?.get_application_id() ?? 'pixelrpg',
  ])

let isEmptied = false
let count = 0

/**
 * The sounds of a run that somebody else leads, as files for as long as it lasts: music is streamed, and nothing here
 * streams out of memory. The names are made here. What an app that crashed has left goes with the first shelf of the next one.
 */
export function friendsSounds(folder = ownFolder()): SoundShelf {
  if (!isEmptied) emptyFriendsSounds(folder)
  isEmptied = true
  const files: string[] = []
  return {
    keep(bytes) {
      const file = GLib.build_filenamev([folder, `${++count}`])
      GLib.mkdir_with_parents(folder, 0o700)
      GLib.file_set_contents(file, bytes)
      files.push(file)
      return file
    },
    clear() {
      for (const file of files.splice(0)) GLib.unlink(file)
    },
  }
}

export function emptyFriendsSounds(folder: string): void {
  if (!GLib.file_test(folder, GLib.FileTest.IS_DIR)) return
  const dir = GLib.Dir.open(folder, 0)
  for (let name = dir.read_name(); name !== null; name = dir.read_name())
    GLib.unlink(GLib.build_filenamev([folder, name]))
  dir.close()
}
