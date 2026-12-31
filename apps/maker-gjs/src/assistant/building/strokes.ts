import { isOnMap, type MapCanvas, type Paint, type Tile } from './map-canvas.ts'

/** Something that is painted, and where. */
export interface Stroke {
  readonly paint: Paint
  readonly tiles: readonly Tile[]
}

type Lines = Parameters<typeof isOnMap>[0]

/** Whether a mark counts: it is on the map, or the picture that begins there reaches onto it, as a tree cut by the edge. */
export function reachesMap(map: Lines, paint: Paint, { x, y }: Tile): boolean {
  if (paint.kind !== 'piece') return isOnMap(map, { x, y })
  const { columns, rows } = paint.piece
  return Array.from({ length: columns * rows }, (_, i) => ({
    x: x + (i % columns),
    y: y + Math.floor(i / columns),
  })).some((tile) => isOnMap(map, tile))
}

/**
 * The strokes in the order they are laid. Large pictures one sees something through, as trees, go from
 * the back to the front wherever they follow each other: what stands lower on the map is nearer. All
 * else keeps its place, for a path is meant to lie on the meadow before it, and a shelf on its wall.
 */
export function fromBackToFront(strokes: readonly Stroke[], canvas: MapCanvas): Stroke[] {
  const ordered: Stroke[] = []
  let trees: { readonly paint: Paint; readonly tile: Tile; readonly foot: number }[] = []
  const layTrees = () => {
    ordered.push(...trees.toSorted((a, b) => a.foot - b.foot).map(({ paint, tile }) => ({ paint, tiles: [tile] })))
    trees = []
  }
  for (const { paint, tiles } of strokes) {
    if (paint.kind === 'piece' && canvas.isSeenThrough(paint)) {
      trees.push(...tiles.map((tile) => ({ paint, tile, foot: tile.y + paint.piece.rows })))
    } else {
      layTrees()
      ordered.push({ paint, tiles })
    }
  }
  layTrees()
  return ordered
}

/** What one says of large pictures that had to make room for another one of the same call: two trunks cannot stand on one tile. */
export function pushedOut(strokes: readonly Stroke[], canvas: MapCanvas): string[] {
  return strokes.flatMap(({ paint, tiles }) => {
    if (paint.kind !== 'piece') return []
    const gone = tiles.filter((tile) => !canvas.stands(paint, tile))
    const where = gone.map(({ x, y }) => `${x},${y}`).join(' ')
    return gone.length > 0 ? [`${paint.name} at ${where} made room for what this change put there after it.`] : []
  })
}
