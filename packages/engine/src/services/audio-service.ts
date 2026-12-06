import { Logger, Sound, SoundManager } from 'excalibur'
import type { SoundEntry } from '../types/data/SoundEntry.ts'
import { toFetchUrl } from '../utils/file.ts'
import { isBuiltinSoundPath } from '../types/data/SoundEntry.ts'
import { resolveBuiltinSoundFile } from './builtin-sounds.ts'

/** The mixer channels. `music` is wired for the music step; only `sfx` is loaded today. */
export const AUDIO_CHANNELS = ['music', 'sfx'] as const

export type AudioChannel = (typeof AUDIO_CHANNELS)[number]

/** Per-play overrides. */
export interface PlaySoundOptions {
  /** Volume 0 to 1 for this play, multiplied with the entry's own. */
  volume?: number
  /** Pitch shift in cents for this play (Web Audio `detune`). */
  pitch?: number
}

/** What a game system asks sound of. The only seam a test needs to double. */
export interface AudioPlayer {
  play(entry: SoundEntry, options?: PlaySoundOptions): void
}

/** Where the bytes of one bank entry live, or `undefined` when this host cannot say. */
export type SoundUrlResolver = (entry: SoundEntry) => string | undefined

/**
 * Resolve bank paths to fetchable URLs. `builtin:<id>` paths live under the
 * engine package (`assetRoot` is that package's directory); every other path
 * is project-relative and goes through `projectPath`.
 */
export function soundUrlResolver(
  assetRoot: string | undefined,
  projectPath: (path: string) => string,
): SoundUrlResolver {
  return (entry) => {
    if (isBuiltinSoundPath(entry.path)) {
      const file = resolveBuiltinSoundFile(entry.path)
      if (file === undefined || assetRoot === undefined) return undefined
      return toFetchUrl(`${assetRoot.replace(/\/+$/, '')}/${file}`)
    }
    return toFetchUrl(projectPath(entry.path))
  }
}

/** Voices that may sound at once, per channel. */
const MAX_VOICES: Record<AudioChannel, number> = { music: 1, sfx: 8 }

/**
 * The project's sound, platform-free: one Excalibur `SoundManager` with a
 * `music` and an `sfx` channel. Entries decode in {@link load}, which a host
 * calls at project load — decoding is synchronous in GJS, so it must never
 * happen on the frame a sound is wanted. {@link play} is allocation-light and
 * does no work when nothing is loaded.
 */
export class AudioService implements AudioPlayer {
  private readonly logger = Logger.getInstance()
  private readonly manager: SoundManager<AudioChannel, string>
  private readonly loaded = new Set<string>()
  private pending: Promise<void> | null = null
  private ready = false

  constructor(entries: readonly SoundEntry[], urlFor: SoundUrlResolver) {
    const sounds: Array<{ sound: Sound<string>; name: string; channel: AudioChannel; volume?: number }> = []
    for (const entry of entries) {
      if (entry.kind !== 'sfx') continue
      const url = urlFor(entry)
      if (url === undefined) {
        this.logger.warn(`[AudioService] no file for sound "${entry.id}" (${entry.path})`)
        continue
      }
      sounds.push({
        sound: new Sound({ name: entry.id, paths: [url], loop: entry.loop === true }),
        name: entry.id,
        channel: 'sfx',
        ...(entry.volume !== undefined ? { volume: entry.volume } : {}),
      })
      this.loaded.add(entry.id)
    }
    this.manager = new SoundManager<AudioChannel, string>({
      channels: [
        { name: 'music', maxConcurrentTracks: MAX_VOICES.music },
        { name: 'sfx', maxConcurrentTracks: MAX_VOICES.sfx, voiceStealing: true },
      ],
      sounds,
    })
  }

  /** True once {@link load} finished and at least tried every entry. */
  get isReady(): boolean {
    return this.ready
  }

  /** Decode every `sfx` entry. Idempotent; a failure is logged and leaves the service silent. */
  load(): Promise<void> {
    this.pending ??= this.manager
      .load()
      .then(() => {
        this.ready = true
      })
      .catch((error: unknown) => {
        this.logger.warn(`[AudioService] loading the sound bank failed: ${String(error)}`)
      })
    return this.pending
  }

  play(entry: SoundEntry, options?: PlaySoundOptions): void {
    if (!this.ready || !this.loaded.has(entry.id)) return
    this.manager.start(entry.id, options)
  }

  /** Stop one sound, or everything when no id is given. */
  stop(id?: string): void {
    if (id === undefined) this.manager.stop()
    else if (this.loaded.has(id)) this.manager.stop(id)
  }

  setChannelVolume(channel: AudioChannel, volume: number): void {
    this.manager.channel.setVolume(channel, Math.min(1, Math.max(0, volume)))
  }

  setMuted(muted: boolean): void {
    if (muted) this.manager.mute()
    else this.manager.unmute()
  }
}
