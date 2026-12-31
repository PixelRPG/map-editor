import {
  type ActionData,
  type Condition,
  type ConditionLeaf,
  conditionLeaves,
  effectiveLanguages,
  rawNamedBodies,
  resolveText,
} from '@pixelrpg/engine'

import type { PathStep } from '@pixelrpg/gjs'

import { conditionCan } from './condition-can.ts'
import type { LinkRow } from './link-row.ts'
import { type InGameInput, itemsGiven, knowsEveryMap, type ListsInGame, listsInGame } from './lists-in-game.ts'
import { type UsageOwnerRow, type UsagePlace, usageOwnerLookup } from './usage-owner.model.ts'

/** An item that is asked for and that nobody in the game has to give. */
export interface ItemNobodyGives {
  /** The item's name in the project's own language. */
  readonly itemName: string
  /** Who asks for it, each place once, with the way to where it asks. */
  readonly askers: readonly UsageOwnerRow[]
}

/** Who asks, and in which row of their page. */
export interface Asker {
  readonly place: UsagePlace
  readonly row: LinkRow
}

/**
 * The items a lock, a question, a state or somebody who is only there then waits for in vain, because whoever
 * gave them is on no map any more, or never was. Only what is certain is
 * named: a question another answer can open is left alone. A task that waits
 * for one has a row of its own (`tasksNeverDone`).
 */
export function itemsNobodyGives(input: InGameInput): ItemNobodyGives[] {
  if (!knowsEveryMap(input)) return []
  const inGame = listsInGame(input)
  const given = itemsGiven(inGame)
  const items = new Map((input.project.items ?? []).map((item) => [item.id, item]))
  // An item that is gone altogether is no item somebody could give.
  const askers = asksInVain(inGame, (id) => items.has(id) && !given.has(id))

  const { default: locale } = effectiveLanguages(input.project.languages)
  const ownerOf = usageOwnerLookup(input)
  return [...askers].map(([itemId, places]) => ({
    itemName: resolveText(items.get(itemId)?.name ?? itemId, locale, locale),
    askers: places.map(({ place, row }) => {
      const owner = ownerOf(place)
      return { ...owner, link: owner.link && { ...owner.link, row } }
    }),
  }))
}

/** Who waits for an item for good while `isMissing` says that nobody has it to give, by item; each place once. */
export function asksInVain(
  inGame: readonly ListsInGame[],
  isMissing: (itemId: string) => boolean,
): Map<string, readonly Asker[]> {
  return waitInVain(inGame, (leaf) => ('itemId' in leaf && isMissing(leaf.itemId) ? leaf.itemId : null))
}

/**
 * Who waits for good for something that never comes, by what `missed` calls it; each place once.
 * `missed` says `null` of whatever can come true. What another answer can open is left out.
 */
export function waitInVain(
  inGame: readonly ListsInGame[],
  missed: (leaf: ConditionLeaf) => string | null,
): Map<string, readonly Asker[]> {
  const askers = new Map<string, Map<string, Asker>>()
  const ask = (condition: Condition, place: UsagePlace, row: LinkRow): void => {
    if (conditionCan(condition, (leaf) => missed(leaf) === null)) return
    for (const leaf of conditionLeaves(condition)) {
      const what = missed(leaf)
      if (what === null) continue
      const places = askers.get(what) ?? new Map<string, Asker>()
      const key = JSON.stringify(place)
      if (!places.has(key)) places.set(key, { place, row })
      askers.set(what, places)
    }
  }
  const visit = (place: UsagePlace, list: readonly ActionData[], path: readonly PathStep[] = []): void => {
    for (const action of list) {
      if (action.type === 'if') ask(action.condition, place, { kind: 'step', place: { path, action: action.id } })
      for (const { body, list: inner } of rawNamedBodies(action))
        if (Array.isArray(inner)) visit(place, inner, [...path, { action: action.id, body }])
    }
  }
  for (const { place, lists, whens } of inGame) {
    for (const { state, when } of whens)
      ask(when, place, state === null ? { kind: 'presence' } : { kind: 'state', state })
    for (const list of lists) visit(place, list)
  }
  return new Map([...askers].map(([what, places]) => [what, [...places.values()]]))
}
