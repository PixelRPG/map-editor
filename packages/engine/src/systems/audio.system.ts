import { type EventEmitter, Logger, type Scene, System, SystemType, type World } from 'excalibur'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import type { AudioPlayer } from '../services/audio-service.ts'
import { resolveSound } from '../services/sound-bank.ts'
import type { SoundEntry } from '../types/data/SoundEntry.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/**
 * Turns "a sound was asked for" into a sound: a `play-sfx` action, an item's
 * `pickupSound`, a weapon's `sound` on its swing. All work happens in the
 * event subscriptions; the per-tick body is empty.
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
  private scene: Scene | null = null

  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly sounds: readonly SoundEntry[],
    private readonly audio: AudioPlayer | undefined,
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.subscriptions.add(
      this.events.on(EngineEvent.PLAY_SFX_REQUESTED, ({ sound }) => this.request(sound)),
      this.events.on(EngineEvent.ITEM_PICKED_UP, ({ pickupSound }) => this.request(pickupSound)),
      this.events.on(EngineEvent.ATTACK_SWUNG, ({ sound }) => this.request(sound)),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    this.scene = null
  }

  public onUpdate(_elapsed: number): void {
    // Reactive — work happens in the event subscriptions.
  }

  private request(soundId: string | undefined): void {
    if (!soundId || !this.audio || !this.scene) return
    if (!SessionState.get(this.scene, RuntimeModeComponent)) return
    const entry = resolveSound({ sounds: [...this.sounds] }, soundId)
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
