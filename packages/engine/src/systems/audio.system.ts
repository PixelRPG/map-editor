import { type EventEmitter, Logger, type Scene, System, SystemType, type World } from 'excalibur'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import type { AudioPlayer, PlaySoundOptions } from '../services/audio-service.ts'
import {
  createFootstepVoice,
  FOOTSTEP_VOLUME,
  footstepJitterCents,
  resolveFootstep,
} from '../services/footstep-sound.ts'
import { resolveSound } from '../services/sound-bank.ts'
import type { GameProjectData } from '../types/index.ts'
import type { SoundEntry } from '../types/data/SoundEntry.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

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

  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    sounds: readonly SoundEntry[],
    private readonly audio: AudioPlayer | undefined,
  ) {
    super()
    this.bank = { sounds: [...sounds] }
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.subscriptions.add(
      this.events.on(EngineEvent.PLAY_SFX_REQUESTED, ({ sound }) => this.request(sound)),
      this.events.on(EngineEvent.ITEM_PICKED_UP, ({ pickupSound }) => this.request(pickupSound)),
      this.events.on(EngineEvent.ATTACK_SWUNG, ({ sound }) => this.request(sound)),
      this.events.on(EngineEvent.WALKED_ONTO_TILE, ({ properties }) => this.step(properties)),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    this.scene = null
  }

  public onUpdate(_elapsed: number): void {
    // Reactive — work happens in the event subscriptions.
  }

  /** One hero step: no allocation, the voice and the options object are reused. */
  private step(properties: Record<string, unknown>): void {
    if (!this.audio || !this.scene) return
    if (!SessionState.get(this.scene, RuntimeModeComponent)) return
    if (!resolveFootstep(properties, this.voice)) return
    const entry = this.lookup(this.voice.sound)
    if (!entry) return
    this.stepOptions.volume = FOOTSTEP_VOLUME * this.voice.gain
    this.stepOptions.pitch = this.voice.cents + footstepJitterCents(this.steps++)
    this.audio.play(entry, this.stepOptions)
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
  }
}
