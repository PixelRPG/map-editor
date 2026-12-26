import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import { writeJsonFile } from './file-io.ts'
import { EarlierDays } from './earlier-days.ts'
import { fileIdentity, type GameFacts, isOwnGame, readGameFacts } from './own-game-files.ts'
import { isSharedCopy } from './sandbox-path.ts'
import { type EarlierCopies, SharedCopies } from './shared-copies.ts'

/**
 * One entry in the recent-projects list — minimum needed to identify
 * + label a project without re-loading the whole `GameProjectResource`.
 */
export interface RecentProject {
  /** Absolute path to `game-project.json`. */
  path: string
  /** Display name from `game-project.json#/name` at the time of opening; the list shows {@link withCurrentFacts}. */
  name: string
  /** Caption (project's `properties.description`, truncated). */
  caption: string
  /**
   * Scene (map) count at the time of opening; the list shows {@link withCurrentFacts}. Optional: entries written before this field existed
   * simply omit it from the label.
   */
  sceneCount?: number
  /** Unix ms timestamp when the project was last opened by the user. */
  openedAt: number
}

/**
 * A recent entry plus whether its `game-project.json` is reachable
 * right now. Derived, never persisted: a project on an unmounted drive
 * is missing today and back tomorrow, so dropping it from the file
 * would throw away a working bookmark.
 */
export interface RecentProjectEntry extends RecentProject {
  /** `true` when `path` does not currently exist. */
  missing: boolean
  /** Unix ms of the last change of its files; unset when they cannot be read. */
  changedAt?: number
  /** A copy from a shared session. Its folder is called like the session's code, which says nothing to anybody. */
  shared: boolean
  /** In a folder the app made itself, so it may be copied and deleted from the list. */
  own: boolean
  /** There are days on which it was different. */
  earlier?: boolean
  /** Of a shared copy: the person went on alone in it, the first, second … time. */
  ownVersion?: number
  /** Of a shared copy: the friend whose game it is. */
  builtWith?: string
  /** Another game in the same list is called the same, so this one says exactly when it was changed. */
  namesake?: boolean
}

const STORE_DIR_NAME = 'pixelrpg'
const STORE_FILE_NAME = 'recent-projects.json'
const MAX_RECENTS = 8

function storePath(): string {
  return GLib.build_filenamev([GLib.get_user_data_dir(), STORE_DIR_NAME, STORE_FILE_NAME])
}

/**
 * Parse the stored JSON into well-formed entries, capped at
 * {@link MAX_RECENTS}. Anything unparseable or not array-shaped yields
 * an empty list — the welcome view shows its empty-state row then.
 * Pure (no Gio) so the shape rules are unit-testable.
 */
export function parseRecentProjects(text: string): RecentProject[] {
  try {
    const parsed: unknown = JSON.parse(text)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter(
        (entry): entry is RecentProject =>
          typeof entry === 'object' &&
          entry != null &&
          typeof (entry as RecentProject).path === 'string' &&
          typeof (entry as RecentProject).name === 'string',
      )
      .slice(0, MAX_RECENTS)
  } catch (error) {
    console.warn('[RecentProjects] Failed to parse:', error)
    return []
  }
}

/**
 * Flag every entry whose project file is gone.
 *
 * This is the ONE place the list crosses from "what we recorded" to
 * "what is openable now", and it is why {@link loadRecentProjects}
 * returns {@link RecentProjectEntry} rather than the stored shape: a
 * caller cannot render a recents row without having been handed the
 * answer. Before, nothing checked, so every vanished entry got a
 * thumbnail load attempt that failed with a full stack trace — five of
 * them for a moved checkout, on every visit to the welcome view.
 *
 * `exists` is injected so the rule is testable without a filesystem.
 */
export function markMissingRecents(
  recents: readonly RecentProject[],
  exists: (path: string) => boolean,
  shared: (path: string) => boolean = () => false,
  own: (path: string) => boolean = () => false,
): RecentProjectEntry[] {
  return recents.map((recent) => ({
    ...recent,
    missing: !exists(recent.path),
    shared: shared(recent.path),
    own: own(recent.path),
  }))
}

/**
 * What each game's own files say, whoever changed them and whenever: what is
 * stored is from the moment it was opened. `read` answers `null` for a game
 * that is gone or broken, which keeps the stored values.
 */
export function withCurrentFacts<T extends RecentProject>(
  recents: readonly T[],
  read: (path: string) => GameFacts | null,
): (T & Pick<GameFacts, 'changedAt'>)[] {
  return recents.map((recent) => ({ ...recent, ...read(recent.path) }))
}

