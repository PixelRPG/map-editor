import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'

import { writeJsonFile } from './file-io.ts'

/**
 * The brushes last painted with, newest first, as the keys of `brush-keys.ts`:
 * per project file and per tileset, because ids count within one sheet.
 *
 * On this machine and not in the project, like the atlas camera: which brush
 * somebody holds is no part of the game and nobody else's business.
 */
export type RecentBrushes = Record<string, Record<string, string[]>>

/** Where a view keeps them, so a test can hand in its own place. */
export interface BrushMemory {
  load(projectPath: string, spriteSetId: string): string[]
  save(projectPath: string, spriteSetId: string, keys: readonly string[]): void
}

/** How many projects are remembered; the one painted in least recently goes first. */
const MAX_PROJECTS = 32

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The well-formed entries of the stored text. A bad one is dropped: the strip then starts over. */
export function parseRecentBrushes(text: string): RecentBrushes {
  let stored: unknown
  try {
    stored = JSON.parse(text)
  } catch (error) {
    console.warn('[RecentBrushesStore] Failed to parse:', error)
  }
  if (!isRecord(stored)) return {}
  return Object.fromEntries(
    Object.entries(stored).flatMap(([path, sets]) => {
      if (!isRecord(sets)) return []
      const kept = Object.entries(sets).flatMap(([id, keys]) =>
        Array.isArray(keys) && keys.every((key) => typeof key === 'string') ? [[id, keys]] : [],
      )
      return [[path, Object.fromEntries(kept)]]
    }),
  )
}

/** Remember `keys` for one tileset of one project; the project moves to the end of the queue. */
export function withRecentBrushes(
  all: RecentBrushes,
  projectPath: string,
  spriteSetId: string,
  keys: readonly string[],
): RecentBrushes {
  const others = Object.entries(all).filter(([path]) => path !== projectPath)
  const sets = { ...all[projectPath], [spriteSetId]: [...keys] }
  return Object.fromEntries([...others, [projectPath, sets] as const].slice(-MAX_PROJECTS))
}

function storePath(): string {
  return GLib.build_filenamev([GLib.get_user_data_dir(), 'pixelrpg', 'recent-brushes.json'])
}

function readStored(): RecentBrushes {
  try {
    const file = Gio.File.new_for_path(storePath())
    if (!file.query_exists(null)) return {}
    const [ok, bytes] = file.load_contents(null)
    return ok ? parseRecentBrushes(new TextDecoder().decode(bytes)) : {}
  } catch (error) {
    console.warn('[RecentBrushesStore] Failed to read:', error)
    return {}
  }
}

/** The memory on disk. A failed write costs one strip of brushes and is only logged. */
export const storedBrushMemory: BrushMemory = {
  load: (projectPath, spriteSetId) => readStored()[projectPath]?.[spriteSetId] ?? [],
  save: (projectPath, spriteSetId, keys) =>
    void writeJsonFile(storePath(), withRecentBrushes(readStored(), projectPath, spriteSetId, keys)),
}
