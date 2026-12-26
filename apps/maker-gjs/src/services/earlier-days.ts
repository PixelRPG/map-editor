import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import { isProjectRelativePath } from '@pixelrpg/engine'

import {
  filesIn,
  type FoundFile,
  isText,
  type KeptFile,
  markOf,
  nameOf,
  pack,
  putWhole,
  readKept,
  sizesIn,
} from './earlier-days.files.ts'
import { deleteFile } from './file-io.ts'
import { KeptGames } from './kept-games.ts'
import { isOwnGame } from './own-game-files.ts'
import type { ProjectStoreIo } from './project-store-persistence.ts'

/** How long a day stays, counted from when it was put away: after the holidays the day before them is there. */
export const KEPT_DAYS = 30

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * What the days of all games may take together. A month of a large game with
 * new pictures now and then is about 10 MB, so this is reached by who draws
 * or records a lot.
 */
const MOST_BYTES = 300 * 1024 * 1024

/** This much stays free on the disk: the game itself has to be saved next. */
const LEFT_FREE = 100 * 1024 * 1024

const PROJECT = 'game-project.json'

/** A game as it was at the end of a day on which somebody built. */
export interface EarlierDay {
  /** ms of the last change that is in it. */
  readonly changedAt: number
  /** ms when it was put away: before the first change of a later day. */
  readonly keptAt: number
  readonly mapCount: number
  /** The map that was changed last, for the picture. */
  readonly mapId: string | null
  readonly files: readonly KeptFile[]
}

const join = (...parts: string[]) => GLib.build_filenamev(parts)
const daysOf = (dir: string) => join(dir, 'days')
const filesOf = (dir: string) => join(dir, 'files')

/** The first moment of the day after the one with `ms`, by the clock on the wall. */
function nextDay(ms: number): number {
  const day = new Date(ms)
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime()
}

/** `path`, as a project file writes it, below the folder of the game. */
const inside = (path: unknown) => (typeof path === 'string' ? path.replace(/^(\.\/)+/, '') : '')

const parse = (bytes: Uint8Array) => JSON.parse(new TextDecoder().decode(bytes)) as unknown

/** What a spec brings its own of. */
const PARTS = {
  now: (): number => Date.now(),
  isOwn: (projectPath: string): boolean => isOwnGame(projectPath),
  mostBytes: MOST_BYTES,
  freeBytes,
  /** For work that need not be done before the save. */
  later: onIdle,
  put: putWhole,
  remove: deleteFile as (path: string) => unknown,
}

/**
 * Each game as it was on the days somebody built it, for {@link KEPT_DAYS}.
 *
 * A day is put away before the first save of a later one. Then the folder is
 * still what it was when the last work ended, and a day on which nobody changes
 * anything makes none. Which day it was, the files say themselves: they
 * carry the time of their last change.
 *
 * Only for games in folders the app made. A day counts once its own file is
 * there, which is written last. Nothing here stops a game from being saved.
 */
export class EarlierDays {
  private readonly parts: typeof PARTS
  /** Until then the days before are put away already, or could not be. */
  private quietUntil = 0
  private projectPath: string | null = null
  /** Files of the open game that lack what was to be written: the folder is then no day somebody saw. */
  private readonly unsaved = new Set<string>()

  constructor(
    private readonly kept = new KeptGames(),
    parts: Partial<typeof PARTS> = {},
  ) {
    this.parts = { ...PARTS, ...parts }
  }

  /** Which game is open now. */
  open(projectPath: string | null): void {
    this.projectPath = projectPath
    this.quietUntil = 0
    this.unsaved.clear()
    this.parts.later(() => this.tidy())
  }

  /** Something of the open game is written next. */
  beforeSave(): void {
    const now = this.parts.now()
    if (now < this.quietUntil || !this.projectPath) return
    this.quietUntil = nextDay(now)
    if (this.unsaved.size === 0 && this.parts.isOwn(this.projectPath)) this.keep(this.projectPath)
  }

  /** How writing `file` of the open game went. */
  saved(file: string, isDone: boolean): void {
    if (isDone) this.unsaved.delete(file)
    else this.unsaved.add(file)
  }

  /** The days of a game, the newest first. Only those of which every file is there. */
  list(projectPath: string): EarlierDay[] {
    return this.look(projectPath, (dir) => this.wholeDaysIn(dir)) ?? []
  }

  private wholeDaysIn(dir: string): EarlierDay[] {
    const there = sizesIn(filesOf(dir))
    const oldest = this.oldest()
    const seen = new Set<string>()
    return this.daysIn(dir)
      .filter(({ keptAt }) => keptAt >= oldest)
      .filter(({ files }) => files.every((file) => there.get(nameOf(file)) === file.stored))
      .filter(({ changedAt }) => {
        const day = new Date(changedAt).toDateString()
        return !seen.has(day) && seen.add(day)
      })
  }

