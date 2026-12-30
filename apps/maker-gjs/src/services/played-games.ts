import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'

import { addFileInFolder, deleteFile, fileExists, readBinaryFile, writeJsonFile } from './file-io.ts'
import type { GameStore } from './game-over-line.ts'
import { isMark, type LaterFile, type NamedFile, type UnpackedGame } from './game-pack.ts'
import { deleteRecursive, writeSnapshotTo } from './sandbox-path.ts'

/** So many games of others are kept, and none for longer than this after it was last played. */
const KEPT_GAMES = 3
const KEPT_MS = 30 * 24 * 60 * 60 * 1000

/** What is noted beside a game once it is here. */
interface Note {
  /** The project file, in the folder. */
  project: string
  /** Every file that came with it. */
  parts: string[]
  later: UnpackedGame['files']
  /** When it was played last, in ms. */
  used: number
}

const playedRoot = () => GLib.build_filenamev([GLib.get_user_cache_dir(), 'pixelrpg-maker', 'played'])

/**
 * The games of others this person played along in, so that the next time they
 * need not come over the line again. They are in the cache: nobody finds them
 * among their own games, and the system may clear them away.
 */
export class PlayedGames implements GameStore {
  constructor(
    private readonly root: () => string = playedRoot,
    private readonly now: () => number = Date.now,
  ) {}

  find(mark: string): string | null {
    const note = this.read(mark)
    if (!note?.parts.every((path) => fileExists(this.at(mark, path)))) return null
    this.write(mark, { ...note, used: this.now() })
    return this.at(mark, note.project)
  }

  async place(mark: string, { game, files }: UnpackedGame): Promise<string> {
    if (!isMark(mark)) throw new Error('no mark of a game')
    // Beside it first: what is there under the mark is whole.
    const fresh = `${mark}.new`
    this.remove(fresh)
    await writeSnapshotTo(game, this.at(fresh))
    const parts = filesBelow(Gio.File.new_for_path(this.at(fresh)))
    this.remove(mark)
    Gio.File.new_for_path(this.at(fresh)).move(Gio.File.new_for_path(this.at(mark)), Gio.FileCopyFlags.NONE, null, null)
    this.write(mark, { project: game.projectFilename, parts, later: files, used: this.now() })
    this.tidy()
    return this.at(mark, game.projectFilename)
  }

  missing(mark: string): ReturnType<GameStore['missing']> {
    const later = this.read(mark)?.later ?? []
    return later.map((file, at) => ({ ...file, at })).filter(({ path }) => !fileExists(this.at(mark, path)))
  }

  add(mark: string, { path }: LaterFile, bytes: Uint8Array): boolean {
    return addFileInFolder(this.at(mark), path, bytes)
  }

  /** Let go of the games that nobody came back to. */
  tidy(): void {
    const names = this.names()
    // Left behind by an app that ended in the middle of it.
    for (const name of names) if (!name.endsWith('.json') && !names.includes(`${name}.json`)) this.remove(name)
    const kept = names
      .filter((name) => name.endsWith('.json'))
      .map((name) => name.slice(0, -'.json'.length))
      .map((mark) => ({ mark, used: this.read(mark)?.used ?? 0 }))
      .sort((a, b) => b.used - a.used)
    kept.forEach(({ mark, used }, place) => {
      if (place < KEPT_GAMES && this.now() - used < KEPT_MS) return
      this.remove(mark)
    })
  }

  /** The note first: without one the folder counts for nothing. */
  private remove(name: string): void {
    deleteFile(this.at(`${name}.json`))
    try {
      if (fileExists(this.at(name))) deleteRecursive(Gio.File.new_for_path(this.at(name)))
    } catch (error) {
      console.warn(`[played-games] ${name} stays:`, error)
    }
  }

  private names(): string[] {
    const folder = Gio.File.new_for_path(this.root())
    return folder.query_exists(null) ? namesIn(folder) : []
  }

  private at(...path: string[]): string {
    return GLib.build_filenamev([this.root(), ...path])
  }

  private read(mark: string): Note | null {
    const path = this.at(`${mark}.json`)
    if (!isMark(mark) || !fileExists(path)) return null
    try {
      return noteIn(JSON.parse(new TextDecoder().decode(readBinaryFile(path) ?? undefined)))
    } catch {
      return null
    }
  }

  private write(mark: string, note: Note): void {
    writeJsonFile(this.at(`${mark}.json`), note)
  }
}

const isTexts = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((one) => typeof one === 'string')

const isNamedFile = (value: unknown): value is NamedFile => {
  const { path, kind, size, mark } = (value ?? {}) as Partial<Record<keyof NamedFile, unknown>>
  return typeof path === 'string' && typeof kind === 'string' && typeof size === 'number' && isMark(mark)
}

/** One of an older or newer app counts for nothing: the game is brought again. */
function noteIn(value: unknown): Note | null {
  const { project, parts, later, used } = (value ?? {}) as Partial<Record<keyof Note, unknown>>
  if (typeof project !== 'string' || !isTexts(parts) || typeof used !== 'number') return null
  if (!Array.isArray(later) || !later.every(isNamedFile)) return null
  return { project, parts, later, used }
}

function namesIn(folder: Gio.File): string[] {
  const entries = folder.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null)
  const names: string[] = []
  for (let info = entries.next_file(null); info; info = entries.next_file(null)) names.push(info.get_name())
  entries.close(null)
  return names
}

/** Every file in `folder` and below, by its path from there. */
function filesBelow(folder: Gio.File, before = ''): string[] {
  return namesIn(folder).flatMap((name) => {
    const child = folder.get_child(name)
    const type = child.query_file_type(Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null)
    return type === Gio.FileType.DIRECTORY ? filesBelow(child, `${before}${name}/`) : [`${before}${name}`]
  })
}
