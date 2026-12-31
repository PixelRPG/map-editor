import {
  type FileMarks,
  type FilePartOp,
  type ProjectOp,
  SOUNDS_SET_KIND,
  type FileWantedOp,
  storedTitle,
  TITLE_SET_KIND,
  type TitleConfig,
  type SoundEntry,
  licenceFileOf,
  MAX_FILE_BYTES,
  namedFiles,
  projectPathFrom,
  sanitizeSounds,
  type ProjectFileKind,
  type GameProjectResource,
  SPRITESET_UPDATE_KIND,
  type ValueOp,
  type SpriteSetData,
  type SoundsSetOp,
} from '@pixelrpg/engine'
import { FileExchange, type FileExchangeHost } from './file-exchange.ts'
import type { ProjectSyncSession } from './project-store-broadcast.ts'
import { contentMark } from './content-mark.ts'
import type { ProjectStoreIo } from './project-store-persistence.ts'

/** The project folder. Plain text work: the specs run on Node as well, without GLib. */
const folderOf = ({ path }: GameProjectResource) => path.slice(0, path.lastIndexOf('/')) || '.'

/** The mark an imported sound or title picture has in its name. */
const markIn = (path: string) => /^(?:sounds|title)\/.*-([0-9a-f]{16})\.\w+$/.exec(path)?.[1]

/** What {@link SharedFiles} needs of the open project. */
export interface SharedFilesHost {
  io(): ProjectStoreIo
  resource(): GameProjectResource | null
  session(): ProjectSyncSession | null
  /** Everything that was wanted has been dealt with. */
  done(result: { arrived: readonly string[]; leftOut: readonly string[] }): void
}

/**
 * The files of the project that friends give each other: the sounds, licence
 * texts and the title picture.
 *
 * It knows which of them this side may give away, and what of an edit of
 * somebody else is not taken over because it names a file they were not given.
 * With several friends it asks each one on their own line for what they told of.
 */
export class SharedFiles {
  /** By line, whoever told of a file has it. */
  private readonly _files = new Map<string, FileExchange>()

  /**
   * The files this side named itself or received. Somebody else can name any
   * file in the folder with an edit, and must not get it for that.
   */
  private _mayGive = new Set<string>()
  /** The {@link contentMark} of files without one in their name. A file of a game is never written over. */
  private readonly _marks = new Map<string, string>()

  constructor(private readonly host: SharedFilesHost) {}

  private get io(): ProjectStoreIo {
    return this.host.io()
  }

  private get resource(): GameProjectResource | null {
    return this.host.resource()
  }

  private get session(): ProjectSyncSession | null {
    return this.host.session()
  }

  /** Another project is open: what it names was named here. */
  open(): void {
    this._mayGive = new Set(this.named().keys())
    this._marks.clear()
  }

  /** This side has the file by its own doing and may give it. */
  own(path: string): void {
    this._mayGive.add(path)
  }

  /** The session or the project is another: nothing is on its way any more. */
  restart(): void {
    this._files.clear()
  }

  /** The friend on this line is gone. */
  gone(line: string): void {
    this._files.get(line)?.close()
    this._files.delete(line)
  }

  /** Get those of `paths` that are not here from whoever told of them. */
  want(paths: Iterable<string>, from?: string): void {
    this._filesOf(from)?.want(paths)
  }

  give(op: FileWantedOp, from?: string): void {
    this._filesOf(from)?.give(op)
  }

  take(op: FilePartOp, from?: string): void {
    this._filesOf(from)?.take(op)
  }

  /** Whether files of the friend on this line are still on their way here. */
  isFetching(line = ''): boolean {
    return this._files.get(line)?.isBusy ?? false
  }

  /**
   * Gives what this side has to give at this moment, also when the game is
   * closed by then: for a friend who asks while this side is already leaving.
   */
  lastGiver(send: FileExchangeHost['send']): (op: FileWantedOp) => void {
    const { io, resource } = this
    if (!resource) return () => {}
    const [named, mayGive, folder] = [this.named(), new Set(this._mayGive), folderOf(resource)]
    const exchange = new FileExchange({
      send,
      named: () => named,
      has: () => true,
      read: (path, kind) => (mayGive.has(path) ? io.readInFolder(folder, path, MAX_FILE_BYTES[kind]) : null),
      store: () => false,
      done: () => {},
    })
    return (op) => exchange.give(op)
  }

  /** The files the project names right now. */
  named(): Map<string, ProjectFileKind> {
    const resource = this.resource
    if (!resource?.data) return new Map()
    const sets = (resource.data.spriteSets ?? []).flatMap(({ id, path }) => {
      const data = resource.spriteSets.get(id)?.data
      return data ? [{ path, data }] : []
    })
    return namedFiles(resource.data, sets)
  }

  private _filesOf(from = ''): FileExchange | null {
    const { session, resource } = this
    const line = session?.isGuest ? '' : from
    if (!session || !resource) return null
    const files = this._files.get(line) ?? this._fileExchange(session, resource, line)
    this._files.set(line, files)
    return files
  }

