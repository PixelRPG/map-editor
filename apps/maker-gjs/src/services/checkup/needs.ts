import type { FlagNeverSet } from '../flags-never-set.ts'
import type { GoldKeeper } from '../gold-in-vain.ts'
import type { ItemNobodyGives } from '../items-nobody-gives.ts'
import type { LostTaskRef } from '../lost-task-refs.ts'
import type { TooManyAskedFor } from '../people-asked-for.ts'
import type { EndFinding } from '../reach/end-finding.ts'
import type { TaskNeverDone } from '../tasks-never-done.ts'
import type { TooFewKeys } from '../too-few-keys.ts'
import type { UsageOwnerRow } from '../usage-owner.model.ts'
import type { CheckupRow } from './row.ts'
import { CHECKUP_MAX_ROWS_PER_KIND, ifSeveral, type MapNames, moreRow, ownersRow, placedRow } from './rows.ts'

/** What tasks, gates and people wait for: items, coins, flags, tasks, answers and other people. */
export interface NeedsInput {
  /** What tasks ask about in vain (`lostTaskRefs`). */
  readonly lostTaskRefs?: Iterable<LostTaskRef>
  /** Tasks nothing ever ticks off (`tasksNeverDone`). */
  readonly tasksNeverDone?: Iterable<TaskNeverDone>
  /** Items that are asked for and that nobody gives (`itemsNobodyGives`). */
  readonly itemsNobodyGives?: readonly ItemNobodyGives[]
  /** Items that more gates use up than there are (`tooFewKeys`). */
  readonly tooFewKeys?: readonly TooFewKeys[]
  /** Who wants gold nobody can get (`goldInVain`). */
  readonly goldInVain?: readonly GoldKeeper[]
  /** What waits for coins nobody can get (`askForGoldInVain`). */
  readonly askForGoldInVain?: readonly UsageOwnerRow[]
  /** Lists and states that ask about somebody who is gone (`askForNobody`). */
  readonly askForNobody?: readonly UsageOwnerRow[]
  /** Lists and states that wait for somebody who stands on no map (`askForAbsent`). */
  readonly askForAbsent?: readonly UsageOwnerRow[]
  /** Who waits for a value that no step gives a flag (`flagsNeverSet`). */
  readonly flagsNeverSet?: readonly FlagNeverSet[]
  /** What waits for more to play than can (`askForTooMany`). */
  readonly askForTooMany?: TooManyAskedFor | null
  /** Lists and states that ask about a task that is gone (`askForGoneTasks`). */
  readonly askForGoneTasks?: readonly UsageOwnerRow[]
  /** Lists and states that ask about a question or an answer that is gone (`askForGoneAnswers`). */
  readonly askForGoneAnswers?: readonly UsageOwnerRow[]
}

export function needRows(input: NeedsInput, names: MapNames, end: EndFinding | null): CheckupRow[] {
  return [
    ...taskRows(input),
    ...ungivenRows((input.itemsNobodyGives ?? []).filter(({ itemName }) => itemName !== end?.itemName)),
    ...tooFewKeysRows(input.tooFewKeys ?? []),
    ...placedRow('gold-in-vain', (input.goldInVain ?? []).map(names.place)),
    ...ownersRow('asks-for-gold', input.askForGoldInVain),
    ...ownersRow('asks-for-nobody', input.askForNobody),
    ...ownersRow('asks-for-absent', input.askForAbsent),
    ...waitsRow(input.flagsNeverSet, [end?.row, end?.shut]),
    ...tooManyRow(input.askForTooMany),
    ...ownersRow('asks-for-gone-task', input.askForGoneTasks),
    ...ownersRow('asks-for-gone-answer', input.askForGoneAnswers),
  ]
}

