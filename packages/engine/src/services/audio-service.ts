import { AudioContextFactory, Logger, Sound, SoundManager } from 'excalibur'
import type { MapMusic } from '../types/data/MapData.ts'
import type { SoundEntry } from '../types/data/SoundEntry.ts'
import { toFetchUrl } from '../utils/file.ts'
import { isBuiltinSoundPath } from '../types/data/SoundEntry.ts'
import { resolveBuiltinSoundFile } from './builtin-sounds.ts'
import { AUDIO_SETTING_DEFAULTS, type AudioSettingsValues, type MixLevels, mixLevels } from './audio-mix.ts'
import type { AudioSettings } from './audio-settings.ts'
import { endStream } from './end-stream.ts'
import { MUSIC_CROSSFADE_MS } from './music-plan.ts'

/**
 * The mixer channels. Music streams through two decks, `music` and `music-b`,
 * so a crossfade is two gain ramps on two channels; `sfx` holds the decoded effects.
 */
const AUDIO_CHANNELS = ['music', 'music-b', 'sfx'] as const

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
  /** True once sounds can play; a run may begin before the bank is decoded. Absent = always. */
  readonly isReady?: boolean
  /** What the music deck is playing now, `null` when silent. Absent = this backend has no music. */
  currentMusic?(): MapMusic | null
  /**
   * Stream `entry` as the music; any music already playing fades out over
   * `fadeMs` (0 = a cut). The sound that already plays goes on where it is,
   * and only its volume moves there over `fadeMs`.
   */
  startMusic?(entry: SoundEntry, volume: number | undefined, fadeMs: number): void
  /** Stop the music, fading over `fadeMs` (0 = a cut), and release its pipeline. */
  stopMusic?(fadeMs: number): void
  /** Let the music stand still, or go on where it stood. Outlives a change of track. */
  holdMusic?(held: boolean): void
  /** True when the person wants every played sound captioned. Absent = no. */
  cueVisible?(): boolean
}

/** One of the two music decks: a channel, and the element streaming into it. */
interface Deck {
  readonly channel: 'music' | 'music-b'
  audio: HTMLAudioElement | null
  source: MediaElementAudioSourceNode | null
  /** How loud the game wants this track: the sound's own volume times the map's or zone's. */
  level: GainNode | null
  /** The music level, kept apart from the channel gain the crossfade ramps. */
  trim: GainNode | null
  release: ReturnType<typeof setTimeout> | null
}

/** One entry of the bank, and where its file is. */
interface Kept {
  readonly entry: SoundEntry
  readonly url: string
}

/** One that is decoded. */
interface Effect extends Kept {
  readonly sound: Sound<string>
  isLoaded: boolean
}

const gainOf = ({ volume = 1 }: Pick<SoundEntry, 'volume'>) => volume

const isLooped = ({ kind, loop }: SoundEntry) => loop ?? kind === 'music'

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

/** How loud music is: its own volume times the one of the map or the area. */
const mixOf = (entry: SoundEntry, volume = 1) => Math.min(1, Math.max(0, volume * gainOf(entry)))

const isSameSound = (one: Kept, other: Kept) =>
  one.url === other.url && one.entry.kind === other.entry.kind && isLooped(one.entry) === isLooped(other.entry)

