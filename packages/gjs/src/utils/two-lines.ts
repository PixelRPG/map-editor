/**
 * `name` in two lines where it is longer than `most` letters, cut at the space that leaves the shorter longest line.
 * For a label in a row that scrolls sideways: GTK gives such a row the height of one line when the label wraps itself.
 */
export function inTwoLines(name: string, most: number): string {
  if ([...name].length <= most) return name
  const words = name.split(' ')
  const ways = words.slice(1).map((_word, i) => [words.slice(0, i + 1).join(' '), words.slice(i + 1).join(' ')])
  const longest = (way: readonly string[]) => Math.max(...way.map((line) => [...line].length))
  const [best] = ways.toSorted((one, other) => longest(one) - longest(other))
  return best?.join('\n') ?? name
}
