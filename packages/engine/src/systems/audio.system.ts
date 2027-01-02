import { bodyOf } from '../services/body-name.ts'
import {
  type Entity,
  type EventEmitter,
  Logger,
  type Query,
  type Scene,
  System,
  SystemType,
  type World,
} from 'excalibur'
import { LOCAL_PLAYER_ID } from '../format/save-record.ts'
import { ActionRunComponent } from '../components/action-run.component.ts'
import { CarriesComponent } from '../components/carries.component.ts'
import { CompanionComponent } from '../components/companion.component.ts'
import { FigureComponent } from '../components/figure.component.ts'
import { GameSaveStateComponent } from '../components/game-save-state.component.ts'
import { GameOverStateComponent } from '../components/game-over-state.component.ts'
import { LedBodyComponent } from '../components/led-body.component.ts'
import { MoveRouteComponent } from '../components/move-route.component.ts'
import { NpcWalkComponent } from '../components/npc-walk.component.ts'
import { PausedComponent } from '../components/paused.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import type { TileCoord } from '../services/actor-tile.ts'
import type { AudioPlayer, PlaySoundOptions } from '../services/audio-service.ts'
import { MUSIC_CROSSFADE_MS, musicAt, planMusic, withHeldMusic } from '../services/music-plan.ts'
import { isPlayedHere } from '../services/runtime-mode.ts'
import { type MapData, type MapMusic, sameMusic } from '../types/data/MapData.ts'
import {
  createFootstepVoice,
  DEFAULT_FOOTSTEP_SOUND,
  FOOTSTEP_VOLUME,
  footstepJitterCents,
  PEOPLE_STEP_GAP_MS,
  peopleStepGain,
  resolveFootstep,
} from '../services/footstep-sound.ts'
import { HIT_GAP_MS, HIT_VOLUME } from '../services/hit-sound.ts'
import { heroOf, tileStoodOn } from '../services/heroes.ts'
import { resolveSound } from '../services/sound-bank.ts'
import { isChosen, roleSound, type SoundRole, standInFor } from '../services/sound-roles.ts'
import { pixelFontReady, loadPixelFont } from '../services/pixel-font.ts'
import { SoundCueTracker } from '../services/sound-cue.ts'
import { SoundCueView } from '../services/sound-cue-view.ts'
import { whoseEyes } from '../services/whose-eyes.ts'
import { playedText, type ProjectLanguages } from '../types/data/LocalizedText.ts'
import type { SoundEntry } from '../types/data/SoundEntry.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/** How long the hero stays before the music follows: a crossfade, because a third sound inside of one would cut the first off. */
const MUSIC_STAY_MS = MUSIC_CROSSFADE_MS

/** Where the system learns about its map, and how motion-sensitive the person is. */
export interface AudioSystemOptions {
  /** The map of this scene as it is now: what somebody edits in a zone during a run is heard from the hero's next step on. */
  map?: () => Pick<MapData, 'id' | 'music' | 'zones'>
  /** The settings of the `audio` system: which sound the whole game has for a hit, a step, a door and words. */
  config?: () => Readonly<Record<string, unknown>>
  /** What the ground of a tile says about itself. Absent = the steps of people are not heard. */
  ground?: (tileX: number, tileY: number) => Readonly<Record<string, unknown>>
  /** True when animations are unwanted: a crossfade becomes a cut. */
  reducedMotion?: () => boolean
  /** Whose hero the music follows; absent = the only one there is. */
  localPlayerId?: string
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
 * A hit (`DAMAGE_DEALT`, whoever deals it), a door and a text window are heard
 * as what the game has for them ({@link roleSound}), if the bank has it. So are a throw, a thing
 * that breaks or falls into water, the stars of an enemy who loses no heart, and a lift, which nobody says: it is seen
 * by what a hero has over the head, at every device.
 *
 * Footsteps: `WALKED_ONTO_TILE` resolves the tile's `footstepSound`, then its
 * `surface` (`services/footstep-sound.ts`). That event comes from
 * `WalkOnTileSystem`, which reads `PLAYER_TILE_CHANGED`: the hero's. People and
 * friends are heard by `NPC_TILE_CHANGED`, only near the hero, quieter than
 * they are, and one at a time ({@link peopleStepGain}). They have no caption:
 * it would never leave the screen in a village.
 *
 * Music: `musicAt` says what belongs to the hero's tile, the music of a zone or
 * the map's, and `planMusic` compares that with what plays — keep, start, stop
 * or crossfade. An arrival (`PLAYER_ARRIVED`: a run that begins, a door, a
 * loaded save) is answered at once, a step after {@link MUSIC_STAY_MS}, and not
 * at all if the hero is back by then. Leaving the run stops the music; the
 * editor stays silent.
 *
 * A `change-music` action gives the map other music ({@link withHeldMusic}): `HeldMusicSystem`
 * writes it into the save record, and it is heard at once. So is the music that somebody who
 * builds gives the map ({@link EngineEvent.MAP_AIR_CHANGED}), and what other sounds in the game
 * make of it ({@link EngineEvent.SOUNDS_CHANGED}).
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
  public readonly kind = 'senses'

