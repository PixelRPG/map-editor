/** So many names an answer lists. */
const MOST = 12

/** "flour, bread, milk and 9 more": the names there are, those most like `word` first. */
export function namesLike(word: string, known: readonly string[]): string {
  if (known.length === 0) return 'none yet'
  const names = nearest(word, known)
  const rest = names.length - MOST
  return names.slice(0, MOST).join(', ') + (rest > 0 ? ` and ${rest} more` : '')
}

/** One of `known` that `word` was probably meant to be. */
export function meant(word: string, known: readonly string[]): string | undefined {
  const [best] = nearest(word, known)
  if (best === undefined) return undefined
  return lettersApart(word.toLowerCase(), best.toLowerCase()) <= Math.max(1, word.length / 5) ? best : undefined
}

function nearest(word: string, known: readonly string[]): string[] {
  const asked = word.toLowerCase()
  const far = (name: string) => {
    const other = name.toLowerCase()
    // Somebody often leaves a part out: "square" is the Village square, and so is "vilage".
    if (asked !== '' && other.includes(asked)) return 0.5
    return Math.min(lettersApart(asked, other), ...other.split(' ').map((part) => lettersApart(asked, part) + 0.5))
  }
  return [...new Set(known)]
    .map((name) => ({ name, far: far(name) }))
    .sort((a, b) => a.far - b.far)
    .map(({ name }) => name)
}

/** How many letters have to be put in, taken out or changed to make one of the other. */
function lettersApart(a: string, b: string): number {
  return [...a].reduce<number[]>(
    (row, letter, i) =>
      row.reduce<number[]>((next, above, j) => {
        next.push(j === 0 ? i + 1 : Math.min(above + 1, next[j - 1] + 1, row[j - 1] + (letter === b[j - 1] ? 0 : 1)))
        return next
      }, []),
    Array.from({ length: b.length + 1 }, (_, j) => j),
  )[b.length]
}
