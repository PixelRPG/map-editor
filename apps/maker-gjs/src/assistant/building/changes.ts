import { Asked } from '../asked.ts'
import { begin as beginning } from './beginning.ts'
import { Faults, isRecord, refuse, shown } from './faults.ts'
import { change } from './change.ts'
import { item } from './items.ts'
import { door } from './doors.ts'
import { takeMapsAway } from './maps-that-go.ts'
import { isHouseMeant } from './move-house.ts'
import { move, remove } from './moving.ts'
import { map, placeInWorld } from './new-maps.ts'
import { paint } from './painting.ts'
import { picture } from './picture-moves.ts'
import { person } from './people.ts'
import { layRounds } from './rounds.ts'
import { task } from './tasks.ts'
import { thing } from './things.ts'
import type { ChangeKind, Work } from './work.ts'

/**
 * Every kind of change, by the field that names what it is about. They are begun
 * in this order: a map is there, and has its size, before it is painted, and is
 * painted before a door is put into a wall of it.
 */
export const KINDS: Readonly<Record<string, ChangeKind>> = {
  map,
  change,
  paint,
  door,
  begin: beginning,
  person,
  thing,
  item,
  task,
  picture,
  move,
  remove,
}

/** Does all of `changes` to the copy of the game, or refuses with everything that is wrong with them. */
export function workOut(changes: readonly unknown[], work: Work): void {
  const faults = new Faults()
  const begun = changes
    .map((entry, i) => ({
      entry,
      i,
      turn: isRecord(entry) ? turnOf(entry) : -1,
    }))
    .sort((a, b) => a.turn - b.turn)
    .map(({ entry, i }) => ({ i, rest: faults.try(() => begin(entry, `changes[${i}]`, work)) }))
  for (const { rest } of begun.sort((a, b) => a.i - b.i)) if (rest) faults.try(rest)
  // What a round meets is known only with all else in its place.
  if (faults.areNone) faults.try(() => layRounds(work))
  takeMapsAway(work, faults)
  faults.end()
  placeInWorld(work.names.draft)
}

const NAMES = Object.keys(KINDS)

/** A house is moved among what is painted, in the order of the call: a path goes to where it is by then. */
function turnOf(entry: Record<string, unknown>): number {
  const name = NAMES.findIndex((one) => entry[one] !== undefined)
  return NAMES[name] === 'move' && isHouseMeant(entry.move) ? NAMES.indexOf('paint') : name
}

function begin(entry: unknown, at: string, work: Work): () => void {
  const [kind, ...more] = isRecord(entry) ? NAMES.filter((name) => entry[name] !== undefined) : []
  if (!kind || more.length > 0)
    return refuse(at, `expected one of ${NAMES.join(', ')} in a change, not ${shown(entry)}`)
  return KINDS[kind].begin(new Asked(entry, [kind, ...fieldsOf(KINDS[kind])], at), work)
}

const fieldsOf = ({ fields, takes = [] }: ChangeKind): string[] => [
  ...new Set([...Object.keys(fields), ...takes.flatMap((one) => fieldsOf(KINDS[one]))]),
]
