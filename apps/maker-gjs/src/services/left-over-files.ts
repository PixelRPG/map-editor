/**
 * Pictures and sounds that a game no longer uses. While it is open they stay,
 * for Undo and for the others in a session. The next time it is opened alone
 * they move to the cache of the app, and are gone from there after a month.
 */

import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import { removeTree } from './project-scaffold.ts'

/** Only names this app gives, with the mark made of what is in the file. All else belongs to the person. */
const OWN_FILES: Readonly<Record<string, RegExp>> = {
  ui: /^skin-[0-9a-f]{16}\.png$/,
  title: /^picture-[0-9a-f]{16}\.png$/,
  sounds: /^[a-z0-9-]+-[0-9a-f]{16}\.(ogg|wav|mp3|flac|opus)$/,
}

const DAY = 24 * 60 * 60

/** Younger than this, a file may belong to work that is not finished. */
const LEFT_ALONE = DAY

const KEPT_DAYS = 30

const ATTRIBUTES = 'standard::name,standard::type,time::modified,time::changed'

function entriesOf(dir: string): Gio.FileInfo[] {
  if (!GLib.file_test(dir, GLib.FileTest.IS_DIR)) return []
  const list = Gio.File.new_for_path(dir).enumerate_children(ATTRIBUTES, Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null)
  const infos: Gio.FileInfo[] = []
  for (let info = list.next_file(null); info; info = list.next_file(null)) infos.push(info)
  list.close(null)
  return infos
}

const pathIn = (...parts: string[]) => GLib.build_filenamev(parts)

const leftOverRoot = () => pathIn(GLib.get_user_cache_dir(), 'pixelrpg-maker', 'left-over')

/** The text of every JSON file under `dir`. Throws when one cannot be read: it may name anything. */
function* textsIn(dir: string): Generator<string> {
  for (const info of entriesOf(dir)) {
    const path = pathIn(dir, info.get_name())
    if (GLib.file_test(path, GLib.FileTest.IS_DIR)) {
      if (info.get_file_type() !== Gio.FileType.DIRECTORY) throw new Error(`${info.get_name()} leads elsewhere`)
      yield* textsIn(path)
    } else if (path.toLowerCase().endsWith('.json')) {
      yield new TextDecoder().decode(GLib.file_get_contents(path)[1])
    }
  }
}

/** The app's own files in the game at `gameDir` that nothing in it names, relative to it. */
export function leftOverFiles(gameDir: string, now: number): string[] {
  const found = new Map<string, string>()
  for (const [folder, isOwn] of Object.entries(OWN_FILES)) {
    const dir = pathIn(gameDir, folder)
    if (GLib.file_test(dir, GLib.FileTest.IS_SYMLINK)) continue
    for (const info of entriesOf(dir)) {
      const name = info.get_name()
      // A copied file keeps its old date; when it came here is in the other one.
      const at = Math.max(info.get_attribute_uint64('time::modified'), info.get_attribute_uint64('time::changed'))
      if (info.get_file_type() !== Gio.FileType.REGULAR || !isOwn.test(name) || now - at < LEFT_ALONE) continue
      found.set(name, `${folder}/${name}`)
    }
  }
  if (found.size === 0) return []
  // In the text, not in what was read from it: a file that is broken or unknown here counts too.
  for (const text of textsIn(gameDir)) {
    for (const name of [...found.keys()]) if (text.includes(name)) found.delete(name)
  }
  return [...found.values()]
}

/** Move what the game at `gameDir` no longer uses out of it. `now` in seconds. Never throws. */
export function putLeftOversAway(gameDir: string, now = Date.now() / 1000): void {
  try {
    dropOld(now)
    const mark = GLib.compute_checksum_for_string(GLib.ChecksumType.SHA256, gameDir, -1)?.slice(0, 8) ?? ''
    const day = new Date(now * 1000).toISOString().slice(0, 10)
    const target = pathIn(leftOverRoot(), day, `${GLib.path_get_basename(gameDir)}-${mark}`)
    for (const file of leftOverFiles(gameDir, now)) {
      const to = pathIn(target, file)
      GLib.mkdir_with_parents(GLib.path_get_dirname(to), 0o700)
      // The same name is the same content, so one that is there already is no loss.
      const flags = Gio.FileCopyFlags.OVERWRITE | Gio.FileCopyFlags.NOFOLLOW_SYMLINKS
      Gio.File.new_for_path(pathIn(gameDir, file)).move(Gio.File.new_for_path(to), flags, null, null)
    }
  } catch (error) {
    console.warn('[LeftOverFiles] Could not put away what the game no longer uses:', error)
  }
}

function dropOld(now: number): void {
  for (const info of entriesOf(leftOverRoot())) {
    const day = info.get_name()
    if (info.get_file_type() !== Gio.FileType.DIRECTORY || !/^\d{4}-\d{2}-\d{2}$/.test(day)) continue
    if (now - Date.parse(day) / 1000 > KEPT_DAYS * DAY) removeTree(pathIn(leftOverRoot(), day))
  }
}
