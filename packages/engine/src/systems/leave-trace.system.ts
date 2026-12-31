import { type EventEmitter, type Scene, System, SystemType, type World } from 'excalibur'
import { GameSaveStateComponent } from '../components/game-save-state.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { steppedOff, type Traces, withTrail } from '../services/traces.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { pickFacing } from '../utils/player-input.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/**
 * Whoever a `leave-trace` step means leaves its picture on every tile they walk
 * off, as many as it says, also on the maps after this one. `TraceSystem` shows it.
 */
export class LeaveTraceSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'decides'

  private readonly subscriptions = new SubscriptionScope()

  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly mapResource: MapResource,
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.subscriptions.add(
      this.events.on(EngineEvent.TRACE_REQUESTED, ({ playerId, picture, tiles }) =>
        change(scene, (traces) => withTrail(traces, playerId, { picture, left: tiles })),
      ),
      this.events.on(EngineEvent.PLAYER_TILE_CHANGED, ({ playerId, previous, facing = 'up', ...to }) => {
        if (!previous) return
        const { tileX, tileY } = previous
        // Where they went and not where they look: whoever is pushed goes backwards.
        const towards = pickFacing(to.tileX - tileX, to.tileY - tileY, facing)
        const mapId = this.mapResource.mapData.id
        change(scene, (traces) => steppedOff(traces, playerId, { mapId, tileX, tileY, towards }))
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
  }

  public onUpdate(): void {}
}

function change(scene: Scene, next: (traces: Traces) => Traces): void {
  const store = SessionState.get(scene, GameSaveStateComponent)
  if (store && isRuntimeModeActive(scene)) store.leaveTraces(next(store.traces))
}
