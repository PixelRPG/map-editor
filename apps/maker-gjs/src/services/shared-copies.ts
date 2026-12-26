import { createHash } from 'node:crypto'

import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import type { ProjectSnapshot } from '@pixelrpg/engine'

import { fileExists, readBinaryFile, writeJsonFile } from './file-io.ts'
import { readGameFacts } from './own-game-files.ts'
import { foldersIn } from './project-scaffold.ts'
import type { WayBack } from './way-back.ts'
import { deleteRecursive, sandboxRoot, sanitiseRoomId, writeSnapshotTo } from './sandbox-path.ts'

/** A guest's copy of somebody's game, as the list beside the copies remembers it. */
interface CopyEntry {
  /** Its folder below the shared root. */
  dir: string
  file: string
  roomId: string
  /** Which game it is, over all its codes; missing when the host could not say. */
  gameId?: string
  /** What it was called when it was fetched: for a copy whose file cannot be read. */
  name: string
  /** What was in the files when both had the same game last. */
  digest: string
  /** Whose game it is: the name of the host. */
  host?: string
  /** The person said that they want to go on without the host. */
  alone?: true
  /** The person went on alone in it: their first, second … version of this game. */
  own?: number
}

/** What became of the copies a person had of the game they just joined. */
export interface EarlierCopies {
  /** Project files that are gone: nothing had been changed in them. */
  gone: string[]
  /** The version the person had made alone. It stays. */
  own: { path: string; name: string; version: number } | null
}

/**
 * The copies of other people's games, in `$XDG_DATA_HOME/pixelrpg-maker/shared`.
 *
 * Every join writes a folder of its own, so nothing a person made is ever
 * written over. Once the new copy is open, an earlier one of the same game is
 * put in the trash if nobody touched it since the two last had the same game; else it
 * stays and counts as the person's own version. Two versions are never merged.
 */
export class SharedCopies {
  constructor(
    private readonly root: () => string = sandboxRoot,
    private readonly discard: (folder: string) => void = trashOrDelete,
  ) {}

  /** Write the host's game to disk. Returns the project file to open. */
  async place(snapshot: ProjectSnapshot, roomId: string): Promise<string> {
    const dir = this.freeDir(sanitiseRoomId(roomId))
    const path = await writeSnapshotTo(snapshot, this.at(dir))
    const { gameId } = snapshot
    this.write([
      ...this.read(),
      {
        dir,
        file: snapshot.projectFilename,
        roomId,
        ...(gameId ? { gameId } : {}),
        name: snapshot.project.name,
        digest: digestOf(this.at(dir)) ?? '',
      },
    ])
    return path
  }

  /** What is in the copy at `path` now is what the host has too. */
  sameAsHost(path: string): void {
    this.change(path, (entry) => ({ ...entry, digest: digestOf(this.at(entry.dir)) ?? '' }))
  }

  /** The copy at `path` is open and in step with the game of `host`. */
  joined(path: string, host: string | null): void {
    this.change(path, ({ host: before, alone: _alone, ...entry }) => {
      const name = host ?? before
      return name ? { ...entry, host: name } : entry
    })
  }

  /** The person goes on in the copy at `path` without the host, and is not asked about it every time. */
  goAlone(path: string): void {
    this.change(path, (entry) => ({ ...entry, alone: true }))
  }

  /** How the copy at `path` leads back to the host's game; `null` for a version of the person's own. */
  wayBack(path: string): WayBack | null {
    const entry = this.find(path)
    if (!entry || entry.own) return null
    const game = readGameFacts(path)?.name ?? entry.name
    return { code: entry.roomId, who: entry.host ?? null, game, alone: entry.alone === true }
  }

  /** Whose game the copy at `path` is, as far as it is known. */
  builtWith(path: string): string | null {
    return this.find(path)?.host ?? null
  }

  /** The copy at `path` is open: sort out the earlier ones of the same game. */
  settle(path: string): EarlierCopies {
    const current = this.find(path)
    const result: EarlierCopies = { gone: [], own: null }
    if (!current) return result
    const entries = this.read()
    const family = entries.filter((e) => e.dir !== current.dir && isSameGame(e, current))
    let last = Math.max(0, ...family.map(({ own }) => own ?? 0))
    const kept = new Map<string, CopyEntry | null>()
    for (const entry of family) {
      if (entry.own) continue
      const file = this.fileOf(entry)
      if (!fileExists(file) || this.dropUnchanged(entry)) {
        kept.set(entry.dir, null)
        result.gone.push(file)
        continue
      }
      kept.set(entry.dir, { ...entry, own: ++last })
      // Read from the copy: the game may have been renamed since it was fetched.
      result.own = { path: file, name: readGameFacts(file)?.name ?? entry.name, version: last }
    }
    this.write(entries.flatMap((e) => kept.get(e.dir) ?? (kept.has(e.dir) ? [] : [e])))
    return result
  }

