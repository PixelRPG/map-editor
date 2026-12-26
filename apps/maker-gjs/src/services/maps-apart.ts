/** A way from one map to another: a door, or a step that takes the hero there. `null` = from anywhere. */
export interface MapWay {
  readonly from: string | null
  readonly to: string
}

/**
 * Maps that lead to each other while nothing leads there from the start, a list
 * for each such group. One without any way in is not in it: that is the row
 * "Nothing leads to …", and what lies only behind such a map is mended with it.
 */
export function mapsApart(mapIds: readonly string[], ways: readonly MapWay[], startMapId: string): string[][] {
  const reached = new Set([startMapId, ...ways.flatMap(({ from, to }) => (from === null ? [to] : []))])
  // Both sets grow while they are read.
  for (const id of reached) for (const { from, to } of ways) if (from === id) reached.add(to)

  let apart = mapIds.filter((id) => !reached.has(id))
  for (let before = -1; before !== apart.length; ) {
    before = apart.length
    apart = apart.filter((id) =>
      ways.some(({ from, to }) => to === id && from !== id && !!from && apart.includes(from)),
    )
  }

  const groups: string[][] = []
  const seen = new Set<string>()
  for (const id of apart) {
    if (seen.has(id)) continue
    const group = new Set([id])
    for (const one of group) {
      for (const { from, to } of ways) {
        if (from === one && apart.includes(to)) group.add(to)
        if (to === one && from && apart.includes(from)) group.add(from)
      }
    }
    for (const one of group) seen.add(one)
    groups.push(apart.filter((one) => group.has(one)))
  }
  return groups
}
