import { type ActionData, type EntityDefinition, type GameProjectData, type LocalizedText } from '@pixelrpg/engine'
import {
  type DoorLock,
  isLockedByHand,
  itemAskedFor,
  listOf,
  lockedLike,
  lockOf,
  staysOpen,
  switchAskedFor,
} from '@pixelrpg/gjs/door-lock'

import { gateActions, openFlag, switchActions } from '../../services/new-thing.ts'
import type { Asked } from '../asked.ts'
import { refuse } from './faults.ts'
import type { Names } from './names.ts'
import { meant } from './near-words.ts'
import { withPart } from './traits.ts'
import { readWhen } from './when.ts'

/** What locks a door, with what help says of each. */
export const LOCK_FIELDS = {
  locked:
    'what opens it: an item, "Cellar key", which is used up, or what the game remembers, "the bridge stands". false and it opens for everybody',
  say: 'what one reads at it while it is locked; without it that it is locked, and what one needs',
} as const

export const asksForLock = (asked: Asked): boolean => asked.has('locked') || asked.has('say')

/** `door` with the lock the maker gives one, see `door-lock.model.ts`; only what was asked for changes. */
export function withLock(door: EntityDefinition, asked: Asked, names: Names): EntityDefinition {
  const old = lockOf(door)
  const at = asked.nameOf(asked.has('locked') ? 'locked' : 'say')
  if (isLockedByHand(door)) refuse(at, `"${door.name}" asks for an item in a talk of its own. Change that "talk"`)
  const opened = old ? withList(door, old.inside) : door
  const words = asked.has('say') ? names.draft.words(asked.value('say'), asked.nameOf('say')) : wordsOf(door, old)
  if (asked.value('locked') === false) {
    return asked.has('say') ? refuse(asked.nameOf('say'), 'is for a door that is locked') : opened
  }
  if (!asked.has('locked') && !old) refuse(at, 'is for a door that is locked: "locked" says what opens it')
  const opener = asked.has('locked') ? openerAsked(asked.value('locked'), at, names) : openerOf(old)
  const block = lockedLike(listOf(opened), gateFor(opener, !staysOpen(opened), names), !staysOpen(opened))
  if (!block) return refuse(at, 'this door cannot be locked')
  const otherwise = (block.otherwise ?? []).map((step) =>
    words !== undefined && step.type === 'show-text' ? { ...step, text: words } : step,
  )
  return withList(opened, [{ ...block, otherwise }])
}

/** An item that is used up, or what the game remembers. */
type Opener = { readonly itemId: string } | { readonly flag: string }

const openerOf = (lock: DoorLock | null): Opener =>
  lock?.itemId ? { itemId: lock.itemId } : { flag: lock?.switchFlag ?? '' }

function openerAsked(value: unknown, at: string, names: Names): Opener {
  const isItem = typeof value === 'string' && names.isCalled('item', value)
  if (typeof value === 'string' && !isItem && !names.isCalled('memory', value)) {
    const like = meant(value, names.all('item'))
    if (like) refuse(at, `there is no item "${value}", but "${like}". For what the game remembers take other words`)
  }
  const when = readWhen(isItem ? { has: value } : value, at, names)
  const [itemId, flag] = [itemAskedFor(when), switchAskedFor(when)]
  if (itemId !== null && !('qty' in when && when.qty !== 1)) return { itemId }
  return flag === null
    ? refuse(at, 'takes one item or one thing the game remembers. "only_while" takes anything a "when" does')
    : { flag }
}

/** What a gate for it does, as the maker has it. */
function gateFor(opener: Opener, mustRemember: boolean, { draft: { data } }: Names): readonly ActionData[] {
  if ('flag' in opener) return switchActions(opener.flag)
  const store = {
    flags: () => data.flags ?? [],
    upsertFlag: (flag: NonNullable<GameProjectData['flags']>[number]) => {
      data.flags = [...(data.flags ?? []), flag]
    },
  }
  return gateActions(data, opener.itemId, mustRemember ? openFlag(store, (name) => name) : undefined)
}

function wordsOf(door: EntityDefinition, lock: DoorLock | null): LocalizedText | undefined {
  const [question] = listOf(door)
  const words = lock && question?.type === 'if' ? question.otherwise?.[0] : undefined
  return words?.type === 'show-text' ? words.text : undefined
}

const withList = (door: EntityDefinition, actions: readonly ActionData[]): EntityDefinition =>
  withPart(door, { type: 'actions', actions: [...actions] })

/** What opens a door that is locked, for whoever reads a map in letters. */
export function lockedTold(entity: EntityDefinition, { items = [], flags = [] }: GameProjectData): string[] {
  const lock = lockOf(entity)
  if (!lock) return []
  const { itemId, switchFlag } = lock
  const item = items.find(({ id }) => id === itemId)?.name
  const name = item === undefined ? itemId : typeof item === 'string' ? item : Object.values(item)[0]
  return [
    itemId === null
      ? `is locked until "${flags.find(({ id }) => id === switchFlag)?.name ?? switchFlag}"`
      : `is locked and takes "${name}"`,
  ]
}
