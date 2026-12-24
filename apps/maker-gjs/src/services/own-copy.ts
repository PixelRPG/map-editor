/**
 * A shipped game is only ever played with as a copy of one's own, in
 * `<documents>/PixelRPG/<name>`: what a child breaks there, the next copy
 * brings back. Nothing here writes into an existing folder.
 */

import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import { copyNumber, folderNameFor, GAMES_FOLDER, numberedGameDir } from './new-game-folder.ts'
import { hasProjectFile, removeTree, scaffoldProjectFrom } from './project-scaffold.ts'

/** Numbers taken in the games folder, by a game or by anything else of that name. */
function takenNumbers(documents: string, name: string): number[] {
  const root = Gio.File.new_for_path(GLib.build_filenamev([documents, GAMES_FOLDER]))
  if (!root.query_exists(null)) return []
  const enumerator = root.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null)
  const numbers: number[] = []
  try {
    for (let info = enumerator.next_file(null); info !== null; info = enumerator.next_file(null)) {
      const number = copyNumber(info.get_name(), name)
      if (number !== null) numbers.push(number)
    }
  } finally {
    enumerator.close(null)
  }
  return numbers
}

/** The newest copy's folder, or `null` when there is none yet. */
export function findOwnCopy(documents: string, name: string): string | null {
  const newestFirst = takenNumbers(documents, name).sort((a, b) => b - a)
  const dirs = newestFirst.map((number) => numberedGameDir(documents, name, number))
  return dirs.find(hasProjectFile) ?? null
}

/**
 * Copy `sourceDir` to a new folder numbered above every taken one, so it is
 * the one {@link findOwnCopy} answers next. The files are gathered under a
 * hidden name and renamed once complete: a copy that fails, or is cut off,
 * must not be taken for the person's game later. `null` when it failed.
 */
export function makeOwnCopy(sourceDir: string, documents: string, name: string): string | null {
  try {
    const target = numberedGameDir(documents, name, Math.max(0, ...takenNumbers(documents, name)) + 1)
    const partial = GLib.build_filenamev([
      documents,
      GAMES_FOLDER,
      `.${folderNameFor(name)}.partial-${GLib.uuid_string_random()}`,
    ])
    if (scaffoldProjectFrom(sourceDir, partial)) {
      // Without OVERWRITE a move onto something that appeared meanwhile fails.
      Gio.File.new_for_path(partial).move(
        Gio.File.new_for_path(target),
        Gio.FileCopyFlags.NO_FALLBACK_FOR_MOVE,
        null,
        null,
      )
      return target
    }
    removeTree(partial)
  } catch (error) {
    console.warn(`[OwnCopy] Failed to copy ${sourceDir}:`, error)
  }
  return null
}
