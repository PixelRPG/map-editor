import {
  type ActionData,
  blockBodies,
  type ComponentData,
  type Condition,
  type EntityDefinition,
  type GameProjectData,
  heroIds,
  placementOwner,
  presenceCondition,
  resolvePlacementDefinition,
} from '@pixelrpg/engine'

import { componentsOf, type OwnLists, ownLists, withLists } from './own-lists.ts'
import type { UsageOwnersInput } from './usage-owner.model.ts'

export interface InGameInput extends UsageOwnersInput {
  readonly project: UsageOwnersInput['project'] &
    Partial<Pick<GameProjectData, 'maps' | 'playerActorId' | 'moreHeroes'>>
}

export interface ListsInGame extends OwnLists {
  /** When each of its states is on, and under `null` when it is there at all. */
  readonly whens: readonly { readonly state: string | null; readonly when: Condition }[]
}

/**
 * What a player can meet: everything on a map as it is there, the hero, what
 * using an item does, and the routines somebody of those calls. Something in
 * the Library that stands on no map gives nothing and asks for nothing.
 */
export function listsInGame(input: InGameInput): ListsInGame[] {
  const { project, maps } = input
  const library = project.entityLibrary ?? []
  // Who stands on a map that did not open is not known, so there everybody counts.
  if (!knowsEveryMap(input)) return [...ownLists(input)].map((lists) => ({ ...lists, whens: [] }))

  const nowhere = { mapId: null, placementId: null }
  const found: ListsInGame[] = maps.flatMap(({ id: mapId, objectPlacements = [] }) =>
    objectPlacements.flatMap((placement) => {
      const thing = resolvePlacementDefinition(placement, library)
      if (!thing) return []
      return { place: { mapId, placementId: placement.id, owner: placementOwner(placement) }, ...partsOf(thing) }
    }),
  )
  const heroes = heroIds(project)
  for (const hero of library.filter(({ id }) => heroes.has(id))) {
    found.push({ place: { ...nowhere, owner: { kind: 'thing', id: hero.id } }, ...partsOf(hero) })
  }
  for (const { id, use } of project.items ?? []) {
    if (use) {
      found.push({
        place: { ...nowhere, owner: { kind: 'item', id } },
        components: [],
        lists: [use.actions],
        whens: [],
      })
    }
  }
  const waiting = new Map((project.routines ?? []).map(({ id, actions }) => [id, actions]))
  // The list grows while it is read: a routine can call another one.
  for (const { lists } of found) {
    for (const id of lists.flatMap(callsIn)) {
      const actions = waiting.get(id)
      if (!actions) continue
      waiting.delete(id)
      found.push({ place: { ...nowhere, owner: { kind: 'routine', id } }, components: [], lists: [actions], whens: [] })
    }
  }
  return found
}

/** Whether every map of the project is open, so that what nobody does is certain. */
export function knowsEveryMap({ project, maps }: InGameInput): boolean {
  const open = new Set(maps.map(({ id }) => id))
  return (project.maps ?? []).every(({ id }) => open.has(id))
}

/** The items somebody in the game gives, sells or drops. */
export function itemsGiven(inGame: readonly OwnLists[]): Set<string> {
  const given = new Set<string>()
  const gives = (id: string) => given.add(id)
  const visit = (action: ActionData): void => {
    if (action.type === 'give-item') gives(action.itemId)
    for (const body of blockBodies(action)) body.forEach(visit)
  }
  for (const { components, lists } of inGame) {
    for (const list of lists) list.forEach(visit)
    for (const component of components) itemsOf(component).forEach(gives)
  }
  return given
}

/** What a component gives, sells or drops. */
export function itemsOf({ type, itemId, dropItemId, breaks, stock }: ComponentData): string[] {
  const ids =
    type === 'item'
      ? [itemId]
      : type === 'hostile' || (type === 'carriable' && breaks === true)
        ? [dropItemId]
        : type === 'shop' && Array.isArray(stock)
          ? stock.map((line) => line?.itemId)
          : []
  return ids.filter((id): id is string => typeof id === 'string' && id !== '')
}

const partsOf = (thing: EntityDefinition) => ({
  ...withLists(componentsOf(thing)),
  whens: [
    ...[presenceCondition(thing.components)].flatMap((when) => (when ? { state: null, when } : [])),
    ...(thing.states ?? []).flatMap(({ id, when }) => (when ? { state: id, when } : [])),
  ],
})

const callsIn = (list: readonly ActionData[]): string[] =>
  list.flatMap((action) =>
    action.type === 'call-routine' ? action.routineId : blockBodies(action).flatMap((body) => callsIn(body)),
  )