  private readonly logger = Logger.getInstance()
  private readonly subscriptions = new SubscriptionScope()
  private readonly unknown = new Set<string>()
  /** The list of the run itself, which may get other sounds. */
  private readonly bank: { readonly sounds: readonly SoundEntry[] }
  private readonly voice = createFootstepVoice()
  private readonly stepOptions: PlaySoundOptions = { volume: FOOTSTEP_VOLUME, pitch: 0 }
  private steps = 0
  private readonly hitOptions: PlaySoundOptions = { volume: HIT_VOLUME }
  /** How long no other hit is heard. */
  private hitQuietMs = 0
  /** How long no other person's step is heard. */
  private peopleQuietMs = 0
  private scene: Scene | null = null
  private runs: Query<typeof ActionRunComponent> | null = null
  private carriers: Query<typeof CarriesComponent> | null = null
  /** What each hero had over the head in the frame before; `null` until the first one. */
  private carried: Map<Entity, Entity> | null = null
  private wasRuntime = false
  private musicPending = false
  /** Where the hero of this scene stands; `null` before it arrived. */
  private tile: TileCoord | null = null
  /** What was last asked for. A device that cannot play it is not asked again at every step. */
  private wanted: MapMusic | null = null
  /** What the hero's tile asks for instead while {@link stayMs} runs. */
  private next: MapMusic | null = null
  /** How much longer the hero has to stay; 0 or less = nothing is waited for. */
  private stayMs = 0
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
    this.bank = { sounds }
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
    this.carriers = world.queryManager.createQuery([CarriesComponent])
    this.subscriptions.add(
      SessionState.subscribe(scene, PausedComponent, (paused) => {
        // The music of a game that is over does not come back, so it fades out.
        if (paused && SessionState.get(scene, GameOverStateComponent)) this.audio?.stopMusic?.(this.fadeMs())
        else this.audio?.holdMusic?.(paused !== null)
      }),
      this.events.on(EngineEvent.PLAY_SFX_REQUESTED, ({ sound }) => this.request(sound)),
      this.events.on(EngineEvent.ITEM_PICKED_UP, ({ pickupSound }) => this.request(pickupSound)),
      this.events.on(EngineEvent.ATTACK_SWUNG, ({ sound }) => this.request(sound)),
      this.events.on(EngineEvent.DAMAGE_DEALT, () => this.hit()),
      this.events.on(EngineEvent.THING_THROWN, () => this.playRole('throw')),
      this.events.on(EngineEvent.THING_BROKE, () => this.playRole('break')),
      this.events.on(EngineEvent.THING_SPLASHED, () => this.playRole('splash')),
      // One that takes a heart is heard as a hit.
      this.events.on(EngineEvent.THING_HIT, ({ hit }) => {
        if (hit === 'stars') this.playRole('stars')
      }),
      this.events.on(EngineEvent.TELEPORT_REQUESTED, () => this.request(roleSound(this.options.config?.(), 'door'))),
      this.events.on(EngineEvent.SHOW_TEXT_REQUESTED, () => this.request(roleSound(this.options.config?.(), 'words'))),
      this.events.on(EngineEvent.WALKED_ONTO_TILE, ({ properties }) => this.step(properties)),
      this.events.on(EngineEvent.NPC_TILE_CHANGED, ({ who }) => {
        const person = bodyOf(scene, who)
        if (person) this.stepOfPerson(person)
      }),
      this.events.on(EngineEvent.PLAYER_ARRIVED, (tile) => {
        if (!this.isFollowed(tile)) return
        this.tile = tile
        this.stayMs = 0
        this.musicPending = true
      }),
      this.events.on(EngineEvent.PLAYER_TILE_CHANGED, (tile) => {
        if (this.isFollowed(tile)) this.stepMusic(tile)
      }),
      this.events.on(EngineEvent.MUSIC_CHANGE_REQUESTED, ({ music }) => this.holdMusic(music)),
      this.events.on(EngineEvent.MAP_AIR_CHANGED, () => this.playMusicNow()),
      this.events.on(EngineEvent.SOUNDS_CHANGED, () => {
        this.unknown.clear()
        this.playMusicNow()
      }),
    )
    // The map may come into sight long after somebody came to it.
    this.tile = tileStoodOn(heroOf(scene, whoseEyes(scene, this.options.localPlayerId ?? LOCAL_PLAYER_ID)))
    this.musicPending = this.tile !== null && isPlayedHere(scene)
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    this.cue.clear()
    this.cueView?.dispose()
    this.cueView = null
    this.scene = null
    this.runs = null
    this.carriers = null
    this.carried = null
  }

  /** Reactive, but for the end of a run, which ends the music, and the time a hero stays somewhere. */
  public onUpdate(elapsed: number): void {
    this.updateCue(elapsed)
    this.hearLifts()
    if (this.hitQuietMs > 0) this.hitQuietMs -= elapsed
    if (this.peopleQuietMs > 0) this.peopleQuietMs -= elapsed
    if (!this.audio?.startMusic || !this.scene) return
    const runtime = isPlayedHere(this.scene)
    if (runtime !== this.wasRuntime) {
      this.wasRuntime = runtime
      if (!runtime) {
        this.stayMs = 0
        this.musicPending = false
        this.cue.clear()
        this.cueView?.hide()
        this.audio.stopMusic?.(0)
        this.logger.info('[AudioSystem] music: stop (run ended)')
      }
    }
    if (this.stayMs > 0) {
      this.stayMs -= elapsed
      if (this.stayMs <= 0) this.musicPending = true
    }
    if (this.musicPending && (this.audio.isReady ?? true)) {
      this.musicPending = false
      this.changeMusic(this.scene, this.audio)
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
    const text = playedText(entry.name, this.options.languages, this.locale).trim()
    if (text === '') return
    if (!pixelFontReady()) void loadPixelFont()
    this.cue.show(entry.id, text)
  }

  private isFollowed({ playerId }: { playerId: string }): boolean {
    return this.scene !== null && playerId === whoseEyes(this.scene, this.options.localPlayerId ?? LOCAL_PLAYER_ID)
  }

  /** The hero entered `tile`: wait whether it stays with that music, or stop waiting. */
  private stepMusic(tile: TileCoord): void {
    this.tile = tile
    // The answer that is due looks at the tile itself.
    if (this.musicPending) return
    const next = this.musicOn(tile)
    if (sameMusic(next, this.wanted)) this.stayMs = 0
    else if (this.stayMs <= 0 || !sameMusic(next, this.next)) {
      this.next = next
      this.stayMs = MUSIC_STAY_MS
    }
  }

  private musicOn(tile: TileCoord | null): MapMusic | null {
    const map = this.options.map?.()
    if (!map) return null
    const hasSound = (soundId: string) => this.lookup(soundId) !== undefined
    const store = this.scene ? SessionState.get(this.scene, GameSaveStateComponent) : null
    return musicAt(withHeldMusic(map, store?.world.mapMusic?.[map.id], hasSound), tile, hasSound)
  }

  /** From now on this map has other music, until the next such step. */
  private holdMusic(music: MapMusic | null | 'map'): void {
    if (!this.scene || !isPlayedHere(this.scene)) return
    if (music && music !== 'map' && !this.lookup(music.soundId)) return
    this.playMusicNow()
  }

  /** What belongs to the hero's tile may be another one by now, and nobody waits for the next step. */
  private playMusicNow(): void {
    // Before the hero has arrived nothing is asked for; the arrival looks at the map and into the record.
    if (!this.scene || !isPlayedHere(this.scene) || !this.tile) return
    this.stayMs = 0
    this.musicPending = true
  }

  /** Compare what plays with the music of the hero's tile and do the one thing that makes them agree. */
  private changeMusic(scene: Scene, audio: AudioPlayer): void {
    // The last hit can fall on the way through a door; then no music begins behind it.
    if (SessionState.get(scene, GameOverStateComponent)) return
    const current = audio.currentMusic?.() ?? null
    const next = this.musicOn(this.tile)
    this.wanted = next
    const step = planMusic(current, next)
    this.logger.info(`[AudioSystem] music: ${step} (${current?.soundId ?? '-'} -> ${next?.soundId ?? '-'})`)
    if (step === 'keep') {
      if (next && current && next.volume !== current.volume) this.startNext(next, this.fadeMs())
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
    if (!isPlayedHere(this.scene)) return
    // A skipped walk enters all its tiles at once: that would be one loud bang.
    if (this.sceneIsSkipped()) return
    const entry = this.playStep(this.audio, properties, 1)
    if (entry) this.announce(entry)
  }

  /** Somebody else goes to their next tile. Whoever is only put somewhere makes no step, nor does an enemy or a pushed thing. */
  private stepOfPerson(person: Entity): void {
    const { ground } = this.options
    if (!this.audio || !this.scene || !ground || !this.tile || this.peopleQuietMs > 0) return
    const figure = person.get(FigureComponent)
    const at = person.get(TileTransformComponent)
    if (!at || !figure?.moving || !figure.pictures || !goesOnFoot(person)) return
    const gain = peopleStepGain(Math.hypot(at.tileX - this.tile.tileX, at.tileY - this.tile.tileY))
    if (gain <= 0 || !isPlayedHere(this.scene) || this.sceneIsSkipped()) return
    if (this.playStep(this.audio, ground(at.tileX, at.tileY), gain)) this.peopleQuietMs = PEOPLE_STEP_GAP_MS
  }

  private playStep(
    audio: AudioPlayer,
    properties: Readonly<Record<string, unknown>>,
    gain: number,
  ): SoundEntry | undefined {
    if (!resolveFootstep(properties, this.voice)) return undefined
    // The surface says how a step is bent, the game which one it is.
    const { sound } = this.voice
    const id = sound === DEFAULT_FOOTSTEP_SOUND ? roleSound(this.options.config?.(), 'step') : sound
    const entry = id ? this.lookup(id) : undefined
    if (!entry) return undefined
    this.stepOptions.volume = FOOTSTEP_VOLUME * this.voice.gain * gain
    this.stepOptions.pitch = this.voice.cents + footstepJitterCents(this.steps++)
    audio.play(entry, this.stepOptions)
    return entry
  }

  /** Somebody was hit: heard where the bank has the sound for it, and once for a swing that meets several. */
  private hit(): void {
    if (this.hitQuietMs > 0 || !this.audio || !this.scene) return
    if (!isPlayedHere(this.scene)) return
    const entry = resolveSound(this.bank, roleSound(this.options.config?.(), 'hit'))
    if (!entry) return
    this.hitQuietMs = HIT_GAP_MS
    this.audio.play(entry, this.hitOptions)
    this.announce(entry)
  }

  /** What was over a head when this map came into sight was not lifted now. */
  private hearLifts(): void {
    const carriers = this.carriers?.entities ?? []
    if (this.carried?.size === 0 && carriers.length === 0) return
    const before = this.carried
    this.carried = new Map(carriers.map((hero) => [hero, hero.get(CarriesComponent).thing]))
    if (!before) return
    for (const [hero, thing] of this.carried) {
      if (before.get(hero) !== thing && !hero.get(CarriesComponent)?.isGivenBack) this.playRole('lift')
    }
  }

  /** What the game has for `role`; nothing where the bank lacks it. */
  private playRole(role: SoundRole): void {
    if (!this.audio || !this.scene || !isPlayedHere(this.scene)) return
    const config = this.options.config?.()
    const entry = resolveSound(this.bank, roleSound(config, role, this.bank.sounds))
    if (!entry) return
    const standIn = isChosen(config, role) ? undefined : standInFor(role, entry.id)
    this.audio.play(entry, standIn?.bend)
    if (!standIn?.isUnnamed) this.announce(entry)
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
    if (!isPlayedHere(this.scene)) return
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

/** People, friends, and whoever a scene walks. */
function goesOnFoot(thing: Entity): boolean {
  const led = thing.get(LedBodyComponent)
  if (led) return led.onFoot
  return thing.has(NpcWalkComponent) || thing.has(CompanionComponent) || thing.has(MoveRouteComponent)
}
