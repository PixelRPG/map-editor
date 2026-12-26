import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'

import { writeJsonFile } from './file-io.ts'
import { isLibraryChip, type LibraryChip } from './library-chip.ts'

/**
 * The Library page last used in each game, by the path of its project file. On
 * this machine and not in the project, like the camera of the World page.
 */
export type LibraryPages = Record<string, LibraryChip>

/** How many projects are remembered; the one used least recently goes first. */
const MAX_PROJECTS = 32

/** The well-formed entries of the stored text. Without one the Library opens where the people are. */
export function parseLibraryPages(text: string): LibraryPages {
  try {
    const stored: unknown = JSON.parse(text)
    if (typeof stored !== 'object' || stored === null || Array.isArray(stored)) return {}
    return Object.fromEntries(
      Object.entries(stored).filter(
        (entry): entry is [string, LibraryChip] => typeof entry[1] === 'string' && isLibraryChip(entry[1]),
      ),
    )
  } catch (error) {
    console.warn('[LibraryPageStore] Failed to parse:', error)
    return {}
  }
}

/** Remember `page` for one project, which moves to the end of the queue. */
export function withLibraryPage(all: LibraryPages, projectPath: string, page: LibraryChip): LibraryPages {
  const others = Object.entries(all).filter(([path]) => path !== projectPath)
  return Object.fromEntries([...others, [projectPath, page] as const].slice(-MAX_PROJECTS))
}

function storePath(): string {
  return GLib.build_filenamev([GLib.get_user_data_dir(), 'pixelrpg', 'library-pages.json'])
}

function readStored(): LibraryPages {
  try {
    const file = Gio.File.new_for_path(storePath())
    if (!file.query_exists(null)) return {}
    const [ok, bytes] = file.load_contents(null)
    return ok ? parseLibraryPages(new TextDecoder().decode(bytes)) : {}
  } catch (error) {
    console.warn('[LibraryPageStore] Failed to read:', error)
    return {}
  }
}

export function loadLibraryPage(projectPath: string): LibraryChip | null {
  return readStored()[projectPath] ?? null
}

/** A failed write costs one tap on the next visit and is only logged. */
export function saveLibraryPage(projectPath: string, page: LibraryChip): void {
  writeJsonFile(storePath(), withLibraryPage(readStored(), projectPath, page))
}
