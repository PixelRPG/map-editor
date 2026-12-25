import type { Overruled } from '@pixelrpg/engine'

/** The keys of what a person types; anything else is a choice, whose value says nothing to them. */
const WORDS: ReadonlySet<string> = new Set([
  'name',
  'names',
  'title',
  'note',
  'text',
  'lines',
  'speaker',
  'author',
  'version',
  'description',
  'license',
  'url',
])

/** A line of a dialogue in one language has the number and the language behind the key. */
const isInWords = (path: readonly string[]) =>
  path.slice(-3).some((key) => WORDS.has(key) || key.startsWith('gameTitle.'))

export function isAboutWords({ path, was, next }: Overruled): boolean {
  return typeof was === 'string' && was !== '' && (next === undefined || typeof next === 'string') && isInWords(path)
}

/** What a person wrote with an edit: the texts among its `changes`, or among all of a `whole` new thing. */
export function textsOf(changes: readonly Overruled[] | undefined, whole: unknown): string[] {
  return changes ? changes.flatMap(({ path, next }) => textsIn(next, path)) : textsIn(whole, [])
}

function textsIn(value: unknown, path: readonly string[]): string[] {
  if (typeof value === 'string') return value !== '' && isInWords(path) ? [value] : []
  if (typeof value !== 'object' || value === null) return []
  return Object.entries(value).flatMap(([key, one]) => textsIn(one, [...path, key]))
}

/** So many texts are remembered: a friend who writes over one does it soon after. */
const MAX_RECENT = 200

/** What was written here lately. Only of these words it is news that a friend wrote over them. */
export class RecentWords {
  private readonly written: string[] = []

  /** `texts`: what a person wrote, one entry for each field. */
  add(texts: readonly string[]): void {
    this.written.push(...texts)
    this.written.splice(0, this.written.length - MAX_RECENT)
  }

  has(words: string): boolean {
    return this.written.includes(words)
  }
}
