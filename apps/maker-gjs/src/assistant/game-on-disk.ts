import GLib from '@girs/glib-2.0'

import { DeletedParts, type DeletedPartsDisk } from '../services/deleted-parts.ts'
import { deletedPartsDisk } from '../services/deleted-parts.disk.ts'
import { type BuiltStep } from '../services/built-step.ts'
import { askOpenApp, doForFigure, type FigureDeed, type FigureOutcome } from '../services/figure-door.ts'
import { inTheFormOf, inTheFormOfAnother } from '../services/file-form.ts'
import { FolderDigest } from '../services/folder-digest.ts'
import { GameHolds, type Refused } from '../services/game-holds.ts'
import { loadProjectAsAtlas } from '../services/project-loader.ts'
import { ProjectStore } from '../services/project-store.ts'
import { DEFAULT_PROJECT_STORE_IO, type ProjectStoreIo, writeMapData } from '../services/project-store-persistence.ts'
import { Refusal } from './tool.ts'

const WHY: Readonly<Record<Refused, string>> = {
  open:
    'The game is open in the maker on this computer. What is changed from here would be lost there. ' +
    'Ask for it to be closed: going back to the list of games is enough. Then call again. Papers stay as they are.',
  busy: 'Another assistant is changing this game. Papers stay as they are; call again in a moment.',
  unknown:
    'Nobody here can tell whether the game is open in the maker, and what is changed would be lost then: ' +
    'the session bus (DBUS_SESSION_BUS_ADDRESS) is missing or does not answer. Papers stay as they are.',
}

export const IN_APP = {
  paused: 'The person has paused the assistant in the maker, where the game is open. Papers stay as they are.',
  busy: 'The person is drawing on a map or playing in the maker right now, or a map is just being opened. Call again in a moment.',
  unsaved:
    'The maker, where the game is open, cannot write: the folder of the game does not take its files. ' +
    'The person sees a message about it.',
  run:
    'Friends play the game in the maker right now. A new map, and a part of the game that is used for the first time, ' +
    'have to wait until they stop, and so does all of this call.',
} as const

/**
 * The game an assistant works on, while the person may open it in the app at any
 * moment. Nothing is written but in {@link change}, and what the tools see is
 * what is in the folder: the app may have changed it since the last call.
 */
export class GameOnDisk {
  private current: ProjectStore | null = null
  private mayWrite = false
  /** The texts that wait to be written, by their file, while {@link atOnce} runs; `null` for a file that goes. */
  private held: Map<string, string | null> | null = null
  /** What is kept of deleted parts, or not any more, once the files are written. */
  private heldParts: (() => void)[] | null = null
  private readonly digest = new FolderDigest()
  private seen: string | null = null
  /** The app has the game open and has written all of it: what is built goes there and not into the files. */
  private isInApp = false

  /** Whether {@link build} works for the app that has the game open. */
  get isOpenInApp(): boolean {
    return this.isInApp
  }

  constructor(
    readonly path: string,
    private readonly holds: GameHolds = new GameHolds(),
    private readonly askApp: typeof askOpenApp = askOpenApp,
  ) {}

  /** The game as it was read last. {@link refresh} comes first. */
  get store(): ProjectStore {
    if (!this.current) throw new Error('The game was not read yet')
    return this.current
  }

  /** Reads the game again if something in its folder is not as it was. */
  async refresh(): Promise<void> {
    const now = this.digest.of(GLib.path_get_dirname(this.path))
    if (this.current && now !== null && now === this.seen) return
    await this.read()
    this.seen = now
  }

  /** Runs `work` on the game as it is in the folder now, with the app kept out until it is done. */
  async change<T>(work: () => Promise<T>): Promise<T> {
    const outcome = await this.holds.write(this.path, async () => {
      this.mayWrite = true
      try {
        // Also when nothing changed: what an old game gets when it is opened is written only here.
        await this.read()
        return await work()
      } finally {
        this.mayWrite = false
        this.seen = this.digest.of(GLib.path_get_dirname(this.path))
      }
    })
    if (typeof outcome === 'string') throw new Refusal(WHY[outcome])
    return outcome.done
  }

  /** {@link change}, or while the game is open in the app, `work` on what is in it, for the app to do at the end of {@link atOnce}. */
  async build<T>(work: () => Promise<T>): Promise<T> {
    const saved = await this.askApp(this.path, { do: 'save' })
    const problem = saved && 'problem' in saved ? saved.problem : null
    // An older app knows no such call, and is then asked to close the game.
    if (!saved || problem?.kind === 'closed' || problem?.kind === 'size') return this.change(work)
    if (problem) throw new Refusal(inAppWords(problem))
    await this.refresh()
    this.isInApp = true
    try {
      return await work()
    } finally {
      this.isInApp = false
    }
  }

  /**
   * Gives a figure pictures or takes them back, also while the game is open in
   * the app: then the app does it, so the person sees it at once and nothing is lost.
   */
  async forFigure(deed: FigureDeed): Promise<FigureOutcome> {
    const outcome = await this.askApp(this.path, deed)
    const isClosed = outcome && 'problem' in outcome && outcome.problem.kind === 'closed'
    if (outcome && !isClosed) return outcome
    return this.change(() => doForFigure(this.store, deed))
  }

