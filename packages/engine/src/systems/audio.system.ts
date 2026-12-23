import { type EventEmitter, Logger, type Query, type Scene, System, SystemType, type World } from 'excalibur'
import { ActionRunComponent } from '../components/action-run.component.ts'
import { GameOverStateComponent } from '../components/game-over-state.component.ts'
import { PausedComponent } from '../components/paused.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import type { AudioPlayer, PlaySoundOptions } from '../services/audio-service.ts'
import { MUSIC_CROSSFADE_MS, planMusic } from '../services/music-plan.ts'
import type { MapMusic } from '../types/data/MapData.ts'
import {
  createFootstepVoice,
  FOOTSTEP_VOLUME,
  footstepJitterCents,
  resolveFootstep,
} from '../services/footstep-sound.ts'
import { resolveSound } from '../services/sound-bank.ts'
import { pixelFontReady, loadPixelFont } from '../services/pixel-font.ts'
import { SoundCueTracker } from '../services/sound-cue.ts'
import { SoundCueView } from '../services/sound-cue-view.ts'
import { effectiveLanguages, type ProjectLanguages, resolveText } from '../types/data/LocalizedText.ts'
import type { GameProjectData } from '../types/index.ts'
import type { SoundEntry } from '../types/data/SoundEntry.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/** Where the system learns about its map, and how motion-sensitive the person is. */
export interface AudioSystemOptions {
  /** The map this system's scene shows; a `MAP_LOADED` for another map is not ours. */
  mapId?: string
  /** The map's music now (read at each change, so an edit during a run is heard on the next door). */
  music?: () => MapMusic | null | undefined
  /** True when animations are unwanted: a crossfade becomes a cut. */
  reducedMotion?: () => boolean
  /** The project's authored-text languages; a sound's caption is its bank `name` in the run language. */
  languages?: ProjectLanguages
  /** The run language; absent = the project default. */
  locale?: string
}

/**
 * Turns "a sound was asked for" into a sound: a `play-sfx` action, an item's
 * `pickupSound`, a weapon's `sound` on its swing. All work happens in the
 * event subscriptions; the per-tick body is empty.
 *
 * Footsteps: `WALKED_ONTO_TILE` resolves the tile's `footstepSound`, then its
 * `surface` (`services/footstep-sound.ts`). That event comes from
 * `WalkOnTileSystem`, which reads `PLAYER_TILE_CHANGED` — so only the hero
 * steps; NPC footsteps need a per-entity tile event (TODO.md).
 *
 * Music: on `MAP_LOADED` (and when a run starts on the map already on screen)
 * `planMusic` compares what plays with this map's music — keep, start, stop or
 * crossfade. Leaving the run stops it; the editor stays silent.
 *
 * A pause holds the music, and it goes on where it stood.
 *
 * Runtime only — the editor stays silent. Each peer hears its own run: no
 * sound request ever leaves this process. An id the bank does not hold is
 * logged once and then ignored, so a typo in an action costs one line, not a
 * line per play.
 */
export class AudioSystem extends System {
  public readonly systemType = SystemType.Update

