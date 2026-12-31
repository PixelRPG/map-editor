import type Gdk from '@girs/gdk-4.0'
import Graphene from '@girs/graphene-1.0'
import Gsk from '@girs/gsk-4.0'
import type Gtk from '@girs/gtk-4.0'

import type { MapPart, MapPieces, PieceSlot } from './map-pieces.ts'
import type { MapRect } from './map-preview.geometry.ts'

export interface Piece {
  readonly texture: Gdk.Texture
  readonly isOpaque: boolean
}

/** Where a piece belongs, whatever is on it. */
export const placeName = ({ level, column, row }: PieceSlot) => `${level}:${column}:${row}`

/** One time of drawing a map from its pieces, with the best there is for each place. */
export class PieceDrawing {
  /** What was drawn, by its place. */
  readonly used = new Map<string, Piece>()

  constructor(
    private readonly snapshot: Gtk.Snapshot,
    private readonly pieces: MapPieces,
    /** Where the map lies, in screen pixels. */
    private readonly dest: MapRect,
    readonly best: (slot: PieceSlot) => Piece | undefined,
  ) {}

  /** Draw a piece, or what there is for its place: the four finer ones, else a coarser one. */
  piece(slot: PieceSlot): void {
    if (this.lay(slot)) return
    const finer = slot.level > 0 ? this.pieces.slotsIn(slot.level - 1, inner(this.pieces.partOf(slot))) : []
    if (finer.length && finer.every((one) => this.best(one))) {
      for (const one of finer) this.lay(one)
      return
    }
    const { level, column, row } = slot
    for (let up = 1; level + up <= this.pieces.coarsest; up++) {
      const coarser = { level: level + up, column: column >> up, row: row >> up }
      if (!this.best(coarser)) continue
      this.snapshot.push_clip(this.place(slot))
      this.lay(coarser)
      this.snapshot.pop()
      return
    }
  }

  private lay(slot: PieceSlot): boolean {
    const piece = this.best(slot)
    if (!piece) return false
    this.used.set(placeName(slot), piece)
    const place = this.place(slot)
    const scale = place.get_width() / piece.texture.get_width()
    this.snapshot.append_scaled_texture(piece.texture, filterFor(scale, slot.level), place)
    return true
  }

  /** Where a piece lies, from one whole screen pixel to another. */
  private place(slot: PieceSlot): Graphene.Rect {
    const { x, y, w, h } = this.pieces.partOf(slot)
    const across = (at: number) => Math.round(this.dest.x + (at * this.dest.w) / this.pieces.width)
    const down = (at: number) => Math.round(this.dest.y + (at * this.dest.h) / this.pieces.height)
    return new Graphene.Rect().init(across(x), down(y), across(x + w) - across(x), down(y + h) - down(y))
  }
}

/** `scale`: screen pixels per texture pixel. A coarse piece that stands in for a finer one is soft, not made of blocks. */
function filterFor(scale: number, level: number): Gsk.ScalingFilter {
  if (scale >= 0.999 && (level === 0 || scale <= 1.001)) return Gsk.ScalingFilter.NEAREST
  // Under half the size a plain linear filter would leave pixels out.
  return scale < 0.5 ? Gsk.ScalingFilter.TRILINEAR : Gsk.ScalingFilter.LINEAR
}

/** Without the pieces that only touch its edge. */
const inner = ({ x, y, w, h }: MapPart): MapPart => ({ x: x + 0.5, y: y + 0.5, w: w - 1, h: h - 1 })
