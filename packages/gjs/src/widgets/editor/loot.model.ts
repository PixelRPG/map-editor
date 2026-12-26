import { type ActionData, chasesHero, type ComponentData, rawNamedBodies } from '@pixelrpg/engine'

import type { ActionPlace, PathStep } from './action-list-path.model.ts'

/** What the hero gets for beating somebody. */
export interface Loot {
  /** The items its actions give, `''` for one still to choose. */
  readonly itemIds: readonly string[]
  readonly gold: number
  /** What lies there afterwards, but only sometimes. */
  readonly dropItemId: string | null
  /** The first action that gives anything. */
  readonly place: ActionPlace | null
}

const partOf = (components: readonly ComponentData[], wanted: string) =>
  components.find(({ type }) => type === wanted) as ComponentData | undefined

const actionsOf = (components: readonly ComponentData[]) =>
  (partOf(components, 'actions')?.actions ?? []) as readonly ActionData[]

/**
 * What a thing of `components` leaves to who beats it, or `null` for one that
 * is no enemy, and for an enemy one talks to: its actions are that talk.
 */
export function lootOf(components: readonly ComponentData[]): Loot | null {
  const foe = partOf(components, 'hostile')
  if (!foe) return null
  const on = partOf(components, 'trigger')?.on
  const isWaiting = on === undefined || on === 'defeated'
  if (!isWaiting && !(chasesHero(components) && actionsOf(components).length === 0)) return null
  const given = isWaiting ? [...givingSteps(actionsOf(components))] : []
  return {
    itemIds: given.flatMap(({ action }) => (action.type === 'give-item' ? [action.itemId] : [])),
    gold: given.reduce((sum, { action }) => sum + (action.type === 'change-gold' ? action.amount : 0), 0),
    dropItemId: typeof foe.dropItemId === 'string' && foe.dropItemId !== '' ? foe.dropItemId : null,
    place: given[0]?.place ?? null,
  }
}

function* givingSteps(
  list: readonly ActionData[],
  path: readonly PathStep[] = [],
): Generator<{ action: ActionData; place: ActionPlace }> {
  for (const action of list) {
    if (action.type === 'give-item' || (action.type === 'change-gold' && action.amount > 0)) {
      yield { action, place: { path, action: action.id } }
    }
    for (const { body, list: inner } of rawNamedBodies(action)) {
      if (Array.isArray(inner)) yield* givingSteps(inner, [...path, { action: action.id, body }])
    }
  }
}

/** `components` with actions that wait for the defeat: somebody who became an enemy was one to talk to. */
export function waitingForDefeat(components: readonly ComponentData[]): ComponentData[] {
  return components.map((part) =>
    part.type === 'trigger' && part.on !== 'defeated' ? { ...part, on: 'defeated' } : part,
  )
}
