import { type EventEmitter, type Scene, System, SystemType, type World } from 'excalibur'
import { SaveSessionComponent } from '../components/save-session.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { isCalmMoment } from '../services/calm-moment.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/** The game saves by itself at most this often; only a player who leaves does not wait for it. */
export const AUTOSAVE_GAP_MS = 5000
/** So often a moment that was not calm is looked at again. */
const LOOK_AGAIN_MS = 250

/**
 * Wants a save by itself where no door is: after something nobody wants to do
 * twice (a thing or friend got, a task done, an enemy beaten), and when the
 * player leaves. Only in a calm moment ({@link isCalmMoment}), and with all
 * hearts, since a player who loses comes back to it. `SaveSystem` takes it.
 * Design: `docs/concepts/save-record.md` § Saving.
 */
export class MomentSaveSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'decides'

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null
  private untilLookMs = 0

  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly mapResource: MapResource,
    private readonly localPlayerId: string,
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    const isDue = () => this.wish()
    // Where the hero stands is saved with the next save, and no reason for one, but for a player who leaves.
    const moved = ({ playerId }: { playerId: string }) => {
      const session = playerId === this.localPlayerId && this.session()
      if (session) session.movedSinceAutosave = true
    }
    this.subscriptions.add(
      this.events.on(EngineEvent.INVENTORY_CHANGED, ({ playerId, qty }) => {
        if (playerId === this.localPlayerId && qty > 0) this.wish()
      }),
      this.events.on(EngineEvent.TASK_DONE, isDue),
      this.events.on(EngineEvent.ENTITY_DEFEATED, isDue),
      this.events.on(EngineEvent.FRIEND_JOIN_REQUESTED, ({ playerId }) => {
        if (playerId === this.localPlayerId) this.wish()
      }),
      this.events.on(EngineEvent.PLAYER_ARRIVED, moved),
      this.events.on(EngineEvent.PLAYER_TILE_CHANGED, moved),
      this.events.on(EngineEvent.PLAYER_FACING_CHANGED, moved),
      this.events.on(EngineEvent.PLAYER_LEAVES, () => this.leave()),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    this.scene = null
  }

  public onUpdate(elapsedMs: number): void {
    const session = this.session()
    if (!session) return
    session.msSinceAutosave += elapsedMs
    this.untilLookMs -= elapsedMs
    if (!session.momentDue || session.msSinceAutosave < AUTOSAVE_GAP_MS || this.untilLookMs > 0) return
    this.untilLookMs = LOOK_AGAIN_MS
    this.saveIfCalm()
  }

  private session(): SaveSessionComponent | null {
    const { scene } = this
    return scene && isRuntimeModeActive(scene) ? SessionState.get(scene, SaveSessionComponent) : null
  }

  private wish(): void {
    const session = this.session()
    if (session) session.momentDue = true
  }

  /** A page says twice that it goes, and one that was only looked away from comes back. */
  private leave(): void {
    const session = this.session()
    if (!session) return
    const isNew = session.momentDue || session.movedSinceAutosave || session.msSinceAutosave >= AUTOSAVE_GAP_MS
    if (isNew) this.saveIfCalm()
  }

  private saveIfCalm(): void {
    // While a door swaps the maps, both of them hear the same.
    if (!this.scene || this.scene.engine.currentScene !== this.scene) return
    if (!isCalmMoment(this.scene, this.mapResource, this.localPlayerId)) return
    this.events.emit(EngineEvent.SAVE_REQUESTED, { slotId: 'auto', rested: true })
  }
}
