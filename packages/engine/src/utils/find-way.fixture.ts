/** The shortest way over the tiles of a map, for a test and for the play in a real browser, which reads this file as it is. */

export type Tile = [x: number, y: number]

/**
 * The tiles from `start` to the nearest one that `goal` likes, without `start`; `null` when none leads there.
 * `isOpen` hears from which tile beside it one would come.
 */
export function findWay(
  start: Tile,
  goal: (x: number, y: number) => boolean,
  isOpen: (x: number, y: number, fromX: number, fromY: number) => boolean,
): Tile[] | null {
  const paths: Tile[][] = [[start]]
  const seen = new Set([start.join()])
  for (const path of paths) {
    const [x, y] = path[path.length - 1]
    if (goal(x, y)) return path.slice(1)
    for (const [nx, ny] of [
      [x + 1, y],
      [x - 1, y],
      [x, y + 1],
      [x, y - 1],
    ] satisfies Tile[]) {
      if (seen.has(`${nx},${ny}`) || !isOpen(nx, ny, x, y)) continue
      seen.add(`${nx},${ny}`)
      paths.push([...path, [nx, ny]])
    }
  }
  return null
}
