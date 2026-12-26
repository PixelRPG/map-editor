/**
 * What may be done to a whole game from the first screen. Only ever to a
 * folder the app made itself, one per game under `<documents>/PixelRPG`: a
 * folder somebody chose may hold anything besides the game.
 */

import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import type { GameProjectData } from '@pixelrpg/engine'
import { uiLanguage } from '@pixelrpg/gjs/ui-locale'
import { folderNameFor, GAMES_FOLDER, nextFreeGameDir } from './new-game-folder.ts'
import { newProjectId } from './new-project-id.ts'
import { removeTree, scaffoldProjectFrom } from './project-scaffold.ts'
import { duplicateMapName } from './project-store-maps.ts'

const PROJECT_FILE = 'game-project.json'

/** Where the app puts games when nobody picked a folder. */
export function documentsDir(): string {
  return GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_DOCUMENTS) ?? GLib.get_home_dir()
}

export function isRealFolder(path: string): boolean {
  const type = Gio.File.new_for_path(path).query_file_type(Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null)
  return type === Gio.FileType.DIRECTORY
}

/** Whether the project file is that of a game in a folder the app made: a real one, right in the games folder. */
export function isOwnGame(projectPath: string, documents = documentsDir()): boolean {
  return isPlaceOfOwnGame(projectPath, documents) && isRealFolder(GLib.path_get_dirname(projectPath))
}

/** Whether the app would put a game of its own there; {@link isOwnGame} asks whether there is one. */
export function isPlaceOfOwnGame(projectPath: string, documents: string): boolean {
  const dir = GLib.path_get_dirname(projectPath)
  return (
    GLib.path_get_basename(projectPath) === PROJECT_FILE &&
    // Compared as text: a path with `..` in it is not one the app wrote.
    dir === GLib.build_filenamev([documents, GAMES_FOLDER, GLib.path_get_basename(dir)]) &&
    !GLib.path_get_basename(dir).startsWith('.')
  )
}

/**
 * The line under a game's name. A game we ship can bring it in another
 * language as well, as `description.de`; the author writing their own
 * description takes those away.
 */
export function captionOf(properties: Readonly<Record<string, unknown>> | undefined, locale: string): string {
  const said = properties?.[`description.${locale}`] ?? properties?.description
  return typeof said === 'string' ? said : ''
}

/** What the list of games says of one, as its own files have it now. */
export interface GameFacts {
  name?: string
  caption?: string
  sceneCount?: number
  /** Unix ms: the last time one of its files was written. */
  changedAt?: number
}

/** What tells one state of a file from another. */
interface FileState {
  /** The same for every way to the file, links included. */
  id: string
  /** Unix ms of the last write. */
  writtenAt: number
  size: number
}

/** `null` when there is no such file, or nobody may look at it. Links are followed. */
function fileState(path: string): FileState | null {
  try {
    const info = Gio.File.new_for_path(path).query_info(
      'standard::type,standard::size,time::modified,time::modified-usec,id::file',
      Gio.FileQueryInfoFlags.NONE,
      null,
    )
    // Without a type nobody may look at it; and reading a pipe would wait for ever.
    if (!info.has_attribute('standard::type') || info.get_file_type() !== Gio.FileType.REGULAR) return null
    const usec = info.get_attribute_uint64('time::modified') * 1e6 + info.get_attribute_uint32('time::modified-usec')
    return {
      id: info.get_attribute_string('id::file') ?? path,
      writtenAt: Math.floor(usec / 1000),
      size: info.get_size(),
    }
  } catch {
    return null
  }
}

/** Which file `path` leads to, or `null` when there is none: two ways to one game have the same answer. */
export function fileIdentity(path: string): string | null {
  return fileState(path)?.id ?? null
}

/** The id in the project file, or `null` when the file is gone or damaged. */
export function readGameId(projectPath: string): string | null {
  return readProject(projectPath)?.id ?? null
}

/** What a project file says, and the files it lists. Kept until the file changes, once it is not new any more: the list may hold a hundred. */
interface ReadProject {
  state: FileState
  facts: Omit<GameFacts, 'changedAt'> | null
  /** `GameProjectData.id`. */
  id: string | null
  listed: readonly string[]
  /** Of a file that is damaged: the name that can still be read in it. */
  tornName?: string
}

