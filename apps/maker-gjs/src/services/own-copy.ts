/**
 * A shipped game is only ever played with as a copy of one's own, in
 * `<documents>/PixelRPG/<name>`: what a child breaks there, the next copy
 * brings back. Nothing here writes into an existing folder.
 */

import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import { applyLanguagesSet, type GameProjectData, listedLocales } from '@pixelrpg/engine'
import { copyNumber, folderNameFor, GAMES_FOLDER, numberedGameDir } from './new-game-folder.ts'
import { newProjectId } from './new-project-id.ts'
import { speakOnly } from './starter-words.ts'
import { hasProjectFile, removeTree, scaffoldProjectFrom } from './project-scaffold.ts'

/** Change the project file of the game in `dir`. Throws when it cannot be read or written. */
function rewriteProject(dir: string, change: (project: GameProjectData) => void): void {
  const path = GLib.build_filenamev([dir, 'game-project.json'])
  const project = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(path)[1])) as GameProjectData
  change(project)
  GLib.file_set_contents(path, `${JSON.stringify(project, null, 2)}\n`)
}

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
 * the one {@link findOwnCopy} answers next. It gets an id of its own, so it
 * begins without the saves of an earlier copy. The files are gathered under a
 * hidden name and renamed once complete: a copy that fails, or is cut off,
 * must not be taken for the person's game later. `null` when it failed.
 */
export function makeOwnCopy(sourceDir: string, documents: string, name: string): string | null {
  const partial = GLib.build_filenamev([
    documents,
    GAMES_FOLDER,
    `.${folderNameFor(name)}.partial-${GLib.uuid_string_random()}`,
  ])
  try {
    const target = numberedGameDir(documents, name, Math.max(0, ...takenNumbers(documents, name)) + 1)
    if (scaffoldProjectFrom(sourceDir, partial)) {
      rewriteProject(partial, (project) => {
        project.id = newProjectId()
      })
      // Without OVERWRITE a move onto something that appeared meanwhile fails.
      Gio.File.new_for_path(partial).move(
        Gio.File.new_for_path(target),
        Gio.FileCopyFlags.NO_FALLBACK_FOR_MOVE,
        null,
        null,
      )
      return target
    }
  } catch (error) {
    console.warn(`[OwnCopy] Failed to copy ${sourceDir}:`, error)
  }
  removeTree(partial)
  return null
}

/** `languages` with `locale` as the default, or `null` when there is nothing to change. */
export function spokenFirst(
  languages: GameProjectData['languages'],
  locale: string,
): NonNullable<GameProjectData['languages']> | null {
  const all = listedLocales(languages)
  if (locale === all[0] || !all.includes(locale)) return null
  return { default: locale, others: all.filter((code) => code !== locale) }
}

/** Change the game in `dir`, which still opens in the languages it was shipped in when that fails. */
function chooseLanguages(dir: string, change: (project: GameProjectData) => void): void {
  try {
    rewriteProject(dir, change)
  } catch (error) {
    console.warn(`[OwnCopy] Could not choose the language of ${dir}:`, error)
  }
}

/** Give the new game in `dir` one language, `locale` if the starter has it. */
export function speakOneLanguage(dir: string, locale: string): void {
  chooseLanguages(dir, (project) => speakOnly(project, locale))
}

/**
 * Make `locale` the first language of the game in `dir`, if it has it. What
 * is written on a sign is edited and played in the default language, so a
 * German child would otherwise have to change English words.
 */
export function speakFirst(dir: string, locale: string): void {
  chooseLanguages(dir, (project) => {
    const languages = spokenFirst(project.languages, locale)
    if (languages) applyLanguagesSet(project, languages)
  })
}