  /** `1`, `2` … for a version the person made alone, else `null`. */
  ownVersion(path: string): number | null {
    return this.find(path)?.own ?? null
  }

  /**
   * The project file of every copy. The list says which there are, not the
   * folder: every join is written into it, and anything else that lies there
   * nobody has ever opened.
   */
  all(): { path: string; ownVersion?: number; builtWith?: string }[] {
    return this.read().map((entry) => ({
      path: this.fileOf(entry),
      ...(entry.own ? { ownVersion: entry.own } : {}),
      ...(entry.host ? { builtWith: entry.host } : {}),
    }))
  }

  private change(path: string, how: (entry: CopyEntry) => CopyEntry): void {
    const entry = this.find(path)
    if (entry) this.write(this.read().map((e) => (e.dir === entry.dir ? how(e) : e)))
  }

  private dropUnchanged(entry: CopyEntry): boolean {
    const dir = this.at(entry.dir)
    if (digestOf(dir) !== entry.digest) return false
    try {
      this.discard(dir)
      return true
    } catch (error) {
      console.warn(`[shared-copies] ${entry.dir} stays:`, error)
      return false
    }
  }

  private freeDir(wanted: string): string {
    let dir = wanted
    for (let n = 2; fileExists(this.at(dir)); n++) dir = `${wanted}-${n}`
    return dir
  }

  private at(dir: string): string {
    return GLib.build_filenamev([this.root(), dir])
  }

  private fileOf({ dir, file }: CopyEntry): string {
    return GLib.build_filenamev([this.root(), dir, file])
  }

  private find(path: string): CopyEntry | undefined {
    return this.read().find((entry) => this.fileOf(entry) === path)
  }

  private get listPath(): string {
    return this.at('copies.json')
  }

  private read(): CopyEntry[] {
    if (!fileExists(this.listPath)) return []
    try {
      const parsed: unknown = JSON.parse(new TextDecoder().decode(readBinaryFile(this.listPath) ?? undefined))
      return Array.isArray(parsed) ? parsed.filter(isCopyEntry) : []
    } catch (error) {
      console.warn('[shared-copies] the list is damaged; every copy counts as changed:', error)
      return this.listFromFolders()
    }
  }

  /** What the folders alone can tell: that the copies are there. None is dropped for it, or forgotten. */
  private listFromFolders(): CopyEntry[] {
    return foldersIn(this.root())
      .map((dir) => ({ dir, file: 'game-project.json', roomId: dir, name: '', digest: '' }))
      .filter(isCopyEntry)
  }

  private write(entries: readonly CopyEntry[]): void {
    writeJsonFile(this.listPath, entries)
  }
}

/** The trash first: what both built may be gone at the host by now. Some disks have none. */
function trashOrDelete(folder: string): void {
  const file = Gio.File.new_for_path(folder)
  try {
    file.trash(null)
  } catch {
    deleteRecursive(file)
  }
}

function isSameGame(a: CopyEntry, b: CopyEntry): boolean {
  return a.roomId === b.roomId || (a.gameId !== undefined && a.gameId === b.gameId)
}

/** The folder name is used to delete: it must be one of ours, never a way out. */
function isCopyEntry(value: unknown): value is CopyEntry {
  const entry = value as Partial<CopyEntry> | null
  return (
    typeof entry?.dir === 'string' &&
    entry.dir === sanitiseRoomId(entry.dir) &&
    typeof entry.file === 'string' &&
    typeof entry.roomId === 'string' &&
    typeof entry.name === 'string' &&
    typeof entry.digest === 'string'
  )
}

/** A checksum of every file in the folder, or `null` when one cannot be read. */
function digestOf(folder: string): string | null {
  const hash = createHash('sha256')
  try {
    for (const name of filesBelow(folder, '').sort()) {
      const bytes = readBinaryFile(GLib.build_filenamev([folder, name]))
      if (!bytes) return null
      hash.update(JSON.stringify([name, bytes.length])).update(bytes)
    }
    return hash.digest('hex')
  } catch (error) {
    console.warn(`[shared-copies] ${folder} cannot be read:`, error)
    return null
  }
}

function filesBelow(folder: string, prefix: string): string[] {
  const entries = Gio.File.new_for_path(GLib.build_filenamev([folder, prefix])).enumerate_children(
    'standard::name,standard::type',
    Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS,
    null,
  )
  const files: string[] = []
  for (let info = entries.next_file(null); info !== null; info = entries.next_file(null)) {
    const name = prefix ? `${prefix}/${info.get_name()}` : info.get_name()
    if (info.get_file_type() === Gio.FileType.DIRECTORY) files.push(...filesBelow(folder, name))
    else files.push(name)
  }
  entries.close(null)
  return files
}
