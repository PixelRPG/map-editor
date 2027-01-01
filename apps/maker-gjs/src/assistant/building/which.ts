import type { Asked } from '../asked.ts'
import { refuse } from './faults.ts'
import type { NamedKind, Names } from './names.ts'
import { namesLike } from './near-words.ts'
import { isAnybodyCalled, refuseNameAndPlace } from './whom.ts'

/** People and things are looked for together, on the maps as well. */
export type Meanable = 'somebody' | Exclude<NamedKind, 'person' | 'thing'>

const wordFor = (kind: Meanable) => (kind === 'somebody' ? 'person or thing' : kind)

interface Among {
  /** The kinds a name may be of here. */
  readonly kinds: readonly Meanable[]
  /** Whether all that was written can be said of one of them. */
  fits?(kind: Meanable): boolean
}

/** What of all in the game the field `key` names. The flour in the bag and the flour on the table often have one name. */
export function kindMeant(asked: Asked, key: string, names: Names, { kinds, fits = () => true }: Among): Meanable {
  const name = asked.neededText(key)
  const words = kinds.flatMap((kind) => (kind === 'somebody' ? ['person', 'thing'] : [kind]))
  const said = asked.oneOf('kind', words)
  if (said) return said === 'person' || said === 'thing' ? 'somebody' : (said as Meanable)
  if (asked.has('at')) return 'somebody'
  // The doors to a map are mostly called as it is, and "at" says that one of them is meant.
  const map = kinds.includes('map') ? names.find('map', name) : undefined
  const called = kinds.filter((kind) =>
    kind === 'somebody' ? isAnybodyCalled(name, names, map) : names.isCalled(kind, name),
  )
  const fitting = called.filter(fits)
  const [only, ...others] = fitting.length > 0 ? fitting : called
  if (only && others.length === 0) return only
  if (only) {
    const all = [only, ...others].map(wordFor)
    return refuse(
      asked.nameOf(key),
      `several are called "${name}": ${all.join(', ')}. Say which with "kind", as "${all.at(-1)}"`,
    )
  }
  if (kinds.includes('somebody')) refuseNameAndPlace(name, asked.nameOf(key), names)
  const known = kinds.flatMap((kind) =>
    kind === 'somebody' ? [...names.all('person'), ...names.all('thing')] : names.all(kind),
  )
  return refuse(asked.nameOf(key), `there is nobody and nothing called "${name}". There are: ${namesLike(name, known)}`)
}
