import { type Scene, System, SystemType, type World } from 'excalibur'
import {
  EditorModeComponent,
  RouteOverlayPoolComponent,
  RuntimeModeComponent,
  SelectedPlacementsComponent,
} from '../components/index.ts'
import { refreshRouteOverlays, routeOverlaysStale } from '../services/route-overlay.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import { SessionState } from '../utils/session-state.ts'
import type { MapResource } from '../resource/MapResource.ts'

/**
 * Draws the route of the selected person while the editor is in edit
 * mode (see `services/route-overlay.ts`). It follows the selection and
 * the mode through `SessionState` subscriptions, so a frame with nothing
 * to change does one identity check per overlay and nothing else.
 */
export class RouteOverlaySystem extends System {
  public readonly systemType = SystemType.Update

  private scene?: Scene

  constructor(private readonly mapResource: MapResource) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    if (!SessionState.get(scene, RouteOverlayPoolComponent)) SessionState.set(scene, new RouteOverlayPoolComponent())
    SessionState.subscribe(scene, SelectedPlacementsComponent, () => this.refresh())
    // Entering a run drops the overlay, leaving it brings it back for whoever is still selected.
    SessionState.subscribe(scene, RuntimeModeComponent, () => this.refresh())
    SessionState.subscribe(scene, EditorModeComponent, () => this.refresh())
  }

  public onUpdate(_elapsed: number): void {
    const pool = this.scene && SessionState.get(this.scene, RouteOverlayPoolComponent)?.pool
    if (!pool || pool.size === 0) return
    if (routeOverlaysStale(pool)) this.refresh()
  }

  private refresh(): void {
    if (!this.scene) return
    const pool = SessionState.get(this.scene, RouteOverlayPoolComponent)?.pool
    if (!pool) return
    const selected = isRuntimeModeActive(this.scene)
      ? []
      : (SessionState.get(this.scene, SelectedPlacementsComponent)?.placementIds ?? [])
    const data = this.mapResource.mapData
    const tw = data?.tileWidth ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
    const th = data?.tileHeight ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
    refreshRouteOverlays(this.scene, pool, selected, tw, th)
  }
}
