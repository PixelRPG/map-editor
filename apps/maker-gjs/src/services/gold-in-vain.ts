import {
  type ActionData,
  blockBodies,
  canSell,
  type ComponentData,
  effectiveGameSystems,
  findGoldUsages,
  type GameProjectData,
  type ItemDefinition,
  resolvePlacementDefinition,
  resolveStock,
  sellPrice,
} from '@pixelrpg/engine'

import { conditionCan } from './condition-can.ts'
import { type InGameInput, listsInGame } from './lists-in-game.ts'
import { rowsOf } from './people-asked-for.ts'
import type { UsageOwnerRow } from './usage-owner.model.ts'

/** Somebody on a map who wants gold. */
export interface GoldKeeper {
  readonly mapId: string
  readonly placementId: string
  readonly name: string
}

export interface GoldInVainInput extends InGameInput {
  readonly project: InGameInput['project'] & Pick<GameProjectData, 'gameSystems'>
}

type StockLine = { readonly itemId: string; readonly price?: number }

/**
 * The shops and inns on the maps that want gold, in a game where no gold can
 * be got: nobody who is in the game gives any, and no shop buys something the
 * hero can have for nothing. Only what is certain is named; whether the hero ever gets to such a
 * step is not asked.
 */
export function goldInVain(input: GoldInVainInput): GoldKeeper[] {
  const { project, maps } = input
  if (!effectiveGameSystems(project).some(({ id }) => id === 'economy')) return []
  const items = project.items ?? []
  const keepers: GoldKeeper[] = []
  let isBought = false
  for (const { id: mapId, objectPlacements = [] } of maps) {
    for (const placement of objectPlacements) {
      const thing = resolvePlacementDefinition(placement, project.entityLibrary ?? [])
      if (!thing) continue
      const components = [thing.components, ...(thing.states ?? []).map((state) => state.components)].flat()
      isBought ||= components.some(({ type }) => type === 'shop')
      if (components.some((component) => wantsGold(component, items))) {
        keepers.push({ mapId, placementId: placement.id, name: thing.name })
      }
    }
  }
  return keepers.length > 0 && !canGetGold(input, items, isBought) ? keepers : []
}

/**
 * Lists, states and tasks that wait for coins in a game where none can be got.
 * One that has another way to hold is left out. Whether there are enough of
 * them is not asked: what can be had again and again nobody can count.
 */
export function askForGoldInVain(input: GoldInVainInput): UsageOwnerRow[] {
  const systems = new Set(effectiveGameSystems(input.project).map(({ id }) => id))
  const waiting = findGoldUsages(input.project, input.maps).filter(
    ({ condition, owner }) =>
      // While tasks are switched off they sleep.
      (owner.kind !== 'task' || systems.has('tasks')) &&
      !conditionCan(condition, (leaf) => !('amount' in leaf) || leaf.equals === false),
  )
  if (waiting.length === 0) return []
  const isBought =
    systems.has('economy') &&
    listsInGame(input).some(({ components }) => components.some(({ type }) => type === 'shop'))
  return canGetGold(input, input.project.items ?? [], isBought) ? [] : rowsOf(input, waiting)
}

function wantsGold({ type, price, stock }: ComponentData, items: readonly ItemDefinition[]): boolean {
  if (type === 'inn') return typeof price === 'number' && price > 0
  return type === 'shop' && offersOf(stock, items).some((offer) => offer.price > 0)
}

const offersOf = (stock: unknown, items: readonly ItemDefinition[]) =>
  resolveStock(Array.isArray(stock) ? (stock as StockLine[]) : [], items).offers

/** `isBought`: there is a shop, which buys as well. */
function canGetGold(input: GoldInVainInput, items: readonly ItemDefinition[], isBought: boolean): boolean {
  const free = new Set<unknown>()
  let isGiven = false
  const visit = (action: ActionData): void => {
    if (action.type === 'change-gold') isGiven ||= action.amount > 0
    else if (action.type === 'give-item') free.add(action.itemId)
    for (const body of blockBodies(action)) body.forEach(visit)
  }
  for (const { components, lists } of listsInGame(input)) {
    for (const list of lists) list.forEach(visit)
    for (const { type, itemId, dropItemId, breaks, stock } of components) {
      if (type === 'item') free.add(itemId)
      else if (type === 'hostile' || (type === 'carriable' && breaks === true)) free.add(dropItemId)
      else if (type === 'shop') for (const { item, price } of offersOf(stock, items)) if (price === 0) free.add(item.id)
    }
  }
  return isGiven || (isBought && items.some((item) => free.has(item.id) && canSell(item) && sellPrice(item) > 0))
}
