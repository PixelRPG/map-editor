import GLib from '@girs/glib-2.0'
import { resolvePlacementDefinition } from '@pixelrpg/engine'
import type { Engine, MapSpot } from '@pixelrpg/gjs'

import { loadMapPlaces, type MapPlace, mapsByLastUse, saveMapPlace } from './map-places-store.ts'
import { PlaceTracker } from './place-tracker.ts'
import type { LoadedProject } from './project-loader.ts'

/** How often a resting camera is written down, in case the app is killed. */
const IDLE_SECONDS = 3

export interface MapPlacesContext {
  engine(): Engine | null
  projectPath(): string | null
  /** `null` while the person has chosen none. */
  activeLayerId(): string | null
  following(): boolean
  /** Whether the page before still fades away over the map. */
  isFading(): boolean
}

/** Opens each map where the person left it, and remembers that on this device. */
export class MapPlaces {
  private readonly _tracker = new PlaceTracker()
  private _projectPath: string | null = null
  private _written = ''
  private _timer = 0
  /** Where the next map is opened, if somebody looked into it on the World page. */
  private _asked: { mapId: string; spot: MapSpot } | null = null

  constructor(private readonly ctx: MapPlacesContext) {}

  start(): void {
    this._timer ||= GLib.timeout_add_seconds(GLib.PRIORITY_LOW, IDLE_SECONDS, () => {
      this.save()
      return GLib.SOURCE_CONTINUE
    })
  }

  stop(): void {
    if (this._timer) GLib.source_remove(this._timer)
    this._timer = 0
  }

  /** The engine is going away; a new one shows nothing of the person's. */
  reset(): void {
    this._tracker.reset()
  }

  touch(): void {
    if (!this.ctx.engine()?.isPlayedHere() && !this.ctx.following()) this._tracker.touch()
  }

  /** A run ended on `mapId`: its camera is the person's from here, as after a pan. */
  keep(mapId: string): void {
    this.touch()
    this.arrive(mapId)
  }

  /** The maps in the order they were last used. */
  ordered<T extends { id: string }>(maps: readonly T[]): T[] {
    const path = this.ctx.projectPath()
    return mapsByLastUse(maps, path ? loadMapPlaces(path) : [])
  }

  remembered(mapId: string): MapPlace | null {
    const path = this.ctx.projectPath()
    return (path && loadMapPlaces(path).find((place) => place.mapId === mapId)) || null
  }

  /** Open `mapId` at this spot the next time, or where it was left, for `null`. */
  ask(mapId: string, spot: MapSpot | null): void {
    this._asked = spot && { mapId, spot }
  }

  /**
   * Point the camera of the map just opened: where it was asked for, else where it was left, else the hero's
   * start, else all of it. Follow goes on from there, once the friend points at something.
   */
  show(project: LoadedProject, mapId: string): void {
    const engine = this.ctx.engine()
    if (!engine || engine.currentMapId !== mapId) return
    const asked = this._asked
    this._asked = null
    if (asked?.mapId === mapId && engine.openAtSpot(asked.spot, () => this.ctx.isFading())) return
    const place = this.remembered(mapId)
    if (place) {
      engine.setCameraView(place)
      return
    }
    const library = project.resource.data?.entityLibrary ?? []
    const start = project.resource.maps
      .get(mapId)
      ?.mapData?.objectPlacements?.find((placement) =>
        resolvePlacementDefinition(placement, library)?.components.some(
          (c) => c.type === 'spawn-point' && (c.spawnId ?? 'player') === 'player',
        ),
      )
    if (start) engine.openAtPlacement(start.id)
    else engine.frameMap()
  }

  /** The map is fully up: from here its camera is the person's. Opening it was a visit, unless it was for a game. */
  arrive(mapId: string, isVisit = true): void {
    this._tracker.arrive(mapId)
    this._projectPath = this.ctx.projectPath()
    if (isVisit) this.save()
  }

  save(): void {
    const engine = this.ctx.engine()
    const mapId = engine?.currentMapId
    const view = engine?.getCameraView()
    if (!engine || !mapId || !view || !this._projectPath) return
    const borrowed = engine.isPlayedHere() || this.ctx.following()
    const place = this._tracker.sample(mapId, view, this.ctx.activeLayerId(), borrowed)
    // The open project may already be another one than the engine's.
    if (!place || this._projectPath !== this.ctx.projectPath()) return
    const written = JSON.stringify([this._projectPath, place])
    if (written === this._written) return
    this._written = written
    saveMapPlace(this._projectPath, place)
  }
}
