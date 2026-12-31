/** What a tile is on every map. The names of grounds and things have letters. */
export const SIGNS = {
  hero: '@',
  door: 'D',
  wall: '#',
  /** One can go there and is behind something, a treetop or a roof. */
  behind: '=',
  /** Ground without a name of its own. */
  ground: '.',
  /** Nothing is painted there. */
  nothing: ' ',
} as const

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz'

/**
 * A letter for each of `names`, one of its own where there is one left, so
 * "Baker" is B. The commonest choose first. Who gets none is not in the answer.
 */
export function givenLetters(
  names: readonly string[],
  size: 'lower' | 'upper',
  taken: readonly string[] = [],
): Map<string, string> {
  const inSize = (text: string) => (size === 'upper' ? text.toUpperCase() : text.toLowerCase())
  const free = new Set([...inSize(ALPHABET)].filter((letter) => !taken.includes(letter)))
  const often = [...Map.groupBy(names, (name) => name)].sort(([, a], [, b]) => b.length - a.length)
  const given = new Map<string, string>()
  for (const [name] of often) {
    const letter = [...inSize(name), ...free].find((one) => free.has(one))
    if (letter === undefined) break
    free.delete(letter)
    given.set(name, letter)
  }
  return given
}
