/**
 * The games of a person that are in the bin of their computer, and the way back.
 *
 * GIO can put a folder there, but it has no way back without the daemon behind
 * `trash:///`, which the Flatpak cannot reach. The bin is two folders though,
 * as the FreeDesktop trash specification has it, and those the app may read and
 * write: `files/` with what was deleted, `info/` with where it was and when.
 */

import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'

import { deleteFile, fileExists } from './file-io.ts'
import { fileIdentity, isPlaceOfOwnGame, isRealFolder } from './own-game-files.ts'
import { foldersIn } from './project-scaffold.ts'

const PROJECT_FILE = 'game-project.json'

/** One bin. `top`: what the paths in it are relative to; the bin at home has whole ones. */
export interface Bin {
  readonly dir: string
  readonly top: string | null
}

export interface BinnedGame {
  /** Its folder in the bin. */
  readonly dir: string
  /** Its project file there. */
  readonly path: string
  /** Its project file before it was deleted. */
  readonly from: string
  readonly deletedAt: number
  /** What the bin says about it; goes when the game goes back. */
  readonly note: string
}

const deviceOf = (path: string): number | null => {
  try {
    const info = Gio.File.new_for_path(path).query_info('unix::device', Gio.FileQueryInfoFlags.NONE, null)
    return info.get_attribute_uint32('unix::device')
  } catch {
    return null
  }
}

/** The topmost folder of the disk that `path` is on. */
function topOf(path: string): string {
  const device = deviceOf(path)
  let top = path
  for (let up = GLib.path_get_dirname(top); up !== top && deviceOf(up) === device; up = GLib.path_get_dirname(up)) {
    top = up
  }
  return top
}

/** Where a game out of `documents` can have gone: the bin at home, or that of another disk. */
export function binsFor(documents: string): Bin[] {
  // In the Flatpak the bin is the one of the computer, and not in the folder the app has for itself.
  const isSandbox = fileExists('/.flatpak-info')
  const home = isSandbox
    ? (GLib.getenv('HOST_XDG_DATA_HOME') ?? GLib.build_filenamev([GLib.get_home_dir(), '.local', 'share']))
    : GLib.get_user_data_dir()
  const user = Gio.Credentials.new().get_unix_user()
  const top = topOf(documents)
  return [
    { dir: GLib.build_filenamev([home, 'Trash']), top: null },
    { dir: GLib.build_filenamev([top, '.Trash', String(user)]), top },
    { dir: GLib.build_filenamev([top, `.Trash-${user}`]), top },
  ]
}

function readNote(path: string): { from: string; deletedAt: number } | null {
  try {
    const note = GLib.KeyFile.new()
    note.load_from_file(path, GLib.KeyFileFlags.NONE)
    const from = GLib.uri_unescape_string(note.get_value('Trash Info', 'Path'), null)
    const deletedAt = Date.parse(note.get_value('Trash Info', 'DeletionDate'))
    return from ? { from, deletedAt: Number.isNaN(deletedAt) ? 0 : deletedAt } : null
  } catch {
    return null
  }
}

/** The games that were deleted, the last one first. Only those the app keeps the folder of itself. */
export function binnedGames(documents: string, bins = binsFor(documents)): BinnedGame[] {
  const found = bins.flatMap(({ dir: bin, top }) =>
    foldersIn(GLib.build_filenamev([bin, 'files'])).flatMap((name): BinnedGame[] => {
      const dir = GLib.build_filenamev([bin, 'files', name])
      const path = GLib.build_filenamev([dir, PROJECT_FILE])
      if (!fileExists(path) || !isRealFolder(dir)) return []
      const note = GLib.build_filenamev([bin, 'info', `${name}.trashinfo`])
      const said = readNote(note)
      if (!said) return []
      const place = top === null || said.from.startsWith('/') ? said.from : GLib.build_filenamev([top, said.from])
      const from = GLib.build_filenamev([place, PROJECT_FILE])
      return isPlaceOfOwnGame(from, documents) ? [{ dir, path, from, deletedAt: said.deletedAt, note }] : []
    }),
  )
  return found.sort((one, other) => other.deletedAt - one.deletedAt)
}

/** The deleted game whose project file has this {@link fileIdentity}: the bin may call the folder differently, but it is the same one. */
export function binnedAs(identity: string | null, games: readonly BinnedGame[]): BinnedGame | null {
  return (identity !== null && games.find(({ path }) => fileIdentity(path) === identity)) || null
}

/**
 * Put a game back where it was. Is another one there by now, it gets a folder
 * beside it with a number: nothing is ever written over. Answers its project
 * file, `null` when it could not be moved and still is in the bin.
 */
export function takeOutOfBin({ dir, from, note }: BinnedGame): string | null {
  const place = GLib.path_get_dirname(from)
  let target = place
  for (let n = 2; GLib.file_test(target, GLib.FileTest.EXISTS); n++) target = `${place} ${n}`
  try {
    GLib.mkdir_with_parents(GLib.path_get_dirname(target), 0o755)
    // Without OVERWRITE a move onto something that appeared meanwhile fails.
    Gio.File.new_for_path(dir).move(Gio.File.new_for_path(target), Gio.FileCopyFlags.NO_FALLBACK_FOR_MOVE, null, null)
  } catch (error) {
    console.warn(`[GameBin] Could not take ${dir} out of the bin:`, error)
    return null
  }
  deleteFile(note)
  return GLib.build_filenamev([target, PROJECT_FILE])
}