  /** Cheaper than {@link list}, for a menu. */
  hasAny(projectPath: string): boolean {
    const oldest = this.oldest()
    const isDay = (name: string) => Number.parseInt(name, 10) >= oldest
    return this.look(projectPath, (dir) => [...sizesIn(daysOf(dir)).keys()].some(isDay)) ?? false
  }

  /** Write the game as it was into `target`. `false` when a file of it is damaged. */
  writeTo(projectPath: string, day: EarlierDay, target: string): boolean {
    const write = (dir: string) =>
      day.files.every((file) => {
        const bytes = isProjectRelativePath(file.path) ? readKept(filesOf(dir), file) : null
        if (!bytes) return false
        const path = join(target, file.path)
        GLib.mkdir_with_parents(GLib.path_get_dirname(path), 0o755)
        return GLib.file_set_contents(path, bytes)
      })
    return this.look(projectPath, write) ?? false
  }

  /** Forget the days and what was deleted from a game that is deleted itself. Answers what does it once the game is gone. */
  forgetting(projectPath: string): () => void {
    // Asked while it is there: afterwards its folder cannot say which game it was.
    const dir = this.look(projectPath, (kept) => kept)
    return () => {
      if (dir) this.kept.drop(dir)
    }
  }

  private oldest(): number {
    return this.parts.now() - KEPT_DAYS * DAY_MS
  }

  /** What `read` says of the folder kept for a game, `null` when there is none or it cannot be read. */
  private look<T>(projectPath: string, read: (dir: string) => T): T | null {
    try {
      const dir = this.kept.find(projectPath)
      return dir && read(dir)
    } catch (error) {
      console.warn('[EarlierDays] Could not look at the days:', error)
      return null
    }
  }

  private keep(projectPath: string): void {
    let dir: string | null = null
    try {
      const game = GLib.path_get_dirname(projectPath)
      const found = filesIn(game)
      const changedAt = Math.max(...found.map(({ writtenAt }) => writtenAt)) / 1000
      if (nextDay(changedAt) > this.parts.now()) return
      dir = this.kept.claim(projectPath)
      if (dir) this.write(dir, game, found, changedAt)
    } catch (error) {
      console.warn('[EarlierDays] Could not put a day away:', error)
      if (dir) this.makeRoom(dir)
    }
    this.parts.later(() => this.tidy())
  }

  /** Take back what a day that could not be finished takes: the save comes next, and the disk may be full. */
  private makeRoom(dir: string): void {
    try {
      this.dropUnused(dir)
    } catch (error) {
      console.warn('[EarlierDays] Could not make room:', error)
    }
  }

  private write(dir: string, game: string, found: readonly FoundFile[], changedAt: number): void {
    const [last] = this.daysIn(dir)
    const known = new Map(last?.files.map((file) => [file.path, file]))
    const there = sizesIn(filesOf(dir))
    const isKept = (file: KeptFile) => there.get(nameOf(file)) === file.stored
    const old: KeptFile[] = []
    const fresh: FoundFile[] = []
    for (const file of found) {
      const before = known.get(file.path)
      const isSame = before?.size === file.size && before.writtenAt === file.writtenAt && isKept(before)
      if (isSame) old.push(before)
      else fresh.push(file)
    }
    const size = fresh.reduce((sum, file) => sum + file.size, 0)
    if (size > this.parts.mostBytes / 2 || size + LEFT_FREE > this.parts.freeBytes(dir)) return

    const read = fresh.map((file) => {
      const [, bytes] = GLib.file_get_contents(join(game, file.path))
      return { ...file, bytes, mark: markOf(bytes) }
    })
    const { maps, needed } = listedIn(game)
    const missing = [...needed].find((path) => !found.some((file) => file.path === path))
    if (missing !== undefined) throw new Error(`"${missing}" is missing`)
    // Throws for a damaged one: such a day does not open, and is not worth an older one.
    for (const { path, bytes } of read) if (needed.has(path)) parse(bytes)
    if (last?.files.every(isKept) && isSameGame(last.files, [...old, ...read])) return

    const files = [...old]
    for (const { bytes, ...file } of read) {
      const name = nameOf(file)
      const packed = pack(file.path, bytes)
      if (there.get(name) !== packed.length) this.parts.put(join(filesOf(dir), name), packed)
      there.set(name, packed.length)
      files.push({ ...file, stored: packed.length })
    }
    const at = new Map(found.map(({ path, writtenAt }) => [path, writtenAt]))
    const newest = [...maps].sort((one, other) => (at.get(other.path) ?? 0) - (at.get(one.path) ?? 0))[0]
    const day: EarlierDay = {
      changedAt,
      keptAt: this.parts.now(),
      mapCount: maps.length,
      mapId: newest?.id ?? null,
      files,
    }
    // Last: until it is there the files above belong to no day.
    this.parts.put(join(daysOf(dir), `${day.keptAt}.json`), new TextEncoder().encode(JSON.stringify(day)))
  }

