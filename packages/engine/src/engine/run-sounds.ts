import { Logger } from 'excalibur'
import { AudioService, type AudioPlayer, type SoundUrlResolver, soundUrlResolver } from '../services/audio-service.ts'
import type { AudioSettings } from '../services/audio-settings.ts'
import { fileNameProblem, fileProblem, MAX_ALL_FILES_BYTES } from '../services/received-file.ts'
import { isShortNoise } from '../services/sound-seconds.ts'
import type { SoundShelf } from '../services/sound-shelf.ts'
import { isBuiltinSoundPath, type SoundEntry } from '../types/data/SoundEntry.ts'
import { loadBinaryFile } from '../utils/file.ts'
import { sameJsonValue } from '../utils/json-edit.ts'

export interface RunSoundsHost {
  /** The sounds of the game as the run has it. */
  bank(): readonly SoundEntry[]
  /** Where a file of the project that is open here lies; `null` = it never had that one. */
  pathOf(path: string): string | null
  assetRoot(): string | undefined
  settings(): AudioSettings | undefined
  /** Where the files of somebody else are kept. */
  shelf(): SoundShelf
  /** Other sounds are played from now on: music may begin, change or end. */
  changed(): void
}

/** A file that came from the device that leads. */
interface Brought {
  readonly at: string
  /** Longer than a noise may be, which is unpacked whole. */
  readonly isOnlyMusic: boolean
}

/** A file is read by its address, and with one of these that is another file than the name says. */
const LEADS_ELSEWHERE = /[%?#]/

/** The sound of a run: what plays it, as long as the run lasts, and the files that came from the device that leads. */
export class RunSounds {
  private readonly logger = Logger.getInstance()
  private service: AudioService | null = null
  /** The bank {@link service} plays. */
  private taken: readonly SoundEntry[] = []
  /** By their path in the game, which names no file here. */
  private readonly brought = new Map<string, Brought>()
  private broughtBytes = 0
  private _changes = 0

  constructor(private readonly host: RunSoundsHost) {}

  /**
   * What scenes hold as their `AudioPlayer`: it outlives any one service, so a
   * run can end (service disposed, context closed) and the next one start a new
   * service without rebuilding the scene. Silent and not ready while there is none.
   */
  readonly player: AudioPlayer = Object.defineProperties(
    {
      play: (...args: Parameters<AudioPlayer['play']>) => this.service?.play(...args),
      currentMusic: () => this.service?.currentMusic() ?? null,
      startMusic: (...args: Parameters<AudioService['startMusic']>) => this.service?.startMusic(...args),
      stopMusic: (fadeMs: number) => this.service?.stopMusic(fadeMs),
      holdMusic: (held: boolean) => this.service?.holdMusic(held),
      cueVisible: () => this.service?.cueVisible() ?? false,
    },
    { isReady: { get: () => this.service?.isReady ?? false, enumerable: true } },
  ) as AudioPlayer

  /** Goes up whenever {@link missing} may answer something else. */
  get changes(): number {
    return this._changes
  }

  /**
   * Decode the sounds of the run now, as it begins, so no frame ever waits on
   * a decode (it is synchronous in GJS). A bank that fails to load leaves
   * the game silent, never broken.
   */
  async load(): Promise<void> {
    if (this.service) return
    this.note()
    if (this.taken.length === 0 || typeof AudioContext === 'undefined') return
    this.service = new AudioService(this.taken, this.urlFor, this.host.settings())
    await this.service.load()
  }

  /** The bank may be another one by now, and a file may have come. */
  async take(): Promise<void> {
    if (!this.service) return this.load()
    if (sameJsonValue(this.taken, this.host.bank())) return
    this.note()
    await this.renew(this.service)
  }

  private async renew(service: AudioService): Promise<void> {
    // What is there now is known at once, and only then somebody may ask for music.
    const isDecoded = service.take(this.taken)
    this.host.changed()
    await isDecoded
  }

  private note(): void {
    this.taken = structuredClone(this.host.bank())
    this._changes++
  }

  /** Files of the project that came after it was opened. */
  async loadMissing(): Promise<void> {
    await this.service?.loadMissing()
  }

  private readonly urlFor: SoundUrlResolver = (entry) => {
    const { host } = this
    const brought = this.brought.get(entry.path)
    // Asked at each use: the same file may be music now and a noise after the next edit.
    if (entry.kind === 'sfx' && brought?.isOnlyMusic) return undefined
    const isOurs = isBuiltinSoundPath(entry.path)
    const at = isOurs ? entry.path : (brought?.at ?? host.pathOf(entry.path))
    return at === null ? undefined : soundUrlResolver(host.assetRoot(), () => at)(entry)
  }

  // ───────────────────────────────────────────────── files of a run that another device leads

  /** The files of the bank nobody has here, by their path in the game. */
  missing(): string[] {
    const paths = this.taken.map(({ path }) => path).filter((path) => this.isMissing(path))
    return [...new Set(paths)]
  }

  private isMissing(path: string): boolean {
    if (isBuiltinSoundPath(path) || this.brought.has(path) || this.host.pathOf(path) !== null) return false
    return fileNameProblem(path, 'sound') === null && this.broughtBytes < MAX_ALL_FILES_BYTES
  }

  /** One of them has come. It is heard from its next start on. */
  async bring(path: string, bytes: Uint8Array): Promise<void> {
    if (!this.missing().includes(path) || fileProblem(path, 'sound', bytes)) return
    try {
      this.brought.set(path, { at: this.host.shelf().keep(bytes, path), isOnlyMusic: !isShortNoise(bytes) })
    } catch (error) {
      this.logger.warn(`[RunSounds] no room for the sound "${path}", so it stays silent: ${String(error)}`)
      return
    }
    this.broughtBytes += bytes.length
    if (this.service) await this.renew(this.service)
  }

  /**
   * What is in a file of the bank, for somebody who lacks it; `null` for everything else, and for
   * what is no sound: somebody who builds along may have named it.
   */
  async fileOf(path: string): Promise<Uint8Array | null> {
    const at = this.mayGive(path) ? this.host.pathOf(path) : null
    const bytes = at === null ? null : await loadBinaryFile(at).catch(() => null)
    if (!bytes) return null
    // Whoever sends it says what is too large.
    return [null, 'size'].includes(fileProblem(path, 'sound', bytes)) ? bytes : null
  }

  private mayGive(path: string): boolean {
    if (isBuiltinSoundPath(path) || fileNameProblem(path, 'sound') || LEADS_ELSEWHERE.test(path)) return false
    return this.host.bank().some((sound) => sound.path === path)
  }

  // ───────────────────────────────────────────────── the end

  /** Another run begins behind a save. `back` = it did not, and this one goes on; `end` = it did. */
  setAside(): { back(): void; end(): void } {
    const { service, taken } = this
    this.service = null
    return {
      back: () => Object.assign(this, { service, taken }),
      end: () => void service?.dispose(),
    }
  }

  /** The run is over: tracks stop, decks release, the audio context closes. */
  async dispose(): Promise<void> {
    const { service } = this
    this.service = null
    await service?.dispose()
  }

  /** So is the game: nobody needs the files that came with it. */
  async end(): Promise<void> {
    await this.dispose()
    this.brought.clear()
    this.broughtBytes = 0
    this.host.shelf().clear()
  }
}
