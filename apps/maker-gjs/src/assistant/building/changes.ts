import { Asked } from '../asked.ts'
import { Faults, isRecord, refuse, shown } from './faults.ts'
import { change } from './change.ts'
import { item } from './items.ts'
import { move, remove } from './moving.ts'
import { paint } from './painting.ts'
import { person } from './people.ts'
import { task } from './tasks.ts'
import { thing } from './things.ts'
import type { ChangeKind, Work } from './work.ts'

/** Every kind of change, by the field that names what it is about. */
export const KINDS: Readonly<Record<string, ChangeKind>> = {
  person,
  thing,
  item,
  task,
  paint,
  change,
  move,
  remove,
}

/** Does all of `changes` to the copy of the game, or refuses with everything that is wrong with them. */
export function workOut(changes: readonly unknown[], work: Work): void {
  const faults = new Faults()
  const rests = changes.map((entry, i) => faults.try(() => begin(entry, `changes[${i}]`, work)))
  for (const rest of rests) if (rest) faults.try(rest)
  faults.end()
}

function begin(entry: unknown, at: string, work: Work): () => void {
  const names = Object.keys(KINDS)
  const [kind, ...more] = isRecord(entry) ? names.filter((name) => entry[name] !== undefined) : []
  if (!kind || more.length > 0)
    return refuse(at, `expected one of ${names.join(', ')} in a change, not ${shown(entry)}`)
  return KINDS[kind].begin(new Asked(entry, [kind, ...fieldsOf(KINDS[kind])], at), work)
}

const fieldsOf = ({ fields, takes = [] }: ChangeKind): string[] => [
  ...new Set([...Object.keys(fields), ...takes.flatMap((one) => fieldsOf(KINDS[one]))]),
]