  /** Drop what is too old, and the oldest days while all together take too much. Never the last day of a game for that. */
  tidy(): void {
    try {
      const oldest = this.oldest()
      const games = this.kept.all().map((dir) => {
        const days = this.daysIn(dir)
        for (const day of days) if (day.keptAt < oldest) this.deleteDay(dir, day)
        return { dir, days: days.filter((day) => day.keptAt >= oldest), bytes: this.dropUnused(dir) }
      })
      let bytes = games.reduce((sum, game) => sum + game.bytes, 0)
      while (bytes > this.parts.mostBytes) {
        const [game] = games
          .filter(({ days }) => days.length > 1)
          .sort((one, other) => (one.days.at(-1)?.keptAt ?? 0) - (other.days.at(-1)?.keptAt ?? 0))
        const day = game?.days.pop()
        if (!game || !day) break
        this.deleteDay(game.dir, day)
        bytes -= game.bytes
        game.bytes = this.dropUnused(game.dir)
        bytes += game.bytes
      }
      this.kept.tidy()
    } catch (error) {
      console.warn('[EarlierDays] Could not tidy up:', error)
    }
  }

  /** Its own file goes first: without it the others belong to no day. */
  private deleteDay(dir: string, { keptAt }: EarlierDay): void {
    this.parts.remove(join(daysOf(dir), `${keptAt}.json`))
  }

  /** Delete the files no day names, and answer how much the others take. */
  private dropUnused(dir: string): number {
    const used = new Set(this.daysIn(dir).flatMap(({ files }) => files.map(nameOf)))
    let bytes = 0
    for (const [name, size] of sizesIn(filesOf(dir))) {
      if (used.has(name)) bytes += size
      else this.parts.remove(join(filesOf(dir), name))
    }
    // Empty ones only: this never deletes a folder with something in it.
    if (bytes === 0) for (const empty of [filesOf(dir), daysOf(dir)]) GLib.rmdir(empty)
    return bytes
  }

  /** What was put away last comes first. A file that is no day is deleted, one that cannot be read throws. */
  private daysIn(dir: string): EarlierDay[] {
    const days: EarlierDay[] = []
    for (const name of sizesIn(daysOf(dir)).keys()) {
      const path = join(daysOf(dir), name)
      const [, bytes] = GLib.file_get_contents(path)
      const day = /^\d+\.json$/.test(name) ? dayFrom(bytes) : null
      if (day) days.push(day)
      else this.parts.remove(path)
    }
    return days.sort((one, other) => other.keptAt - one.keptAt)
  }
}

function onIdle(work: () => void): void {
  GLib.idle_add(GLib.PRIORITY_LOW, () => {
    work()
    return GLib.SOURCE_REMOVE
  })
}

function dayFrom(bytes: Uint8Array): EarlierDay | null {
  try {
    const day = parse(bytes) as EarlierDay
    return Number.isFinite(day.keptAt) && Number.isFinite(day.changedAt) && Array.isArray(day.files) ? day : null
  } catch {
    return null
  }
}

function isSameGame(before: readonly KeptFile[], now: readonly Pick<KeptFile, 'path' | 'mark'>[]): boolean {
  const marks = new Map(before.map(({ path, mark }) => [path, mark]))
  return before.length === now.length && now.every(({ path, mark }) => marks.get(path) === mark)
}

/** The maps of the game in `dir`, and the files without which it does not open. Throws when its project file is damaged. */
function listedIn(dir: string): { maps: { id: string; path: string }[]; needed: ReadonlySet<string> } {
  const project = parse(GLib.file_get_contents(join(dir, PROJECT))[1]) as Record<
    'maps' | 'spriteSets',
    { id: string; path: string }[] | undefined
  >
  const maps = (project.maps ?? []).map(({ id, path }) => ({ id, path: inside(path) }))
  const sheets = (project.spriteSets ?? []).map(({ path }) => inside(path))
  return { maps, needed: new Set([PROJECT, ...maps.map(({ path }) => path), ...sheets]) }
}

function freeBytes(dir: string): number {
  const info = Gio.File.new_for_path(dir).query_filesystem_info('filesystem::free', null)
  // Not every file system says it.
  return info.has_attribute('filesystem::free') ? info.get_attribute_uint64('filesystem::free') : Number.MAX_VALUE
}

/** `io` that puts the day before away before it changes anything. */
export function keepingDays(io: ProjectStoreIo, days: Pick<EarlierDays, 'beforeSave' | 'saved'>): ProjectStoreIo {
  const first = (file: string, change: () => boolean): boolean => {
    days.beforeSave()
    const isDone = change()
    days.saved(file, isDone)
    return isDone
  }
  return {
    ...io,
    writeText: (path, text) => first(path, () => io.writeText(path, text)),
    writeBinary: (path, bytes) => first(path, () => io.writeBinary(path, bytes)),
    copy: (from, to) => first(to, () => io.copy(from, to)),
    remove: (path) => first(path, () => io.remove(path)),
    addInFolder: (folder, path, bytes) => first(join(folder, path), () => io.addInFolder(folder, path, bytes)),
  }
}
