import { MAX_PIECE_SIDE, type PieceArea, pieceAreaBetween, type TilePoint } from '../services/map-piece.ts'

/**
 * The frame somebody is drawing around a piece of the map. Lives in
 * `TileEditorSystem` for one gesture, like its stroke; `show` draws it.
 */
export class PieceFraming {
  private from: TilePoint | null = null
  private to: TilePoint | null = null

  constructor(private readonly show: (area: PieceArea | null, below: boolean) => void) {}

  get isOpen(): boolean {
    return this.from !== null
  }

  begin(at: TilePoint): void {
    this.from = at
    this.to = at
    this.show(pieceAreaBetween(at, at), false)
  }

  reach(to: TilePoint | null): void {
    if (!this.from || !to || (to.x === this.to?.x && to.y === this.to.y)) return
    this.to = to
    // The size stands where the finger does not.
    this.show(pieceAreaBetween(this.from, to), to.y < this.from.y)
  }

  /** What was framed, and whether the pointer went on past the limit. */
  finish(): { area: PieceArea; atLimit: boolean } | null {
    const { from, to } = this
    this.drop()
    if (!from || !to) return null
    const atLimit = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y)) >= MAX_PIECE_SIDE
    return { area: pieceAreaBetween(from, to), atLimit }
  }

  /** Whether there was one to drop. */
  drop(): boolean {
    if (!this.from) return false
    this.from = null
    this.to = null
    this.show(null, false)
    return true
  }
}
