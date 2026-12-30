import { type EventEmitter, type Scene, System, SystemType, type World } from 'excalibur'
import {
  EditorModeComponent,
  PendingWayComponent,
  RouteOverlayPoolComponent,
  RuntimeModeComponent,
  SelectedPlacementsComponent,
  WalkPreviewComponent,
} from '../components/index.ts'
import {
  clearRouteOverlays,
  refreshRouteOverlays,
  refreshWalkOverlay,
  showWalk,
  routeOverlaysStale,
} from '../services/route-overlay.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { drawnWay } from '../services/way-drawing.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'

/**
 * Draws the patrol of the selected person, how far the selected enemy sees, or
 * the way of the walk whose card is open, while the editor is in edit mode (see `services/route-overlay.ts`).
 * One overlay with three callers: the open walk takes it from the patrol, and
 * a way that is being drawn from both. It
 * follows the selection, the mode and the preview through `SessionState`
 * subscriptions, so a frame with nothing to change does one identity check per
 * patrol and nothing else.
 */
export class RouteOverlaySystem extends System {
  public readonly systemType = SystemType.Update

  private scene?: Scene
  /** Whether the pool holds a walk, which only an event can change. */
  private showingWalk = false
  private readonly subscriptions = new SubscriptionScope()

  constructor(
    private readonly mapResource: MapResource,
    private readonly events: EventEmitter<EngineEventMap>,
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    if (!SessionState.get(scene, RouteOverlayPoolComponent)) SessionState.set(scene, new RouteOverlayPoolComponent())
    this.subscriptions.add(
      SessionState.subscribe(scene, SelectedPlacementsComponent, () => this.refresh()),
      // Entering a run drops the overlay, leaving it brings it back for whoever is still selected.
      SessionState.subscribe(scene, RuntimeModeComponent, () => this.refresh()),
      SessionState.subscribe(scene, EditorModeComponent, () => this.refresh()),
      SessionState.subscribe(scene, WalkPreviewComponent, () => this.refresh()),
      SessionState.subscribe(scene, PendingWayComponent, () => this.refresh()),
    )
    // A wall, a thing or the walker itself may have changed under the way, or
    // somebody without a stop, who has nothing in the pool, got their first.
    const onMapChanged = () => {
      const pool = SessionState.get(scene, RouteOverlayPoolComponent)?.pool
      if (pool && !this.showingWalk) clearRouteOverlays(pool)
      this.refresh()
    }
    this.subscriptions.add(
      this.events.on(EngineEvent.COMMAND_EXECUTED, onMapChanged),
      this.events.on(EngineEvent.COMMAND_REVERTED, onMapChanged),
      this.events.on(EngineEvent.REMOTE_COMMAND_APPLIED, onMapChanged),
      this.events.on(EngineEvent.LAYER_FLAG_CHANGED, onMapChanged),
      this.events.on(EngineEvent.LAYER_LIST_CHANGED, onMapChanged),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
  }

  public onUpdate(_elapsed: number): void {
    const pool = this.scene && SessionState.get(this.scene, RouteOverlayPoolComponent)?.pool
    if (this.showingWalk || !pool || pool.size === 0) return
    if (routeOverlaysStale(pool)) this.refresh()
  }

  private refresh(): void {
    if (!this.scene) return
    const pool = SessionState.get(this.scene, RouteOverlayPoolComponent)?.pool
    if (!pool) return
    const drawing = SessionState.get(this.scene, PendingWayComponent)?.draft
    if (drawing) {
      this.showingWalk = true
      showWalk(this.scene, pool, this.mapResource, drawnWay(this.scene, this.mapResource, drawing), true)
      return
    }
    const selected = isRuntimeModeActive(this.scene)
      ? []
      : (SessionState.get(this.scene, SelectedPlacementsComponent)?.placementIds ?? [])
    const preview = SessionState.get(this.scene, WalkPreviewComponent)?.preview
    this.showingWalk = !!preview && selected.length === 1 && selected[0] === preview.ownerId
    if (preview && this.showingWalk) {
      refreshWalkOverlay(this.scene, pool, this.mapResource, preview)
      return
    }
    const data = this.mapResource.mapData
    const tw = data?.tileWidth ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
    const th = data?.tileHeight ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
    refreshRouteOverlays(this.scene, pool, this.mapResource, selected, tw, th)
  }
}
