import { type ActionData, blockBodies, type ConditionLeaf, type FlagData, type FlagValue } from '@pixelrpg/engine'

import { type Asker, waitInVain } from './items-nobody-gives.ts'
import { flagCan, type FlagsPossible } from './leaf-can.ts'
import { type InGameInput, knowsEveryMap, type ListsInGame, listsInGame } from './lists-in-game.ts'
import { type UsageOwnerRow, usageOwnerLookup } from './usage-owner.model.ts'

/** Who waits for a flag that no step of the game sets. */
export interface FlagNeverSet {
  readonly flagName: string
  /** The question, the state or the "only there when" that waits for it. */
  readonly asker: UsageOwnerRow
}

export interface FlagsNeverSetInput extends InGameInput {
  readonly project: InGameInput['project'] & { readonly flags?: readonly FlagData[] }
}

/** Every value the steps of the game can give its flags, wherever that happens. */
export function flagsReached(
  flags: readonly FlagData[],
  inGame: readonly Pick<ListsInGame, 'lists'>[],
): FlagsPossible & { readonly values: ReadonlyMap<string, ReadonlySet<FlagValue>> } {
  const values = new Map(flags.map(({ id, initial }) => [id, new Set<FlagValue>([initial])]))
  const counted = new Set<string>()
  const visit = (action: ActionData): void => {
    if (action.type === 'set-flag') values.get(action.flag)?.add(action.value)
    else if (action.type === 'change-counter') counted.add(action.flag)
    for (const body of blockBodies(action)) body.forEach(visit)
  }
  for (const { lists } of inGame) for (const list of lists) list.forEach(visit)
  return { values, counted }
}

/**
 * Who waits in vain for a flag, because no step sets it to anything else than
 * it is at the start. One that only never gets the right value is left out: the
 * words for it would be guessed. A task has a row of its own (`tasksNeverDone`).
 */
export function flagsNeverSet(input: FlagsNeverSetInput): FlagNeverSet[] {
  if (!knowsEveryMap(input)) return []
  const flags = input.project.flags ?? []
  const inGame = listsInGame(input)
  const reached = flagsReached(flags, inGame)
  const missed = (leaf: ConditionLeaf): string | null =>
    'flag' in leaf && reached.values.get(leaf.flag)?.size === 1 && !flagCan(leaf, reached) ? leaf.flag : null

  const names = new Map(flags.map(({ id, name }) => [id, name]))
  const ownerOf = usageOwnerLookup(input)
  const rowOf = ({ place, row }: Asker): UsageOwnerRow => {
    const owner = ownerOf(place)
    return { ...owner, link: owner.link && { ...owner.link, row } }
  }
  return [...waitInVain(inGame, missed)].flatMap(([id, askers]) =>
    askers.map((asker) => ({ flagName: names.get(id) || id, asker: rowOf(asker) })),
  )
}
