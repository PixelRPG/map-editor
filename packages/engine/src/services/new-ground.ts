import { type MapFill, type PackedTiles, unpackTiles } from './map-cut.ts'
import { copyTileSprite, shadowCoordKey, type TileSprite } from './map-editor-shadow.service.ts'

/** What cells get that are new on a map. As data, so that it can travel. */
export interface NewGround {
  /** Absent = nothing, for a map whose ground has holes of its own. */
  readonly fill?: MapFill
  /** Cells that go on with other ground than `fill`, on its layer. */
  readonly ground?: PackedTiles
}

/** Answers what one cell of a layer gets. */
export type Lay = (address: {
  readonly layerId: string
  readonly tileX: number
  readonly tileY: number
}) => TileSprite[]

export function layOf({ fill, ground }: NewGround): Lay {
  let stacks: ReadonlyMap<string, readonly TileSprite[]> | null = null
  return ({ layerId, tileX, tileY }) => {
    if (!fill || fill.layerId !== layerId) return []
    stacks ??= new Map(ground && [...unpackTiles(ground)].map(({ x, y, stack }) => [shadowCoordKey(x, y), stack]))
    return (stacks.get(shadowCoordKey(tileX, tileY)) ?? [fill.sprite]).map(copyTileSprite)
  }
}
