import { Refusal } from './tool.ts'

interface Named {
  readonly id: string
  readonly name?: unknown
  /** The name in other languages, where `name` is the one in the first. */
  readonly names?: unknown
}

/** A name in each language it has. */
function namesOf({ name, names }: Named): string[] {
  return [name, names].flatMap((one) => {
    const all = typeof one === 'object' && one !== null ? Object.values(one) : [one]
    return all.filter((text): text is string => typeof text === 'string')
  })
}

/** So many names are told when none fits. */
const TOLD = 40

/**
 * The one somebody means, by its id or by its name in whatever case. Refuses a
 * name two of them have, for a guess would be the wrong one half of the time.
 */
export function oneNamed<T extends Named>(what: string, list: readonly T[] | undefined, text: string): T {
  const all = list ?? []
  const byId = all.find(({ id }) => id === text)
  if (byId) return byId
  const word = text.trim().toLowerCase()
  const found = all.filter((one) => [one.id, ...namesOf(one)].some((name) => name.toLowerCase() === word))
  if (found.length === 1) return found[0]
  const told = (found.length > 1 ? found : all).slice(0, TOLD).map(called).join(', ') || 'none'
  if (found.length > 1) throw new Refusal(`"${text}" is the name of several: ${told}. Take the id.`)
  const rest = all.length > TOLD ? `, and ${all.length - TOLD} more` : ''
  throw new Refusal(`The game has no ${what} "${text}". It has: ${told}${rest}.`)
}

/** `village (Village)`, or the id alone where the name says no more. */
export function called(one: Named): string {
  const [own] = namesOf(one)
  const { id } = one
  return own && own.toLowerCase() !== id.toLowerCase() ? `${id} (${own})` : id
}
