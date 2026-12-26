import { strokeSamples } from '@pixelrpg/engine'

interface Point {
  readonly x: number
  readonly y: number
}

/** The tiles one drag goes over, each once, in the order in which it came to them. */
export class TileStroke {
  private readonly _tiles: number[] = []
  private _at: Point

  /** `tileAt` says which tile is at a point, `null` for none. It begins at `from`. */
  constructor(
    private readonly _from: Point,
    private readonly _tileAt: (x: number, y: number) => number | null,
  ) {
    this._at = _from
    this._take(_from)
  }

  get tiles(): readonly number[] {
    return this._tiles
  }

  /** The drag is `dx`, `dy` away from its beginning. A gesture says where it is and not the way there. */
  moveBy(dx: number, dy: number): void {
    const to = { x: this._from.x + dx, y: this._from.y + dy }
    for (const point of strokeSamples(this._at, to)) this._take(point)
    this._at = to
  }

  private _take({ x, y }: Point): void {
    const tile = this._tileAt(x, y)
    if (tile !== null && !this._tiles.includes(tile)) this._tiles.push(tile)
  }
}
