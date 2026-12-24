/**
 * What may be done to a whole game from the first screen. Only ever to a
 * folder the app made itself, one per game under `<documents>/PixelRPG`: a
 * folder somebody chose may hold anything besides the game.
 */

import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import type { GameProjectData } from '@pixelrpg/engine'
import { folderNameFor, GAMES_FOLDER, nextFreeGameDir } from './new-game-folder.ts'
import { newProjectId } from './new-project-id.ts'
import { removeTree, scaffoldProjectFrom } from './project-scaffold.ts'
import { duplicateMapName } from './project-store-maps.ts'

const PROJECT_FILE = 'game-project.json'

/** Where the app puts games when nobody picked a folder. */
export function documentsDir(): string {
  return GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_DOCUMENTS) ?? GLib.get_home_dir()
}

function isRealFolder(path: string): boolean {
  const type = Gio.File.new_for_path(path).query_file_type(Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null)
  return type === Gio.FileType.DIRECTORY
}

/** Whether the project file is that of a game in a folder the app made: a real one, right in the games folder. */
export function isOwnGame(projectPath: string, documents = documentsDir()): boolean {
  const dir = GLib.path_get_dirname(projectPath)
  return (
    GLib.path_get_basename(projectPath) === PROJECT_FILE &&
    // Compared as text: a path with `..` in it is not one the app wrote.
    dir === GLib.build_filenamev([documents, GAMES_FOLDER, GLib.path_get_basename(dir)]) &&
    !GLib.path_get_basename(dir).startsWith('.') &&
    isRealFolder(dir)
  )
}

/** The name in a game's own file; `null` when it is gone or broken. */
export function readGameName(projectPath: string): string | null {
  try {
    const project: unknown = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(projectPath)[1]))
    const name = (project as { name?: unknown } | null)?.name
    return typeof name === 'string' && name.trim() ? name : null
  } catch {
    return null
  }
}

/** `Copy of <name>`; a copy of a copy is numbered instead of being called a copy twice. */
export function gameCopyName(name: string, taken: readonly string[], template: string): string {
  const [before, after = ''] = template.split('%s')
  const isCopy = name.length > before.length + after.length && name.startsWith(before) && name.endsWith(after)
  const original = isCopy ? name.slice(before.length, name.length - after.length) : name
  return duplicateMapName(original, taken, template)
}

/**
 * Copy the game to a folder of its own and call the copy `name`. It gets an
 * id of its own, so it begins without the saves of the original. Gathered
 * under a hidden name first, so a copy that is cut off is never taken for a
 * game. Answers its project file, `null` when it failed and nothing is left.
 */
export function copyGame(projectPath: string, documents: string, name: string): string | null {
  const exists = (path: string) => GLib.file_test(path, GLib.FileTest.EXISTS)
  const target = nextFreeGameDir(documents, name, exists)
  const partial = GLib.build_filenamev([
    documents,
    GAMES_FOLDER,
    `.${folderNameFor(name)}.partial-${GLib.uuid_string_random()}`,
  ])
  try {
    if (!scaffoldProjectFrom(GLib.path_get_dirname(projectPath), partial)) throw new Error('not every file was copied')
    const file = GLib.build_filenamev([partial, PROJECT_FILE])
    const project = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(file)[1])) as GameProjectData
    project.id = newProjectId()
    project.name = name
    project.properties = { ...project.properties, gameTitle: name }
    GLib.file_set_contents(file, `${JSON.stringify(project, null, 2)}\n`)
    // Without OVERWRITE a move onto something that appeared meanwhile fails.
    Gio.File.new_for_path(partial).move(
      Gio.File.new_for_path(target),
      Gio.FileCopyFlags.NO_FALLBACK_FOR_MOVE,
      null,
      null,
    )
    return GLib.build_filenamev([target, PROJECT_FILE])
  } catch (error) {
    console.warn(`[OwnGames] Could not copy ${projectPath}:`, error)
    removeTree(partial)
    return null
  }
}

/** Put a game's folder in the bin of the system. Never erases: `false` when there is no bin, and the game stays. */
export function binGame(projectPath: string, trash = (dir: Gio.File) => dir.trash(null)): boolean {
  try {
    return trash(Gio.File.new_for_path(GLib.path_get_dirname(projectPath)))
  } catch (error) {
    console.warn(`[OwnGames] Could not move ${projectPath} to the bin:`, error)
    return false
  }
}