  private readonly logger = Logger.getInstance()
  private readonly subscriptions = new SubscriptionScope()
  private readonly unknown = new Set<string>()
  private readonly bank: Pick<GameProjectData, 'sounds'>
  private readonly voice = createFootstepVoice()
  private readonly stepOptions: PlaySoundOptions = { volume: FOOTSTEP_VOLUME, pitch: 0 }
  private steps = 0
  private scene: Scene | null = null
  private runs: Query<typeof ActionRunComponent> | null = null
  private wasRuntime = false
  private musicPending = false
  private readonly cue = new SoundCueTracker()
  private cueView: SoundCueView | null = null
  private locale: string | undefined

  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    sounds: readonly SoundEntry[],
    private readonly audio: AudioPlayer | undefined,
    private readonly options: AudioSystemOptions = {},
  ) {
    super()
    this.bank = { sounds: [...sounds] }
    this.locale = options.locale
  }

  /** The language captions use; session state of the host, like the text box's. */
  public setLocale(locale: string | undefined): void {
    this.locale = locale
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.runs = world.queryManager.createQuery([ActionRunComponent])
    this.subscriptions.add(
      SessionState.subscribe(scene, PausedComponent, (paused) => {
        // The music of a game that is over does not come back, so it fades out.
        if (paused && SessionState.get(scene, GameOverStateComponent)) this.audio?.stopMusic?.(this.fadeMs())
        else this.audio?.holdMusic?.(paused !== null)
      }),
      this.events.on(EngineEvent.PLAY_SFX_REQUESTED, ({ sound }) => this.request(sound)),
      this.events.on(EngineEvent.ITEM_PICKED_UP, ({ pickupSound }) => this.request(pickupSound)),
      this.events.on(EngineEvent.ATTACK_SWUNG, ({ sound }) => this.request(sound)),
      this.events.on(EngineEvent.WALKED_ONTO_TILE, ({ properties }) => this.step(properties)),
      this.events.on(EngineEvent.MAP_LOADED, ({ mapId }) => {
        if (this.options.mapId === undefined || mapId === this.options.mapId) this.changeMusic()
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    this.cue.clear()
    this.cueView?.dispose()
    this.cueView = null
    this.scene = null
    this.runs = null
  }

  /** Reactive, but for the run flipping on or off: music follows that edge. */
  public onUpdate(elapsed: number): void {
    this.updateCue(elapsed)
    if (!this.audio?.startMusic || !this.scene) return
    const runtime = SessionState.get(this.scene, RuntimeModeComponent) !== null
    if (runtime !== this.wasRuntime) {
      this.wasRuntime = runtime
      if (runtime) this.musicPending = true
      else {
        this.musicPending = false
        this.cue.clear()
        this.cueView?.hide()
        this.audio.stopMusic?.(0)
        this.logger.info('[AudioSystem] music: stop (run ended)')
      }
    }
    if (this.musicPending && (this.audio.isReady ?? true)) {
      this.musicPending = false
      this.changeMusic()
    }
  }

  /**
   * Captions: one slot per sound id (a refresh, not a stack) so twenty
   * footsteps are one caption. Text is rasterised once per caption by the view;
   * this only ages the slots and points the view at them while any is up.
   */
  private updateCue(elapsed: number): void {
    if (this.cue.items.length === 0 || !this.scene) return
    const reduced = this.options.reducedMotion?.() ?? false
    this.cue.tick(elapsed, reduced)
    if (this.cue.items.length === 0) {
      this.cueView?.hide()
      return
    }
    if (!pixelFontReady()) return
    this.cueView ??= new SoundCueView(this.scene)
    this.cueView.show(this.cue.items, reduced)
  }

  /** Caption `entry` when the person asked for captions. Never decides whether it plays. */
  private announce(entry: SoundEntry): void {
    if (!this.audio?.cueVisible?.() || !(this.audio.isReady ?? true)) return
    const fallback = effectiveLanguages(this.options.languages).default
    const text = resolveText(entry.name, this.locale ?? fallback, fallback).trim()
    if (text === '') return
    if (!pixelFontReady()) void loadPixelFont()
    this.cue.show(entry.id, text)
  }

  /** Compare what plays with this map's music and do the one thing that makes them agree. */
  private changeMusic(): void {
    const audio = this.audio
    if (!audio?.startMusic || !this.scene) return
    if (!SessionState.get(this.scene, RuntimeModeComponent)) return
    if (!(audio.isReady ?? true)) {
      this.musicPending = true
      return
    }
    // Handled here, so the run edge in onUpdate does not plan the same thing twice.
    this.wasRuntime = true
    this.musicPending = false
    const current = audio.currentMusic?.() ?? null
    const next = this.options.music?.() ?? null
    const step = planMusic(current, next)
    this.logger.info(`[AudioSystem] music: ${step} (${current?.soundId ?? '-'} -> ${next?.soundId ?? '-'})`)
    if (step === 'keep') {
      if (next && current && next.volume !== current.volume) this.startNext(next, 0)
      return
    }
    const fade = this.fadeMs()
    if (step === 'stop' || !next) {
      audio.stopMusic?.(fade)
      return
    }
    this.startNext(next, step === 'start' ? 0 : fade)
  }

  private fadeMs(): number {
    return this.options.reducedMotion?.() ? 0 : MUSIC_CROSSFADE_MS
  }

  private startNext(next: MapMusic, fadeMs: number): void {
    const entry = this.lookup(next.soundId)
    if (entry) this.audio?.startMusic?.(entry, next.volume, fadeMs)
  }

  /** One hero step: no allocation, the voice and the options object are reused. */
  private step(properties: Record<string, unknown>): void {
    if (!this.audio || !this.scene) return
    if (!SessionState.get(this.scene, RuntimeModeComponent)) return
    // A skipped walk enters all its tiles at once: that would be one loud bang.
    if (this.sceneIsSkipped()) return
    if (!resolveFootstep(properties, this.voice)) return
    const entry = this.lookup(this.voice.sound)
    if (!entry) return
    this.stepOptions.volume = FOOTSTEP_VOLUME * this.voice.gain
    this.stepOptions.pitch = this.voice.cents + footstepJitterCents(this.steps++)
    this.audio.play(entry, this.stepOptions)
    this.announce(entry)
  }

  private sceneIsSkipped(): boolean {
    for (const entity of this.runs?.entities ?? []) if (entity.get(ActionRunComponent)?.skipping) return true
    return false
  }

  private lookup(soundId: string): SoundEntry | undefined {
    const entry = resolveSound(this.bank, soundId)
    if (!entry && !this.unknown.has(soundId)) {
      this.unknown.add(soundId)
      this.logger.warn(`[AudioSystem] sound "${soundId}" is not in the sound bank`)
    }
    return entry
  }

  private request(soundId: string | undefined): void {
    if (!soundId || !this.audio || !this.scene) return
    if (!SessionState.get(this.scene, RuntimeModeComponent)) return
    const entry = resolveSound(this.bank, soundId)
    if (!entry) {
      if (!this.unknown.has(soundId)) {
        this.unknown.add(soundId)
        this.logger.warn(`[AudioSystem] sound "${soundId}" is not in the sound bank`)
      }
      return
    }
    this.audio.play(entry)
    this.announce(entry)
  }
}
