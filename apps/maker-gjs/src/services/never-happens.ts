import {
  type ActionData,
  type Condition,
  endBefore,
  rawNamedBodies,
  type RoutineEnds,
  routineEndsIn,
} from '@pixelrpg/engine'
import type { ActionPlace, PathStep } from '@pixelrpg/gjs'

import type { CheckupLink } from './checkup/row.ts'
import { follows } from './condition-follows.ts'
import { firstStep } from './link-row.ts'
import { ownLists } from './own-lists.ts'
import { type UsageOwnerRow, type UsageOwnersInput, usageOwnerLookup } from './usage-owner.model.ts'

/** Who has a list with a step that never happens, and where to change it. */
export interface NeverHappens {
  readonly owner: Pick<UsageOwnerRow, 'ownerKind' | 'ownerName'>
  readonly mapName?: string | null
  readonly link: CheckupLink | null
}

/**
 * Everybody whose list goes on behind a step that takes the hero away or ends
 * the game, each once. Not for "Stop here": that step says what it does, and
 * putting it in front of others is a way to keep them for later.
 */
export function neverHappens(input: UsageOwnersInput): NeverHappens[] {
  const routineEnds = routineEndsIn(input.project.routines ?? [])
  const isCutOff = (_action: ActionData, list: readonly ActionData[], index: number): boolean => {
    const end = endBefore(list, index, routineEnds)
    return !!end && end.type !== 'stop'
  }
  return ownersWith(input, (lists) => firstStep(lists, isCutOff))
}

/**
 * Everybody with an "if" that is never so when it is asked, each once: one
 * further up asks the same or less, and whenever that is so, this one is passed
 * over. Only where nothing can happen between the two.
 */
export function neverTheirTurn(input: UsageOwnersInput): NeverHappens[] {
  const routineEnds = routineEndsIn(input.project.routines ?? [])
  return ownersWith(input, (lists) => {
    for (const list of lists) {
      const found = passedOver(list, [], [], routineEnds)
      if (found) return found
    }
    return null
  })
}

/** The first "if" in `list` that is not so because one of `not`, which are not so when the list begins, would be so, too. */
function passedOver(
  list: readonly ActionData[],
  not: readonly Condition[],
  path: readonly PathStep[],
  routineEnds: RoutineEnds,
): ActionPlace | null {
  let known = not
  for (const step of list) {
    if (step.type === 'if' && known.some((above) => follows(above, step.condition))) return { path, action: step.id }
    for (const { body, list: inner } of rawNamedBodies(step)) {
      if (!Array.isArray(inner)) continue
      const before = step.type !== 'if' ? [] : body === 'otherwise' ? [...known, step.condition] : known
      const found = passedOver(inner as ActionData[], before, [...path, { action: step.id, body }], routineEnds)
      if (found) return found
    }
    known = step.type === 'if' && goesOnOnlyIfNot(step, routineEnds) ? [...known, step.condition] : []
  }
  return null
}

/** Whether what comes after `step` runs only when it was not so, and at once. */
function goesOnOnlyIfNot(step: ActionData & { type: 'if' }, routineEnds: RoutineEnds): boolean {
  if (step.once || (step.otherwise?.length ?? 0) > 0) return false
  return endBefore(step.then, step.then.length, routineEnds) !== undefined
}

function ownersWith(
  input: UsageOwnersInput,
  find: (lists: readonly ActionData[][]) => ActionPlace | null,
): NeverHappens[] {
  const ownerOf = usageOwnerLookup(input)
  return [...ownLists(input)].flatMap(({ place, lists }) => {
    const step = find(lists)
    if (!step) return []
    const { ownerKind, ownerName, mapName, link } = ownerOf(place)
    return [
      {
        owner: { ownerKind, ownerName },
        mapName,
        link: link && { ...link, row: { kind: 'step' as const, place: step } },
      },
    ]
  })
}
