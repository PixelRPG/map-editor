import type { MapPlace } from './map-places-store.ts'

export type CameraView = Pick<MapPlace, 'x' | 'y' | 'zoom'>

/**
 * Decides which camera is the person's own. A run or a followed peer moves
 * the camera too. What a peer leaves behind stays theirs to ignore until the
 * person moves it or touches the map; where a run ends the person goes on
 * working, so its host says {@link touch}.
 */
export class PlaceTracker {
  private _mapId: string | null = null
  private _borrowed = false
  private _leftBehind: CameraView | null = null

  /** The map's remembered place is on screen: its camera counts from now. */
  arrive(mapId: string): void {
    this._mapId = mapId
    this._leftBehind = null
  }

  reset(): void {
    this._mapId = null
    this._borrowed = false
    this._leftBehind = null
  }

  /** The person panned or painted: whatever is on screen is theirs. */
  touch(): void {
    this._borrowed = false
    this._leftBehind = null
  }

  /** The place to remember now, or `null`. `borrowed`: a run or Follow drives the camera. */
  sample(mapId: string, view: CameraView, layerId: string | null, borrowed: boolean): MapPlace | null {
    if (borrowed) {
      this._borrowed = true
      return null
    }
    if (this._borrowed) {
      this._borrowed = false
      this._leftBehind = view
    }
    if (mapId !== this._mapId) return null
    const left = this._leftBehind
    if (left && left.x === view.x && left.y === view.y && left.zoom === view.zoom) return null
    this._leftBehind = null
    return { mapId, ...view, layerId }
  }
}