/** Each file once: a game may have been opened through a link as well. One that is gone has no identity, and stays. */
export function eachFileOnce<T extends Pick<RecentProject, 'path'>>(
  recents: readonly T[],
  identity: (path: string) => string | null,
): T[] {
  const seen = new Set<string>()
  return recents.filter(({ path }) => {
    const id = identity(path) ?? path
    return !seen.has(id) && seen.add(id)
  })
}

/** Whether a path exists on disk right now. */
function pathExists(path: string): boolean {
  return Gio.File.new_for_path(path).query_exists(null)
}

/** Read the stored list, or `[]` when the file is missing/unreadable. */
function readStoredRecents(): RecentProject[] {
  try {
    const file = Gio.File.new_for_path(storePath())
    if (!file.query_exists(null)) return []
    const [ok, bytes] = file.load_contents(null)
    if (!ok) return []
    return parseRecentProjects(new TextDecoder().decode(bytes))
  } catch (error) {
    console.warn('[RecentProjects] Failed to read:', error)
    return []
  }
}

/**
 * Read the recent-projects list from
 * `$XDG_DATA_HOME/pixelrpg/recent-projects.json`, each entry flagged
 * with whether its project file still exists.
 */
export function loadRecentProjects(): RecentProjectEntry[] {
  const copies = new SharedCopies()
  const days = new EarlierDays()
  const recents = withCurrentFacts(eachFileOnce(readStoredRecents(), fileIdentity), readGameFacts)
  return markMissingRecents(recents, pathExists, isSharedCopy, (path) => isOwnGame(path)).map((recent) => {
    const ownVersion = recent.shared ? copies.ownVersion(recent.path) : null
    const builtWith = recent.shared ? copies.builtWith(recent.path) : null
    return {
      ...recent,
      ...(ownVersion ? { ownVersion } : {}),
      ...(builtWith ? { builtWith } : {}),
      ...(days.hasAny(recent.path) ? { earlier: true } : {}),
    }
  })
}

/**
 * Promote the project at `path` to the top of the list. De-dupes by
 * path and truncates to {@link MAX_RECENTS}. Best-effort — errors are
 * logged but never thrown back at the caller (a failed bookmarks
 * persist shouldn't break opening a project).
 */
export function recordRecentProject(entry: Omit<RecentProject, 'openedAt'>): void {
  const current = readStoredRecents().filter((r) => r.path !== entry.path)
  const updated: RecentProject[] = [{ ...entry, openedAt: Date.now() }, ...current].slice(0, MAX_RECENTS)
  writeJsonFile(storePath(), updated)
}

/** `recents` with `entry` at `place` again; where the list is full, the last one makes room for it. */
export function withRecentAt(recents: readonly RecentProject[], entry: RecentProject, place: number): RecentProject[] {
  const { path, name, caption, sceneCount, openedAt } = entry
  const list = recents.filter((recent) => recent.path !== path).slice(0, MAX_RECENTS - 1)
  list.splice(place, 0, { path, name, caption, sceneCount, openedAt })
  return list
}

/** A game that was deleted is back: into the list where it was. */
export function restoreRecent(entry: RecentProject, place: number): void {
  writeJsonFile(storePath(), withRecentAt(readStoredRecents(), entry, place))
}

/** Take one game off the list, whichever ways led to it; its files are not touched. */
export function forgetRecent(path: string): void {
  const identity = (of: string) => fileIdentity(of) ?? of
  const gone = identity(path)
  writeJsonFile(
    storePath(),
    readStoredRecents().filter((r) => r.path !== path && identity(r.path) !== gone),
  )
}

/** After a join: forget the copies that are `gone`, and keep the person's `own` version right behind the new copy. */
export function settleRecents(
  recents: readonly RecentProject[],
  { gone, own }: EarlierCopies,
  now = Date.now(),
): RecentProject[] {
  const left = recents.filter(({ path }) => !gone.includes(path) && path !== own?.path)
  if (own) {
    // It may have dropped off the end of the list long ago.
    const known = recents.find(({ path }) => path === own.path)
    left.splice(1, 0, known ?? { path: own.path, name: own.name, caption: '', openedAt: now })
  }
  return left.slice(0, MAX_RECENTS)
}

/** {@link settleRecents} on the stored list. */
export function recordEarlierCopies(copies: EarlierCopies): void {
  if (copies.own || copies.gone.length > 0) writeJsonFile(storePath(), settleRecents(readStoredRecents(), copies))
}

/** Drop every stored entry whose project file is gone — the "Tidy up" action. */
export function forgetMissingRecents(): void {
  writeJsonFile(
    storePath(),
    readStoredRecents().filter((r) => pathExists(r.path)),
  )
}