  private _fileExchange(session: ProjectSyncSession, resource: GameProjectResource, line: string): FileExchange {
    const folder = folderOf(resource)
    return new FileExchange({
      send: (build) => session.sendProjectOp(build, line || undefined),
      awaited: (path) => {
        for (const other of this._files.values()) {
          const here = other.awaited(path)
          if (here) return here
        }
        return null
      },
      named: () => this.named(),
      has: (path) => this.io.exists(`${folder}/${path}`),
      read: (path, kind) => (this._mayGive.has(path) ? this.io.readInFolder(folder, path, MAX_FILE_BYTES[kind]) : null),
      store: (path, bytes) => {
        const isStored = this.io.addInFolder(folder, path, bytes)
        if (isStored) this._mayGive.add(path)
        return isStored
      },
      done: (result) => this.host.done(result),
    })
  }

  /**
   * An edit of somebody else names a file that lies here and that this side
   * never named. Such a name is not taken over: once saved, it would look like
   * one of our own the next time the game is opened. Except when the mark in the
   * name, or beside the edit, fits what lies here: then they have the same file already.
   */
  private _isNotTheirs(path: string | null | undefined, marks?: FileMarks): boolean {
    const resource = this.resource
    const inside = path && resource ? projectPathFrom('', path) : null
    if (!resource || !inside || this._mayGive.has(inside)) return false
    if (!this.io.exists(`${folderOf(resource)}/${inside}`)) return false
    const said = marks && Object.hasOwn(marks, inside) ? marks[inside] : undefined
    const mark = markIn(inside) ?? said
    if (mark && this._markOf(inside) === mark) {
      this._mayGive.add(inside)
      return false
    }
    console.warn(`[ProjectStore] Somebody else's edit names "${inside}", which lies here: not taken over`)
    return true
  }

  /** What is in a file of the game, in short. */
  private _markOf(path: string): string | null {
    const known = this._marks.get(path)
    if (known !== undefined) return known
    const resource = this.resource
    const bytes = resource && this.io.readInFolder(folderOf(resource), path, MAX_FILE_BYTES.sound)
    if (!bytes) return null
    const mark = contentMark(bytes)
    this._marks.set(path, mark)
    return mark
  }

  /** `op` with what is in the files it names, for a friend with files of the same name. */
  marked(op: ProjectOp): ProjectOp {
    const { payload } = op as { payload: { sounds?: SoundEntry[]; title?: TitleConfig | null; data?: SpriteSetData } }
    let paths: Array<string | undefined> = []
    if (op.kind === SOUNDS_SET_KIND) paths = (payload.sounds ?? []).flatMap((one) => [one.path, one.licenseFile])
    else if (op.kind === TITLE_SET_KIND) paths = [storedTitle(payload.title)?.image?.path]
    else if (op.kind === SPRITESET_UPDATE_KIND && payload.data) return { ...op, ...this.marksOfSheet(payload.data) }
    return { ...op, ...this._marksOf(paths) }
  }

  marksOfSheet(data: SpriteSetData): { marks?: FileMarks } {
    return this._marksOf([licenceFileOf(`spritesets/${data.id}.json`, data)])
  }

  private _marksOf(paths: ReadonlyArray<string | null | undefined>): { marks?: FileMarks } {
    const marks: Record<string, string> = {}
    for (const path of paths) {
      const inside = path ? projectPathFrom('', path) : null
      if (!inside || markIn(inside) || !this._mayGive.has(inside)) continue
      const mark = this._markOf(inside)
      if (mark) marks[inside] = mark
    }
    return Object.keys(marks).length > 0 ? { marks } : {}
  }

  /** What the peer sends of a sheet names no file of ours that it was not given. */
  theirValue(op: ValueOp): ValueOp {
    if (op.kind === TITLE_SET_KIND) {
      const { title, before } = op.payload
      return {
        ...op,
        payload: { ...(before === undefined ? {} : { before }), title: this._theirTitle(title, op.marks) },
      }
    }
    if (op.kind !== SPRITESET_UPDATE_KIND) return op
    const { data, before } = op.payload
    const payload = {
      data: this.theirSheet(data, op.marks),
      ...(before ? { before: this.theirSheet(before, op.marks) } : {}),
    }
    return { ...op, payload }
  }

  theirSoundsSet(op: SoundsSetOp): SoundsSetOp {
    const { sounds, before } = op.payload
    const payload = {
      sounds: this._theirSounds(sounds, op.marks),
      ...(before ? { before: this._theirSounds(before, op.marks) } : {}),
    }
    return { ...op, payload }
  }

  theirSheet(data: SpriteSetData, marks?: FileMarks): SpriteSetData {
    if (!this._isNotTheirs(licenceFileOf(`spritesets/${data.id}.json`, data), marks)) return data
    const { licenseFile: _, ...properties } = data.properties ?? {}
    return { ...data, properties }
  }

  private _theirSounds(sounds: readonly SoundEntry[], marks?: FileMarks): SoundEntry[] {
    return sanitizeSounds(sounds)
      .filter(({ path }) => !this._isNotTheirs(path, marks))
      .map(({ licenseFile, ...sound }) =>
        licenseFile === undefined || this._isNotTheirs(licenseFile, marks) ? sound : { ...sound, licenseFile },
      )
  }

  private _theirTitle(title: TitleConfig | null, marks?: FileMarks): TitleConfig | null {
    const stored = storedTitle(title)
    return this._isNotTheirs(stored?.image?.path, marks) ? storedTitle({ skip: stored?.skip }) : stored
  }
}
