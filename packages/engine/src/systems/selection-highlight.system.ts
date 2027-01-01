import { type Scene, System, SystemType, type World } from 'excalibur'
import {
  PointedPlacementComponent,
  SelectedPlacementsComponent,
  SelectionHighlightPoolComponent,
} from '../components/index.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { showsBeginning } from '../services/as-it-begins.ts'
import { refreshHomeMarks } from '../services/home-mark.ts'
import { areToolsHere } from '../services/runtime-mode.ts'
import {
  isRingTarget,
  refreshSelectionHighlights,
  syncSelectionHighlightPositions,
} from '../services/selection-highlight.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/**
 * Manages the visual highlight for entries in
 * `SelectedPlacementsComponent`. Each selected placement gets a
 * coloured outline ring overlay; rings track their target's
 * position every tick so future drag-to-move flows update
 * automatically without re-syncing this system.
 *
 * Where one was placed, or one under the pointer, gets a mark of its own while a run has it elsewhere
 * (`services/home-mark.ts`).
 *
 * A run hides the rings and keeps the selection: they are the editor's, not
 * part of the game, and Stop brings them back.
 *
 * Lifecycle: the overlay pool keyed by stable placement id
 * (`PlacementIdComponent.id`) lives on the session-singleton via
 * {@link SelectionHighlightPoolComponent} so the cross-tick state
 * sits on a scene-attached component, not the system instance
 * (AGENTS.md doctrine). Drops together with the scene when
 * `MapScene` is disposed.
 *
 * Stays decoupled from {@link TileEditorSystem} — selection-vs-paint
 * tooling concerns are independent and the systems mutate disjoint
 * scene state.
 */
export class SelectionHighlightSystem extends System {
  public readonly systemType = SystemType.Update

  private scene?: Scene
  private readonly subscriptions = new SubscriptionScope()

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene

    // Seed the pool component on the session-singleton so subsequent
    // reads via SessionState.get return a stable instance.
    if (!SessionState.get(scene, SelectionHighlightPoolComponent)) {
      SessionState.set(scene, new SelectionHighlightPoolComponent())
    }

    // Initial fire primes the (empty) pool; subsequent mutations
    // through `Engine.setSelectedPlacements` re-fire the subscription
    // and reconcile via `refreshSelectionHighlights`.
    this.subscriptions.add(SessionState.subscribe(scene, SelectedPlacementsComponent, () => this.refresh()))
  }

  public dispose(): void {
    this.subscriptions.closeAll()
  }

  public onUpdate(_elapsed: number): void {
    const pool = this.scene && SessionState.get(this.scene, SelectionHighlightPoolComponent)
    if (!this.scene || !pool) return
    const chosen = SessionState.get(this.scene, SelectedPlacementsComponent)?.placementIds ?? []
    const pointed = SessionState.get(this.scene, PointedPlacementComponent)?.placementId
    if (chosen.length > 0 || pointed !== undefined || pool.homes.size > 0)
      refreshHomeMarks(this.scene as MapScene, pool.homes, { chosen, pointed })
    const { scene } = this
    const rings = [...pool.pool.values()]
    // A sign is there a moment after its thing was placed, moved or chosen.
    const isMissing = showsBeginning(scene) && rings.length < chosen.length
    if (isMissing || rings.some(({ target }) => !isRingTarget(scene, target))) this.refresh()
    if (pool.pool.size === 0) return
    const editing = areToolsHere(this.scene)
    for (const { ring } of pool.pool.values()) ring.graphics.isVisible = editing
    syncSelectionHighlightPositions(pool.pool)
  }

  private refresh(): void {
    if (!this.scene) return
    const poolComponent = SessionState.get(this.scene, SelectionHighlightPoolComponent)
    if (!poolComponent) return
    const selected = SessionState.get(this.scene, SelectedPlacementsComponent)?.placementIds ?? []
    refreshSelectionHighlights(this.scene, poolComponent.pool, selected)
  }
}