const alreadyRead = new Map<string, ReadProject>()
/** A file written just now may be written again without its time telling: some disks count in steps of two seconds. */
const SETTLED_MS = 2500

function readProject(projectPath: string): ReadProject | null {
  const state = fileState(projectPath)
  if (!state) return null
  const before = alreadyRead.get(projectPath)
  if (before && before.state.id === state.id && before.state.size === state.size) {
    if (before.state.writtenAt === state.writtenAt) return before
  }
  let text: string
  try {
    text = new TextDecoder().decode(GLib.file_get_contents(projectPath)[1])
  } catch {
    // It may be allowed again without the file changing.
    return null
  }
  const read = { state, ...parseFacts(text, projectPath) }
  if (Date.now() - state.writtenAt > SETTLED_MS) alreadyRead.set(projectPath, read)
  else alreadyRead.delete(projectPath)
  return read
}

function parseFacts(text: string, projectPath: string): Omit<ReadProject, 'state'> {
  try {
    const project = JSON.parse(text) as {
      id?: unknown
      name?: unknown
      maps?: { path?: unknown }[]
      spriteSets?: { path?: unknown }[]
      properties?: Record<string, unknown>
    } | null
    if (!project) return { facts: null, id: null, listed: [] }
    const dir = GLib.path_get_dirname(projectPath)
    return {
      id: typeof project.id === 'string' && project.id ? project.id : null,
      listed: [...(project.maps ?? []), ...(project.spriteSets ?? [])].flatMap(({ path }) =>
        typeof path === 'string' ? [GLib.canonicalize_filename(path, dir)] : [],
      ),
      facts: {
        ...(typeof project.name === 'string' && project.name.trim() ? { name: project.name } : {}),
        ...(Array.isArray(project.maps) ? { sceneCount: project.maps.length } : {}),
        caption: captionOf(project.properties, uiLanguage()),
      },
    }
  } catch {
    return { facts: null, id: null, listed: [], tornName: nameInTornFile(text) }
  }
}

/** The first complete name in a project file that is no longer whole: that of the game stands before all others. */
export function nameInTornFile(text: string): string | undefined {
  const quoted = /"name"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(text)?.[1]
  try {
    return (JSON.parse(quoted ?? 'null') as string | null)?.trim() || undefined
  } catch {
    return undefined
  }
}

/** Read from the game's own files; `null` when its project file is gone or broken. */
export function readGameFacts(projectPath: string): GameFacts | null {
  const read = readProject(projectPath)
  if (!read?.facts) return null
  const written = read.listed.map((path) => fileState(path)?.writtenAt ?? 0)
  return { ...read.facts, changedAt: Math.max(read.state.writtenAt, ...written) }
}

/**
 * Whether a game lies there. One whose project file is damaged counts while
 * its name can be read: it does not open, but nobody should think it is gone.
 */
export function isGameFile(projectPath: string): boolean {
  const read = readProject(projectPath)
  return read?.facts?.sceneCount !== undefined || read?.tornName !== undefined
}

/** The name in a damaged project file and when it was written, for a list that says it will not open. */
export function tornGameFacts(projectPath: string): GameFacts | null {
  const read = readProject(projectPath)
  return read?.tornName ? { name: read.tornName, changedAt: read.state.writtenAt } : null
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
 * `gather` fills the new folder, for a game as it was on another day.
 */
export function copyGame(
  projectPath: string,
  documents: string,
  name: string,
  gather = (to: string) => scaffoldProjectFrom(GLib.path_get_dirname(projectPath), to),
): string | null {
  const exists = (path: string) => GLib.file_test(path, GLib.FileTest.EXISTS)
  const target = nextFreeGameDir(documents, name, exists)
  const partial = GLib.build_filenamev([
    documents,
    GAMES_FOLDER,
    `.${folderNameFor(name)}.partial-${GLib.uuid_string_random()}`,
  ])
  try {
    if (!gather(partial)) throw new Error('not every file was copied')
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
