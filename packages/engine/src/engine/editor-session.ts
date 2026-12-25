import type { EventEmitter } from 'excalibur'
import {
  ActiveLayerComponent,
  ActiveObjectComponent,
  ActiveTerrainComponent,
  ActiveTileComponent,
  ActiveToolComponent,
  type ActiveZone,
  ActiveZoneComponent,
  type EditorTool,
  EditorViewModeComponent,
  PendingArrivalPickComponent,
  PendingPlacementMoveComponent,
  PendingStopsComponent,
  PendingWayComponent,
  SelectedPlacementsComponent,
  type WalkPreview,
  type WayDraft,
  WalkPreviewComponent,
} from '../components/index.ts'
import type { StopGap } from '../entity/round.ts'
import type { TerrainAddress } from '../resource/terrain.ts'
import type { TileStamp } from '../resource/tile-stamp.ts'
import { stampOnMap } from '../services/map-piece.ts'
import { applyEditorViewMode } from '../services/editor-view.ts'
import type { ArrivalPickRequest, EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { type ActiveSceneAccessor, rebindOnMapLoaded } from './scene-binding.ts'

/**
 * The editor's per-scene "what am I about to do" state: active tool,
 * armed tile, terrain or zone, armed object brush, target layer, current
 * selection and a placement armed for a one-shot move.
 *
 * All of them live on the active scene's session-singleton so systems read
 * them through `SessionState` rather than reaching back into the engine
 * — this class is only the typed accessor pair around that, plus the
 * one side effect the raw component write cannot express (re-applying
 * the dimming when the active layer moves).
 *
 * Every write no-ops without an active `MapScene`; every read reports
 * the empty answer. Callers are UI handlers that can fire before the
 * first map is open.
 */
export class EditorSession {
  constructor(
    private readonly activeScene: ActiveSceneAccessor,
    private readonly events: EventEmitter<EngineEventMap>,
  ) {}

  get activeTool(): EditorTool | null {
    const scene = this.activeScene()
    if (!scene) return null
    return SessionState.get(scene, ActiveToolComponent)?.tool ?? null
  }

  set activeTool(tool: EditorTool) {
    const scene = this.activeScene()
    if (!scene) return
    // This tool places things, and no other one does.
    if (tool === 'object') SessionState.unset(scene, ActiveZoneComponent)
    SessionState.set(scene, new ActiveToolComponent(tool))
  }

  /**
   * Global tile sprite id (sprite-set `firstGid` + local index) of the
   * armed brush's TOP-LEFT tile — a lens on {@link activeStamp}, which
   * is where the brush actually lives. Reading it is how every surface
   * that can show only one tile (the context chip, the bucket fill)
   * asks "which tile is armed"; writing it arms a 1×1 stamp.
   */
  get activeTile(): number | null {
    return this.activeStamp?.spriteIds[0] ?? null
  }

  set activeTile(spriteId: number) {
    this.armTileBrush(new ActiveTileComponent(spriteId))
  }

  /**
   * The armed brush as a block of tiles. A single tile is the 1×1 case,
   * so this is the ONE armed-brush state — `activeTile` is a view on
   * it, not a second copy.
   */
  get activeStamp(): TileStamp | null {
    const scene = this.activeScene()
    if (!scene) return null
    return SessionState.get(scene, ActiveTileComponent)?.stamp ?? null
  }

  set activeStamp(stamp: TileStamp) {
    const map = this.activeScene()?.mapResource
    this.armTileBrush(new ActiveTileComponent(map ? stampOnMap(map, stamp) : stamp))
  }

  /**
   * The armed terrain brush — "the next stroke lays Path" — or `null`
   * when a plain tile is armed instead.
   *
   * Addressed as `(spriteSetId, terrainId)`, never as a tile id: a
   * terrain's table holds the sprite set's LOCAL ids, so unlike
   * {@link activeTile} no `firstGid` offset enters anywhere.
   */
  get activeTerrain(): TerrainAddress | null {
    const scene = this.activeScene()
    if (!scene) return null
    return SessionState.get(scene, ActiveTerrainComponent)?.address ?? null
  }

  /**
   * `null` disarms the terrain and leaves the tile brush empty too, so
   * "nothing armed" is one state rather than two.
   */
  set activeTerrain(address: TerrainAddress | null) {
    const scene = this.activeScene()
    if (!scene) return
    SessionState.unset(scene, ActiveTileComponent)
    if (address === null) {
      SessionState.unset(scene, ActiveTerrainComponent)
      return
    }
    SessionState.unset(scene, ActiveZoneComponent)
    SessionState.set(scene, new ActiveTerrainComponent(address))
  }

  /**
   * The ONE write that arms a tile brush — and the reason the mutual
   * exclusion of TERRAIN.md §6.2 holds: a tile and a terrain are two
   * answers to "what does the next stroke lay", so arming either one
   * clears the other. Every public setter routes through here or
   * through {@link activeTerrain}; nothing else may touch the two
   * components.
   */
  private armTileBrush(component: ActiveTileComponent): void {
    const scene = this.activeScene()
    if (!scene) return
    SessionState.unset(scene, ActiveTerrainComponent)
    SessionState.unset(scene, ActiveZoneComponent)
    SessionState.set(scene, component)
  }

  /**
   * The zone the tools draw, or `null` while they work on tiles and things.
   * A `zoneId` of `null` inside is zone editing with none chosen, and that is
   * also what an id the map does not have becomes.
   *
   * Arming a tile, a terrain or a thing ends zone editing. The other way
   * round the armed tile stays, so it is still there when zone editing ends.
   */
  get activeZone(): ActiveZone | null {
    const scene = this.activeScene()
    const active = scene && SessionState.get(scene, ActiveZoneComponent)
    return active ? { zoneId: active.zoneId } : null
  }

  set activeZone(zone: ActiveZone | null) {
    const scene = this.activeScene()
    if (!scene) return
    if (zone === null) {
      SessionState.unset(scene, ActiveZoneComponent)
      return
    }
    const known = scene.mapResource?.mapData?.zones?.some(({ id }) => id === zone.zoneId)
    SessionState.set(scene, new ActiveZoneComponent(known ? zone.zoneId : null))
  }

  /** Like {@link onSelectionChanged}, for {@link activeZone}: Pick and a delete change it too. */
  onActiveZoneChanged(cb: (zone: ActiveZone | null) => void): () => void {
    return rebindOnMapLoaded(this.events, () => {
      const scene = this.activeScene()
      if (!scene) return null
      return SessionState.subscribe(scene, ActiveZoneComponent, () => cb(this.activeZone))
    })
  }

  /** Entity-library definition id the `'object'` tool stamps, or `null`. */
  get objectBrush(): string | null {
    const scene = this.activeScene()
    if (!scene) return null
    return SessionState.get(scene, ActiveObjectComponent)?.defId ?? null
  }

  set objectBrush(defId: string | null) {
    const scene = this.activeScene()
    if (!scene) return
    if (defId !== null) SessionState.unset(scene, ActiveZoneComponent)
    SessionState.set(scene, new ActiveObjectComponent(defId))
  }

  /** Matches a `LayerData.id` on the active map. */
  get activeLayer(): string | null {
    const scene = this.activeScene()
    if (!scene) return null
    return SessionState.get(scene, ActiveLayerComponent)?.layerId ?? null
  }

  set activeLayer(layerId: string) {
    const scene = this.activeScene()
    if (!scene) return
    SessionState.set(scene, new ActiveLayerComponent(layerId))
    // Switching the active layer changes which layer keeps full
    // opacity, so the dimming has to be re-applied. No-op while the
    // flag is off (the helper's opacity provider returns 1.0 then).
    if (SessionState.get(scene, EditorViewModeComponent)?.dimInactiveLayers) {
      applyEditorViewMode(scene)
    }
  }

  /** Current placement selection; empty array when nothing is selected. */
  get selectedPlacements(): string[] {
    const scene = this.activeScene()
    if (!scene) return []
    return SessionState.get(scene, SelectedPlacementsComponent)?.placementIds ?? []
  }

  /**
   * An empty array clears the selection by dropping the component, so
   * "absent" and "empty" stay one state that {@link selectedPlacements}
   * collapses to `[]`.
   */
  set selectedPlacements(placementIds: readonly string[]) {
    const scene = this.activeScene()
    if (!scene) return
    if (placementIds.length === 0) {
      SessionState.unset(scene, SelectedPlacementsComponent)
      return
    }
    SessionState.set(scene, new SelectedPlacementsComponent([...placementIds]))
  }

  /**
   * The placement armed for a one-shot move, or `null`. See
   * {@link PendingPlacementMoveComponent} for why the arming lives here
   * rather than in the host.
   */
  get pendingPlacementMove(): string | null {
    const scene = this.activeScene()
    if (!scene) return null
    return SessionState.get(scene, PendingPlacementMoveComponent)?.placementId ?? null
  }

  /** `null` disarms, so there is no "armed for nobody" state to get wrong. */
  set pendingPlacementMove(placementId: string | null) {
    const scene = this.activeScene()
    if (!scene) return
    if (placementId === null) {
      SessionState.unset(scene, PendingPlacementMoveComponent)
      return
    }
    SessionState.set(scene, new PendingPlacementMoveComponent(placementId))
  }

  /**
   * The question waiting for an arrival tile on THIS map, or `null`. See
   * {@link PendingArrivalPickComponent} for why pick mode is session
   * state on the target scene rather than a host-side flag.
   */
  get pendingArrivalPick(): ArrivalPickRequest | null {
    const scene = this.activeScene()
    if (!scene) return null
    const pick = SessionState.get(scene, PendingArrivalPickComponent)
    if (!pick) return null
    return { askId: pick.askId }
  }

  /** `null` disarms, so there is no "armed for nobody" state to get wrong. */
  set pendingArrivalPick(request: ArrivalPickRequest | null) {
    const scene = this.activeScene()
    if (!scene) return
    if (request === null) {
      SessionState.unset(scene, PendingArrivalPickComponent)
      return
    }
    SessionState.set(scene, new PendingArrivalPickComponent(request.askId))
  }

  /** The placement whose round is being drawn, or `null`. See {@link PendingStopsComponent}. */
  get pendingStops(): string | null {
    const scene = this.activeScene()
    return (scene && SessionState.get(scene, PendingStopsComponent)?.placementId) ?? null
  }

  /** One tap means one thing: drawing a round takes off a waiting move or pick. */
  set pendingStops(placementId: string | null) {
    const scene = this.activeScene()
    if (!scene) return
    if (placementId === null) {
      SessionState.unset(scene, PendingStopsComponent)
      return
    }
    SessionState.unset(scene, PendingPlacementMoveComponent)
    SessionState.unset(scene, PendingArrivalPickComponent)
    SessionState.set(scene, new PendingStopsComponent(placementId))
  }

  /** The way that is being drawn on this map, or `null`. See {@link PendingWayComponent}. */
  get pendingWay(): WayDraft | null {
    const scene = this.activeScene()
    return (scene && SessionState.get(scene, PendingWayComponent)?.draft) ?? null
  }

  set pendingWay(draft: WayDraft | null) {
    const scene = this.activeScene()
    if (!scene) return
    if (draft === null) {
      SessionState.unset(scene, PendingWayComponent)
      return
    }
    SessionState.unset(scene, PendingPlacementMoveComponent)
    SessionState.set(scene, new PendingWayComponent(draft))
  }

  /** Where the next stop goes when the last tap took one away; forgotten with the drawing. */
  get stopGap(): StopGap | null {
    const scene = this.activeScene()
    return (scene && SessionState.get(scene, PendingStopsComponent)?.gap) ?? null
  }

  set stopGap(gap: StopGap | null) {
    const scene = this.activeScene()
    const drawing = scene && SessionState.get(scene, PendingStopsComponent)
    if (drawing) drawing.gap = gap
  }

  /** The walk whose way is drawn on the map; `null` draws none. See {@link WalkPreviewComponent}. */
  set walkPreview(preview: WalkPreview | null) {
    const scene = this.activeScene()
    if (!scene) return
    if (preview === null) {
      SessionState.unset(scene, WalkPreviewComponent)
      return
    }
    SessionState.set(scene, new WalkPreviewComponent(preview))
  }

  /**
   * Subscribe to the selection set. Fires with the current selection
   * immediately and on every change; rebinds across map switches.
   */
  onSelectionChanged(cb: (placementIds: string[]) => void): () => void {
    return rebindOnMapLoaded(this.events, () => {
      const scene = this.activeScene()
      if (!scene) return null
      return SessionState.subscribe(scene, SelectedPlacementsComponent, () => cb(this.selectedPlacements))
    })
  }
}
