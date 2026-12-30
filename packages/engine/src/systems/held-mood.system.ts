import { type EventEmitter, type Scene, System, SystemType, type World } from 'excalibur'
import { GameSaveStateComponent } from '../components/game-save-state.component.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import type { MapData } from '../types/data/MapData.ts'
import type { MapMood } from '../types/data/MapMood.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/**
 * Writes down which mood a `change-mood` action gave this map
 * (`WorldRecord.mapMood`), until the next such step. `MoodSystem` shows it,
 * where somebody sees this map; it is remembered also where nobody does.
 *
 * It has to hear the step before `MoodSystem`, which looks into the record at once.
 */
export class HeldMoodSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'decides'

  private readonly subscriptions = new SubscriptionScope()

  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly map: () => MapData | undefined,
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.subscriptions.add(this.events.on(EngineEvent.MOOD_CHANGE_REQUESTED, ({ mood }) => this.writeDown(scene, mood)))
  }

  public dispose(): void {
    this.subscriptions.closeAll()
  }

  public onUpdate(): void {}

  private writeDown(scene: Scene, mood: MapMood | 'map'): void {
    const map = this.map()
    const store = SessionState.get(scene, GameSaveStateComponent)
    if (!map || !store || !isRuntimeModeActive(scene)) return
    store.commit(({ world }) => {
      const { [map.id]: _, ...others } = world.mapMood ?? {}
      world.mapMood = mood === 'map' ? others : { ...others, [map.id]: mood }
    })
    SessionState.notifyMutation(scene, store)
  }
}
