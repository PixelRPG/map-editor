import type { LeftThings, PlayerRecord } from '../format/save-record.ts'
import { ITEM_SLOTS } from '../types/data/slots.ts'

/*
 * What goes from one player to another when somebody stops, and back when they
 * play again. Plain records in, a plan out; `LeftThingsSystem` carries it out.
 * A plan only ever moves what is in a bag now, so nothing is there twice.
 */

/** What a player has: all of a record this is about. */
export type Belongings = Pick<PlayerRecord, 'bag' | 'gold' | 'equipped' | 'leftThings'>

/** What moves, and with it what whoever stopped is owed from then on. */
export interface ThingsPlan {
  readonly moves: LeftThings
  readonly owed: LeftThings | null
}

/** How many of an item one bag holds; `undefined` for one the game does not know. */
export type StackOf = (itemId: string) => number | undefined

/**
 * All of `from` that `to` has room for; `null` = nothing. What finds no room, or is
 * no item of the game (any more), stays where it is, still in use.
 */
export function planLeaving(from: Belongings, to: Belongings, stackOf: StackOf): ThingsPlan | null {
  const bag = movable(from.bag, (itemId) => (stackOf(itemId) ?? 0) - countOf(to.bag, itemId))
  if (from.gold === 0 && Object.keys(bag).length === 0) return null
  const equipped: LeftThings['equipped'] = {}
  for (const slot of ITEM_SLOTS) {
    const itemId = from.equipped[slot]
    if (itemId !== undefined && Object.hasOwn(bag, itemId) && bag[itemId] === from.bag[itemId]) equipped[slot] = itemId
  }
  const before = from.leftThings ?? { bag: {}, gold: 0, equipped: {} }
  const owed: LeftThings = {
    ...before,
    bag: { ...before.bag },
    gold: before.gold + from.gold,
    equipped: { ...before.equipped, ...equipped },
  }
  for (const [itemId, qty] of Object.entries(bag)) owed.bag[itemId] = countOf(owed.bag, itemId) + qty
  return { moves: { bag, gold: from.gold, equipped }, owed }
}

/** What `to` gets back of all they gave: as much as `from` still has. Nothing is owed after it. */
export function planGivingBack(
  from: Belongings,
  to: Belongings,
  stackOf: StackOf,
): (ThingsPlan & { readonly isLess: boolean }) | null {
  const { leftThings } = to
  if (!leftThings) return null
  const bag = movable(leftThings.bag, (itemId) =>
    Math.min(countOf(from.bag, itemId), (stackOf(itemId) ?? 0) - countOf(to.bag, itemId)),
  )
  const gold = Math.min(leftThings.gold, from.gold)
  const isLess = gold < leftThings.gold || Object.entries(leftThings.bag).some(([id, qty]) => countOf(bag, id) < qty)
  return { moves: { bag, gold, equipped: { ...leftThings.equipped } }, owed: null, isLess }
}

const countOf = (bag: Readonly<Record<string, number>>, itemId: string): number =>
  Object.hasOwn(bag, itemId) ? bag[itemId] : 0

function movable(bag: Readonly<Record<string, number>>, roomFor: (itemId: string) => number): Record<string, number> {
  return Object.fromEntries(
    Object.entries(bag).flatMap(([itemId, qty]) => {
      const moves = Math.min(qty, roomFor(itemId))
      return moves > 0 ? [[itemId, moves] as const] : []
    }),
  )
}

/** Take `moves` out of one record and put them into the other. What is worn follows from the bags (`EquipmentSystem`). */
export function carryOut(from: Belongings, to: Belongings, { bag, gold }: LeftThings): void {
  for (const [itemId, qty] of Object.entries(bag)) {
    const left = countOf(from.bag, itemId) - qty
    if (left > 0) from.bag[itemId] = left
    else delete from.bag[itemId]
    to.bag[itemId] = countOf(to.bag, itemId) + qty
  }
  from.gold -= gold
  to.gold += gold
}
