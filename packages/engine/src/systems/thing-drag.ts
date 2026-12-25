import type { TilePoint } from '../services/map-piece.ts'
import type { ObjectPlacement } from '../types/data/index.ts'

/**
 * The thing somebody drags with the mouse. Lives in `TileEditorSystem` for one
 * gesture, like its stroke. The map does not change before the release; `show`
 * draws the ghost.
 */
export class ThingDrag {
  private held: { readonly placementId: string; at: TilePoint } | null = null

  constructor(private readonly show: (at: TilePoint | null) => void) {}

  get placementId(): string | null {
    return this.held?.placementId ?? null
  }

  begin({ id, tileX, tileY }: ObjectPlacement): void {
    this.held = { placementId: id, at: { x: tileX, y: tileY } }
    this.show(this.held.at)
  }

  reach(to: TilePoint | null): void {
    if (!this.held || !to || (to.x === this.held.at.x && to.y === this.held.at.y)) return
    this.held.at = to
    this.show(to)
  }

  /** The thing and the tile it was let go on. */
  finish(): { placementId: string; at: TilePoint } | null {
    const { held } = this
    this.drop()
    return held
  }

  /** Whether there was one to drop. */
  drop(): boolean {
    if (!this.held) return false
    this.held = null
    this.show(null)
    return true
  }
}
