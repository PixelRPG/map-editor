import { colourAt, type Picture } from './picture.ts'

/** Two columns or rows of tiles, by their numbers in the picture: `after` comes right behind `before`. */
export type Neighbours = readonly [before: number, after: number]

/** Two that do not go together: at these dots, counted along the edge in the whole picture, the colour jumps. */
export interface Jump {
  readonly pair: Neighbours
  readonly at: readonly number[]
}

/** Which of the columns or rows that are `shown` one after the other are not neighbours in the picture itself. */
export function newNeighbours(shown: readonly number[]): Neighbours[] {
  const pairs = shown.slice(1).map((after, i): Neighbours => [shown[i], after])
  return [...new Map(pairs.map((pair) => [pair.join(), pair])).values()].filter(([a, b]) => b !== a + 1)
}

/**
 * Where tiles come side by side that are not so in `picture`, and do not fit: a dot jumps where neither
 * of the two is beside what the picture has there, nor beside its own colour. `long` is the side of a tile.
 */
export function jumpsAtEdges(
  picture: Picture,
  pairs: readonly Neighbours[],
  { along, long }: { readonly along: 'columns' | 'rows'; readonly long: number },
): Jump[] {
  const isAcross = along === 'columns'
  const lines = isAcross ? picture.height : picture.width
  const end = isAcross ? picture.width : picture.height
  /** `undefined` beyond the picture, where nothing is a neighbour. */
  const colour = (line: number, at: number) =>
    at < 0 || at >= end ? undefined : isAcross ? colourAt(picture, at, line) : colourAt(picture, line, at)
  return pairs.flatMap((pair) => {
    const [next, begin] = [(pair[0] + 1) * long, pair[1] * long]
    const at = Array.from({ length: lines }, (_, line) => line).filter((line) => {
      const [last, first] = [colour(line, next - 1), colour(line, begin)]
      return first !== colour(line, next) && colour(line, begin - 1) !== last && first !== last
    })
    return at.length > 0 ? [{ pair, at }] : []
  })
}
