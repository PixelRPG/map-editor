/**
 * The colours of the people in a session. The assistant's purple
 * (`DEFAULT_ASSISTANT_INFO`) is not among them, nor any that is close to it for
 * somebody who sees red and green alike: a blue and a purple are one colour
 * then. `session-colours.spec.ts` measures it.
 */
export const PEER_COLOURS = [
  '#3da1ff',
  '#33d17a',
  '#f6d32d',
  '#ff7800',
  '#e01b24',
  '#dc74a0',
  '#986a44',
  '#33c7de',
] as const

/**
 * Who has which colour while they are together, by peer id. Everybody announces
 * the colour they would like; of those who want the same one the first by id
 * keeps it, and the others take what nobody wants or has yet. Every side works
 * this out from the same wishes and comes to the same answer, so nothing has to
 * be agreed on. With more people than colours some share one.
 */
export function sessionColours(wishes: ReadonlyMap<string, string>): Map<string, string> {
  const colours = new Map<string, string>()
  const taken = new Set<string>()
  const late: [id: string, wish: string][] = []
  // By code unit, which is the same in every locale.
  for (const [id, wish] of [...wishes].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (taken.has(wish.toLowerCase())) late.push([id, wish])
    else {
      taken.add(wish.toLowerCase())
      colours.set(id, wish)
    }
  }
  for (const [id, wish] of late) {
    const from = (PEER_COLOURS as readonly string[]).indexOf(wish.toLowerCase())
    const inTurn = PEER_COLOURS.map((_, step) => PEER_COLOURS[(from + 1 + step) % PEER_COLOURS.length])
    const colour = inTurn.find((one) => !taken.has(one)) ?? wish
    taken.add(colour)
    colours.set(id, colour)
  }
  return colours
}