  /**
   * Runs `work` on the game in memory, and writes each file it changed once and
   * at the end: all of them or none. With `isTry` none, and the game is read
   * anew the next time. A map without a window has nobody else who writes it.
   * `step` is the same work for the app, which does it instead while the game is open there.
   */
  async atOnce<T>(
    work: () => Promise<T>,
    { isTry = false, step }: { isTry?: boolean; step: () => BuiltStep },
  ): Promise<T> {
    const { store } = this
    if (this.isInApp) {
      const built = step()
      try {
        const answer = await work()
        if (!isTry) await this.buildInApp(built)
        return answer
      } finally {
        this.current = null
      }
    }
    const [held, maps] = [new Map<string, string | null>(), new Set<string>()]
    const parts: (() => void)[] = []
    this.held = held
    this.heldParts = parts
    const forget = store.on('closed-map-edited', ({ mapId }) => maps.add(mapId))
    let isWritten = false
    try {
      const answer = await work()
      if (isTry) return answer
      const io = this.guarded(DEFAULT_PROJECT_STORE_IO)
      const areReady = [...maps].every((id) => {
        const map = store.resource?.maps.get(id)
        // One that was painted and is gone again has its file taken away.
        return map === undefined || writeMapData(io, this.path, map.sourcePath, map.mapData)
      })
      this.writeNewMapsAsOthers(held)
      isWritten = areReady && store.unsaved === null && writeAll(held)
      if (!isWritten) throw new Refusal('The files of the game could not be written.')
      return answer
    } finally {
      forget()
      this.held = null
      this.heldParts = null
      if (isWritten) for (const keep of parts) keep()
      else this.current = null
    }
  }

  private async buildInApp(step: BuiltStep): Promise<void> {
    const outcome = await this.askApp(this.path, { do: 'build', step })
    if (!outcome) throw new Refusal('The maker did not answer. Look at the game again before you call once more.')
    if ('problem' in outcome) throw new Refusal(inAppWords(outcome.problem))
  }

  /** A map that is new has no form yet, so it gets that of one that is there. */
  private writeNewMapsAsOthers(files: Map<string, string | null>): void {
    const maps = [...(this.store.resource?.maps.values() ?? [])].map(({ sourcePath }) => sourcePath)
    const other = maps.map(textIn).find((text) => text !== null)
    if (!other) return
    for (const path of maps) {
      const text = files.get(path)
      if (text && !DEFAULT_PROJECT_STORE_IO.exists(path)) files.set(path, inTheFormOfAnother(other, text))
    }
  }

  private async read(): Promise<void> {
    const project = await loadProjectAsAtlas(this.path)
    if (!project.resource.data) throw new Error(`The game at ${this.path} cannot be read.`)
    const store = new ProjectStore(
      this.guarded(DEFAULT_PROJECT_STORE_IO),
      new DeletedParts(this.guardedParts(deletedPartsDisk())),
    )
    store.setProject(project)
    this.current = store
  }

  /** The place the maker reads: what goes here can be brought back there. */
  private guardedParts(disk: DeletedPartsDisk): DeletedPartsDisk {
    const only = (write: () => void) => {
      if (this.heldParts) this.heldParts.push(write)
      else if (this.mayWrite) write()
    }
    return {
      ...disk,
      write: (path, part, picture) => only(() => disk.write(path, part, picture)),
      remove: (path, kind, id) => only(() => disk.remove(path, kind, id)),
    }
  }

  private guarded(io: ProjectStoreIo): ProjectStoreIo {
    const only = <A extends unknown[]>(write: (...args: A) => boolean) => {
      return (...args: A) => this.mayWrite && write(...args)
    }
    return {
      ...io,
      writeText: only((path, text) =>
        this.held ? this.held.set(path, text) !== undefined : writeInForm(io, path, text),
      ),
      writeBinary: only(io.writeBinary),
      copy: only(io.copy),
      remove: only((path) => (this.held ? this.held.set(path, null) !== undefined : io.remove(path))),
      addInFolder: only(io.addInFolder),
    }
  }
}

/** Why the app did nothing. */
function inAppWords(problem: Extract<FigureOutcome, { problem: unknown }>['problem']): string {
  if (problem.kind === 'changed') {
    return `The person just changed the same in the maker: ${problem.names.join(', ')}. Look again, then call again.`
  }
  if (problem.kind === 'closed') return 'The game was just closed in the maker. Call again.'
  return problem.kind in IN_APP
    ? IN_APP[problem.kind as keyof typeof IN_APP]
    : 'The maker, where the game is open, does not take that. Ask for the game to be closed there, then call again.'
}

function textIn(path: string): string | null {
  const bytes = DEFAULT_PROJECT_STORE_IO.exists(path) ? DEFAULT_PROJECT_STORE_IO.readBinary(path) : null
  return bytes && new TextDecoder().decode(bytes)
}

/** Writes a file so that only what changed in it looks changed to somebody who reads it. */
function writeInForm(
  io: Pick<ProjectStoreIo, 'exists' | 'readBinary' | 'writeText'>,
  path: string,
  text: string,
  before = io.exists(path) ? io.readBinary(path) : null,
): boolean {
  return io.writeText(path, before ? inTheFormOf(new TextDecoder().decode(before), text) : text)
}

/** Writes all of `files` and then takes away those that go, or puts back what it wrote when one cannot be. */
export function writeAll(
  files: ReadonlyMap<string, string | null>,
  io: Pick<ProjectStoreIo, 'exists' | 'readBinary' | 'writeText' | 'writeBinary' | 'remove'> = DEFAULT_PROJECT_STORE_IO,
): boolean {
  const written: [path: string, before: Uint8Array | null][] = []
  for (const [path, text] of files) {
    if (text === null) continue
    const before = io.exists(path) ? io.readBinary(path) : null
    if (!writeInForm(io, path, text, before)) {
      for (const [file, old] of written) {
        if (old) io.writeBinary(file, old)
        else io.remove(file)
      }
      return false
    }
    written.push([path, before])
  }
  // Last, for they cannot be put back. One that stays is a file nobody names.
  for (const [path, text] of files) if (text === null) io.remove(path)
  return true
}
