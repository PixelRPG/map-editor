/** A place on the map, in pixels. */
export interface Spot {
  readonly x: number
  readonly y: number
}

/**
 * Where a way leads that is gone again from `there`: `way` begins where it began the
 * first time, and the answer has a place for each one after that. A step that
 * is not free is left out, and one along a wall goes on along it.
 */
export function goneAgain(there: Spot, way: readonly Spot[], isFree: (from: Spot, to: Spot) => boolean): Spot[] {
  const [first, ...steps] = way
  const [x, y] = [there.x - first.x, there.y - first.y]
  const moved = steps.map((spot) => ({ x: spot.x + x, y: spot.y + y }))
  // Whoever is in a wall already, because a scene put them there, comes out of it as they went.
  if (isFree(...cornersOf([there, ...moved])) || !isFree(there, there)) return moved
  let at = there
  return steps.map((spot, i) => {
    const before = way[i]
    const aside = { x: at.x + spot.x - before.x, y: at.y }
    if (isFree(aside, aside)) at = aside
    const on = { x: at.x, y: at.y + spot.y - before.y }
    if (isFree(on, on)) at = on
    return at
  })
}

function cornersOf(spots: readonly Spot[]): [Spot, Spot] {
  const [xs, ys] = [spots.map(({ x }) => x), spots.map(({ y }) => y)]
  return [
    { x: Math.min(...xs), y: Math.min(...ys) },
    { x: Math.max(...xs), y: Math.max(...ys) },
  ]
}