function taskRows({ lostTaskRefs = [], tasksNeverDone = [] }: NeedsInput): CheckupRow[] {
  const linkTo = (taskId: string) => ({ action: 'win.edit-task', target: taskId })
  const lost = [...lostTaskRefs].map(
    ({ taskId, title, kind, refId }): CheckupRow => ({
      id: `task-lost-ref:${taskId}:${kind}:${refId}`,
      fact: { kind: 'task-lost-ref', title, ref: kind, refId },
      severity: 'problem',
      link: linkTo(taskId),
    }),
  )
  const neverDone = [...tasksNeverDone]
  const rows = neverDone.slice(0, CHECKUP_MAX_ROWS_PER_KIND).map(
    ({ taskId, title, itemNobodyGives }): CheckupRow => ({
      id: `task-never-done:${taskId}`,
      fact: { kind: 'task-never-done', title, ...(itemNobodyGives && { itemNobodyGives }) },
      severity: 'problem',
      link: linkTo(taskId),
    }),
  )
  const places = neverDone.map(
    ({ taskId, title }): UsageOwnerRow => ({
      ownerKind: 'task',
      ownerName: title,
      mapName: null,
      link: linkTo(taskId),
    }),
  )
  return [...lost, ...rows, ...moreRow('more-tasks-never-done', 'problem', places)]
}

/** By the item, where it is asked for first: that is what one looks for. */
const byItem = (itemName: string, { mapName, link }: UsageOwnerRow): UsageOwnerRow => ({
  ownerKind: 'thing',
  ownerName: itemName,
  mapName,
  link,
})

/** Hints: what waits for it need not be on the way to the end. */
function ungivenRows(ungiven: readonly ItemNobodyGives[]): CheckupRow[] {
  const rows = ungiven.slice(0, CHECKUP_MAX_ROWS_PER_KIND).map(({ itemName, askers }): CheckupRow => {
    const [asker, ...others] = askers
    return {
      id: `item-nobody-gives:${itemName}`,
      fact: { kind: 'item-nobody-gives', itemName, asker, others: others.length },
      severity: 'hint',
      link: asker.link,
      ...ifSeveral(askers),
    }
  })
  const places = ungiven.map(({ itemName, askers }) => byItem(itemName, askers[0]))
  return [...rows, ...moreRow('more-items-nobody-gives', 'hint', places)]
}

/** Hints: that only one of two gates can be opened can be meant. */
function tooFewKeysRows(tooFewKeys: readonly TooFewKeys[]): CheckupRow[] {
  const rows = tooFewKeys.slice(0, CHECKUP_MAX_ROWS_PER_KIND).map(
    ({ itemName, count, gates }): CheckupRow => ({
      id: `too-few-keys:${itemName}`,
      fact: { kind: 'too-few-keys', itemName, count, gates: gates.length },
      severity: 'hint',
      link: gates[0].link,
      ...ifSeveral(gates),
    }),
  )
  const places = tooFewKeys.map(({ itemName, gates }) => byItem(itemName, gates[0]))
  return [...rows, ...moreRow('more-too-few-keys', 'hint', places)]
}

/** Everybody who waits for what no step gives a flag, but those of `told`: another row says it of them already. */
function waitsRow(waiting: readonly FlagNeverSet[] = [], told: readonly (CheckupRow | undefined)[]): CheckupRow[] {
  const placeOf = (link: CheckupRow['link'] | undefined) => link && JSON.stringify([link.action, link.target])
  const places = new Set(told.map((row) => placeOf(row?.link)))
  const left = waiting.filter(({ asker }) => !asker.link || !places.has(placeOf(asker.link)))
  const [first, ...others] = left
  if (!first) return []
  const { asker: owner, flagName, isChanged } = first
  const fact = { kind: 'waits-in-vain', owner, flagName, isChanged, others: others.length } as const
  return [{ id: fact.kind, fact, severity: 'hint', link: owner.link, ...ifSeveral(left.map(({ asker }) => asker)) }]
}

function tooManyRow(asked: TooManyAskedFor | null | undefined): CheckupRow[] {
  if (!asked) return []
  const { owners, atLeast, players } = asked
  const [owner, ...others] = owners
  const fact = { kind: 'asks-for-too-many', owner, atLeast, players, others: others.length } as const
  return [{ id: fact.kind, fact, severity: 'hint', link: owner.link, ...ifSeveral(owners) }]
}
