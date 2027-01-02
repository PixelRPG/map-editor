import {
  findAnswerUsages,
  findFlagUsages,
  findItemUsages,
  findPersonUsages,
  findRoutineUsages,
  findTaskUsages,
  heroIds,
} from '@pixelrpg/engine'

import { needGoneThings } from '../../services/things-steps-need.ts'
import type { UsagePlace } from '../../services/usage-owner.model.ts'
import { type GameFacts, ownersTold } from '../game-facts.ts'
import type { ListName } from '../../services/step-records.ts'
import type { Difference } from './difference.ts'

/** Whoever in the game still names an entry of a list that is gone from `after`. */
function usersOf({ data, maps }: GameFacts): Readonly<Record<ListName, (id: string) => readonly UsagePlace[]>> {
  const [flags, items] = [findFlagUsages(data, maps), findItemUsages(data, maps)]
  const [tasks, routines] = [findTaskUsages(data, maps), findRoutineUsages(data, maps)]
  const [people, answers] = [findPersonUsages(data, maps), findAnswerUsages(data, maps)]
  const isAskedIn = (id: string) => (usage: (typeof answers)[number]) =>
    usage.leaf.askedBy.kind === 'thing' && usage.leaf.askedBy.id === id
  return {
    flags: (id) => flags.get(id) ?? [],
    items: (id) => items.get(id) ?? [],
    tasks: (id) => tasks.filter(({ taskId }) => taskId === id),
    routines: (id) => routines.get(id) ?? [],
    entityLibrary: (id) => [...people.filter(({ entityId }) => entityId === id), ...answers.filter(isAskedIn(id))],
  }
}

/** One sentence for each thing that would be gone while something still needs it. */
export function stillUsed(before: GameFacts, after: GameFacts, { records }: Difference): string[] {
  const gone = records.filter((change) => change.after === null)
  const [users, told] = [usersOf(after), ownersTold(after)]
  const lines = gone.flatMap(({ list, id, before: was }) => {
    const name = nameOf(was, id)
    const owners = told(users[list](id))
    const places = after.maps.filter((map) =>
      map.objectPlacements?.some(({ defId }) => list === 'entityLibrary' && defId === id),
    )
    return [
      ...(owners ? [`"${name}" is still needed by ${owners}.`] : []),
      ...(places.length > 0 ? [`"${name}" still stands in ${places.map((map) => map.id).join(', ')}.`] : []),
      ...(list === 'entityLibrary' && heroIds(after.data).has(id) ? [`"${name}" is who one plays.`] : []),
    ]
  })
  const asks = ({ data, maps }: GameFacts) => needGoneThings({ project: data, maps, characterIds: [] })
  const known = new Set(asks(before).map(({ ownerName }) => ownerName))
  const lost = asks(after).filter(({ ownerName }) => !known.has(ownerName))
  return [
    ...lines,
    ...lost.map(({ ownerName }) => `"${ownerName}" has a step about something that would be gone from its map.`),
  ]
}

function nameOf(entry: unknown, id: string): string {
  const { name, title } = (entry ?? {}) as { name?: unknown; title?: unknown }
  const words = name ?? title
  if (typeof words === 'string') return words
  return typeof words === 'object' && words !== null ? String(Object.values(words)[0] ?? id) : id
}
