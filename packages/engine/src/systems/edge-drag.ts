import type { MapScene } from '../scenes/map.scene.ts'
import { handleAt, type MapSide } from '../services/edge-handles.ts'
import { boundsAfter, mapLeft, mapTop, NO_CHANGE, type SideChange, sideLimits } from '../services/map-bounds.ts'
import type { PieceArea } from '../services/map-piece.ts'

interface HeldEdge {
  readonly side: MapSide
  readonly from: { readonly x: number; readonly y: number }
  tiles: number
}

/**
 * The edge of the map somebody drags by its handle. Lives in
 * `TileEditorSystem` for one gesture, like its stroke. The map does not change
 * before the release, and then the host asks what may go; `show` draws the
 * edges as they would be.
 */
export class EdgeDrag {
  private held: HeldEdge | null = null

  constructor(private readonly show: (area: PieceArea | null, below: boolean) => void) {}

  get isOpen(): boolean {
    return this.held !== null
  }

  begin(scene: MapScene, world: { x: number; y: number }): boolean {
    const side = handleAt(scene, world)
    if (!side) return false
    this.held = { side, from: { x: world.x, y: world.y }, tiles: 0 }
    this.draw(scene, this.held)
    return true
  }

  reach(scene: MapScene, world: { x: number; y: number }): void {
    const map = scene.mapResource?.mapData
    if (!this.held || !map) return
    const { side, from } = this.held
    const lies = side === 'top' || side === 'bottom'
    const moved = lies ? (world.y - from.y) / map.tileHeight : (world.x - from.x) / map.tileWidth
    const { lower, upper } = sideLimits(lies ? map.rows : map.columns, 0)
    const outward = Math.round(side === 'top' || side === 'left' ? -moved : moved)
    const tiles = Math.min(Math.max(outward, lower), upper)
    if (tiles === this.held.tiles) return
    this.held.tiles = tiles
    this.draw(scene, this.held)
  }

  /** What was asked for, or `null` when the edge is where it was. */
  finish(): SideChange | null {
    const { held } = this
    this.drop()
    return held?.tiles ? changeOf(held) : null
  }

  drop(): void {
    if (!this.held) return
    this.held = null
    this.show(null, false)
  }

  private draw(scene: MapScene, held: HeldEdge): void {
    const map = scene.mapResource?.mapData
    if (!map) return
    const next = boundsAfter(map, changeOf(held))
    // The size stands where the finger does not.
    this.show({ x: mapLeft(next), y: mapTop(next), columns: next.columns, rows: next.rows }, held.side === 'top')
  }
}

function changeOf({ side, tiles }: HeldEdge): SideChange {
  return { ...NO_CHANGE, [side]: tiles }
}
