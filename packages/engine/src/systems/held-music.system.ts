import { type EventEmitter, type Scene, System, SystemType, type World } from 'excalibur'
import { GameSaveStateComponent } from '../components/game-save-state.component.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import type { MapData, MapMusic } from '../types/data/MapData.ts'
import type { SoundEntry } from '../types/data/SoundEntry.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/**
 * Writes down which music a `change-music` action gave this map
 * (`WorldRecord.mapMusic`), until the next such step. `AudioSystem` plays it,
 * where somebody hears this map; it is remembered also where nobody does.
 */
export class HeldMusicSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'decides'

  private readonly subscriptions = new SubscriptionScope()

  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly sounds: readonly SoundEntry[],
    private readonly map: () => MapData | undefined,
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.subscriptions.add(
      this.events.on(EngineEvent.MUSIC_CHANGE_REQUESTED, ({ music }) => this.writeDown(scene, music)),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
  }

  public onUpdate(): void {}

  private writeDown(scene: Scene, music: MapMusic | null | 'map'): void {
    const map = this.map()
    const store = SessionState.get(scene, GameSaveStateComponent)
    if (!map || !store || !isRuntimeModeActive(scene)) return
    if (music && music !== 'map' && !this.sounds.some(({ id }) => id === music.soundId)) return
    store.commit(({ world }) => {
      const { [map.id]: _, ...others } = world.mapMusic ?? {}
      world.mapMusic = music === 'map' ? others : { ...others, [map.id]: music }
    })
    SessionState.notifyMutation(scene, store)
  }
}