/** Voices that may sound at once, per channel. */
const MAX_VOICES: Record<AudioChannel, number> = { music: 1, 'music-b': 1, sfx: 8 }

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
  private readonly effects = new Map<string, Effect>()
  private tracked = 0
  /** They were replaced or deleted, and may still ring. Out of the manager they would ring past volume and mute. */
  private ringing: Sound<string>[] = []
  private readonly music = new Map<string, Kept>()
  private readonly decks: Deck[] = [
    { channel: 'music', audio: null, source: null, level: null, trim: null, release: null },
    { channel: 'music-b', audio: null, source: null, level: null, trim: null, release: null },
  ]
  private active = -1
  private playing: (MapMusic & { readonly url: string }) | null = null
  private held = false
  private pending: Promise<void> | null = null
  private ready = false
  /** Music that is silent already and still has to be let go. */
  private readonly ending = new Set<Promise<void>>()

  private levels: MixLevels = mixLevels(AUDIO_SETTING_DEFAULTS)
  private stopListening: (() => void) | null = null

  constructor(
    entries: readonly SoundEntry[],
    private readonly urlFor: SoundUrlResolver,
    private readonly settings?: AudioSettings,
  ) {
    this.manager = new SoundManager<AudioChannel, string>({
      channels: [
        { name: 'music', maxConcurrentTracks: MAX_VOICES.music },
        { name: 'music-b', maxConcurrentTracks: MAX_VOICES['music-b'] },
        { name: 'sfx', maxConcurrentTracks: MAX_VOICES.sfx, voiceStealing: true },
      ],
      sounds: [],
    })
    this.put(entries)
    this.applySettings()
    this.stopListening = settings?.onChanged(() => this.applySettings()) ?? null
  }

  /** The gains the graph is set to now. */
  get mix(): MixLevels {
    return this.levels
  }

  cueVisible(): boolean {
    return this.settings?.cueVisible ?? AUDIO_SETTING_DEFAULTS.cueVisible
  }

  /**
   * Put the person's volumes on the graph: master (0 while muted) on the
   * manager's output, effects on the `sfx` channel, music on each deck's trim.
   * Gain sets only — nothing restarts and nothing runs per frame.
   */
  private applySettings(): void {
    const values: AudioSettingsValues = this.settings ?? AUDIO_SETTING_DEFAULTS
    const levels = mixLevels(values)
    this.levels = levels
    this.manager.volume = levels.master
    this.manager.channel.setVolume('sfx', levels.effects)
    for (const deck of this.decks) if (deck.trim) this.setTrim(deck.trim, levels.music)
    this.logger.info(
      `[AudioService] mix: master=${levels.master} music=${levels.music} effects=${levels.effects} muted=${values.muted}`,
    )
  }

  private setTrim(trim: GainNode, value: number): void {
    const context = this.manager.getChannel('music').audioContext
    if (trim.gain.setTargetAtTime) trim.gain.setTargetAtTime(value, context.currentTime, 0.02)
    else trim.gain.value = value
  }

  /** True once {@link load} finished and at least tried every entry. */
  get isReady(): boolean {
    return this.ready
  }

  /**
   * From now on these are the sounds of the game, each where its file is now. What is the same
   * plays on. A short sound that was replaced or is gone rings out, one that repeats stops, and
   * music waits for {@link startMusic} or {@link stopMusic}, which fade it out.
   */
  async take(entries: readonly SoundEntry[]): Promise<void> {
    this.ringing = this.ringing.filter((sound) => {
      if (sound.isPlaying) return true
      this.manager.untrack(sound)
      return false
    })
    this.put(entries)
    this.bendMusic()
    await this.loadMissing()
  }

  /** The music that goes on may be louder now, or end after this time. */
  private bendMusic(): void {
    const { playing } = this
    const deck = this.decks[this.active]
    const kept = playing && this.music.get(playing.soundId)
    if (!deck?.level || !deck.audio || kept?.url !== playing?.url || !kept) return
    deck.audio.loop = isLooped(kept.entry)
    this.rampLevel(deck.level, mixOf(kept.entry, playing?.volume), MUSIC_CROSSFADE_MS)
  }

  /** The bank is exactly `entries` afterwards. */
  private put(entries: readonly SoundEntry[]): void {
    const now = new Map(entries.flatMap((entry) => this.keptOf(entry) ?? []).map((kept) => [kept.entry.id, kept]))
    for (const [id, effect] of this.effects) {
      const kept = now.get(id)
      if (kept && isSameSound(effect, kept)) {
        this.effects.set(id, { ...effect, entry: kept.entry })
        this.manager.setVolume(effect.sound, gainOf(kept.entry))
        continue
      }
      this.effects.delete(id)
      if (isLooped(effect.entry)) effect.sound.stop()
      this.ringing.push(effect.sound)
    }
    this.music.clear()
    for (const [id, kept] of now) {
      // Music streams, effects decode: a long file never reaches the synchronous decoder.
      if (kept.entry.kind === 'music') this.music.set(id, kept)
      else if (!this.effects.has(id)) this.effects.set(id, this.effectOf(kept))
    }
  }

  private keptOf(entry: SoundEntry): Kept | null {
    const url = this.urlFor(entry)
    if (url !== undefined) return { entry: structuredClone(entry), url }
    this.logger.warn(`[AudioService] no file that can be played for sound "${entry.id}" (${entry.path})`)
    return null
  }

  private effectOf({ entry, url }: Kept): Effect {
    const sound = new Sound({ name: entry.id, paths: [], loop: isLooped(entry) })
    // Said like this it is not judged by an ending, which a file of somebody else has none of.
    sound.path = url
    // By a name of its own, for the one before it may still ring.
    this.manager.track(`${entry.id} ${++this.tracked}`, { sound, channel: 'sfx', volume: gainOf(entry) })
    return { entry, url, sound, isLoaded: false }
  }

  /**
   * Decode every `sfx` entry. Idempotent. One that cannot be had is logged and
   * silent, the others play: no browser reads every kind of file.
   */
  load(): Promise<void> {
    this.pending ??= this.loadAll().then(() => {
      this.ready = true
    })
    return this.pending
  }

  /** Try those again that could not be had: a file may have come since. */
  async loadMissing(): Promise<void> {
    await this.load()
    await this.loadAll()
  }

  private async loadAll(): Promise<void> {
    await Promise.all([...this.effects.values()].filter(({ isLoaded }) => !isLoaded).map((one) => this.loadOne(one)))
  }

  private async loadOne(effect: Effect): Promise<void> {
    try {
      await effect.sound.load()
      effect.isLoaded = true
    } catch (error) {
      const { id } = effect.entry
      this.logger.warn(`[AudioService] the sound "${id}" stays silent: ${String(error ?? 'not readable here')}`)
    }
  }

  play(entry: SoundEntry, options?: PlaySoundOptions): void {
    const effect = this.effects.get(entry.id)
    if (this.ready && effect?.isLoaded) this.manager.start(effect.sound, options)
  }

  /** Stop one sound, or everything when no id is given. */
  stop(id?: string): void {
    if (id === undefined) this.manager.stop()
    else this.effects.get(id)?.sound.stop()
  }

  currentMusic(): MapMusic | null {
    if (!this.playing) return null
    const { url, ...music } = this.playing
    // Another file, or none, under the same name is other music.
    return this.music.get(music.soundId)?.url === url ? music : { soundId: '' }
  }

  /**
   * Stream a music entry through an `HTMLAudioElement` routed into the idle
   * deck's channel. The deck that was playing fades out while this one fades
   * in (two linear ramps on the two channel gains); `fadeMs` 0 is a cut.
   * The track that already plays keeps its deck: only its level ramps.
   */
  startMusic(entry: SoundEntry, volume: number | undefined, fadeMs: number): void {
    const found = this.music.get(entry.id)
    if (!this.ready || typeof Audio === 'undefined') return
    // Its file is still on its way, or missing, and nobody waits with the music of somewhere else.
    if (!found) {
      this.stopMusic(fadeMs)
      return
    }
    const { url } = found
    const mix = mixOf(found.entry, volume)
    const previous = this.active >= 0 ? this.decks[this.active] : null
    if (previous?.level && this.playing?.soundId === entry.id && this.playing.url === url) {
      this.rampLevel(previous.level, mix, fadeMs)
      this.playing = { soundId: entry.id, url, ...(volume !== undefined ? { volume } : {}) }
      return
    }
    const index = this.active === 0 ? 1 : 0
    const deck = this.decks[index]
    this.releaseDeck(deck)
    const channel = this.manager.getChannel(deck.channel)
    const context = channel.audioContext
    const audio = new Audio(url)
    audio.loop = isLooped(found.entry)
    const source = context.createMediaElementSource(audio)
    const level = context.createGain()
    level.gain.value = mix
    const trim = context.createGain()
    trim.gain.value = this.levels.music
    source.connect(level)
    level.connect(trim)
    trim.connect(channel.input)
    deck.audio = audio
    deck.source = source
    deck.level = level
    deck.trim = trim
    const now = context.currentTime
    const gain = channel.output.gain
    gain.cancelScheduledValues(now)
    if (fadeMs > 0) {
      gain.setValueAtTime(0, now)
      gain.linearRampToValueAtTime(1, now + fadeMs / 1000)
    } else {
      gain.setValueAtTime(1, now)
    }
    if (!this.held) this.roll(audio, entry.id)
    if (previous) this.fadeOut(previous, fadeMs)
    this.active = index
    this.playing = { soundId: entry.id, url, ...(volume !== undefined ? { volume } : {}) }
  }

  private rampLevel(level: GainNode, value: number, fadeMs: number): void {
    const now = this.manager.getChannel('music').audioContext.currentTime
    const gain = level.gain
    // Read first: a ramp may be under way, and cancelling it can move the value.
    const from = gain.value
    gain.cancelScheduledValues(now)
    if (fadeMs > 0) {
      gain.setValueAtTime(from, now)
      gain.linearRampToValueAtTime(value, now + fadeMs / 1000)
    } else {
      gain.setValueAtTime(value, now)
    }
  }

  /** The decks stop and go on; a short effect that has begun rings out. */
  holdMusic(held: boolean): void {
    if (held === this.held) return
    this.held = held
    for (const { audio } of this.decks) {
      if (!audio) continue
      if (held) audio.pause()
      else this.roll(audio, this.playing?.soundId ?? '')
    }
  }

  private roll(audio: HTMLAudioElement, id: string): void {
    audio.play().catch((error: unknown) => {
      this.logger.warn(`[AudioService] music "${id}" would not start: ${String(error)}`)
    })
  }

  stopMusic(fadeMs: number): void {
    if (this.active >= 0) this.fadeOut(this.decks[this.active], fadeMs)
    this.active = -1
    this.playing = null
  }

  /** Fade a deck to silence, then let go of its element so the pipeline ends. */
  private fadeOut(deck: Deck, fadeMs: number): void {
    if (!deck.audio) return
    if (fadeMs <= 0) {
      this.releaseDeck(deck)
      return
    }
    const channel = this.manager.getChannel(deck.channel)
    const now = channel.audioContext.currentTime
    const gain = channel.output.gain
    gain.cancelScheduledValues(now)
    gain.setValueAtTime(gain.value, now)
    gain.linearRampToValueAtTime(0, now + fadeMs / 1000)
    if (deck.release !== null) clearTimeout(deck.release)
    deck.release = setTimeout(() => this.releaseDeck(deck), fadeMs + 50)
  }

  private releaseDeck(deck: Deck): void {
    if (deck.release !== null) clearTimeout(deck.release)
    deck.release = null
    const { audio, source, level, trim } = deck
    deck.audio = null
    deck.source = null
    deck.level = null
    deck.trim = null
    if (!audio) return
    audio.pause()
    try {
      source?.disconnect()
      level?.disconnect()
      trim?.disconnect()
    } catch {
      // Already disconnected.
    }
    const ending = endStream(audio).finally(() => this.ending.delete(ending))
    this.ending.add(ending)
  }

  /**
   * End the service: every track stops, the decks let go, and the audio context
   * closes (in GJS that stops every pipeline the registry still holds). Excalibur
   * keeps its context in a singleton, so it is cleared here — a closed context
   * can never serve the next project. Silent at once; the promise is kept when
   * all music is let go, which a page waits for before it goes.
   */
  async dispose(): Promise<void> {
    this.stopListening?.()
    this.stopListening = null
    this.stopMusic(0)
    for (const deck of this.decks) this.releaseDeck(deck)
    this.manager.stop()
    const context = this.manager.getChannel('music').audioContext
    void context.close()
    ;(AudioContextFactory as unknown as { _INSTANCE?: AudioContext })._INSTANCE = undefined
    await Promise.all(this.ending)
  }
}
