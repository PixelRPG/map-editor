import { type ItemDefinition, itemIdFromName } from '../types/data/items.ts'
import type { GameProjectData } from '../types/data/GameProjectData.ts'
import type { MapData } from '../types/data/MapData.ts'
import { type ItemRef, visitItemRefs } from './item-usages.ts'

/**
 * Items used to be free-text ids: an `item` component, a hostile's drop, a
 * `give-item` action and a `has-item` condition each carried whatever the
 * author typed, and nothing declared it. They are now project data, so
 * this module is the one-way bridge for projects written before that —
 * pure, in place, lossless (every id any place names gets a definition;
 * no reference changes unless its text could not be an id) and idempotent
 * (a reference that is already an id maps to itself, see
 * {@link itemIdFromName}).
 */

/** The name an adopted item gets: the text as typed, or the id spelled out as words. */
export function humaniseItemId(text: string): string {
  const words = text.trim().replace(/[-_]+/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** Rewrites each reference to an id and adds a definition for every id not yet declared. */
function adoptRefs(items: ItemDefinition[], visitAll: (visit: (ref: ItemRef) => void) => void): void {
  const known = new Set(items.map((i) => i.id))
  visitAll((ref) => {
    // Shops are younger than declared items, like tasks: what one names in vain is lost.
    if (ref.via === 'shop') return
    const typed = ref.itemId
    const id = itemIdFromName(typed)
    if (id !== typed) ref.holder[ref.key] = id
    if (known.has(id)) return
    known.add(id)
    items.push({ id, name: humaniseItemId(typed), kind: 'thing' })
  })
}

/** Bring a freshly parsed project up to declared items: library references become ids, definitions are created. */
export function migrateProjectItems(data: GameProjectData): GameProjectData {
  const items = data.items ? [...data.items] : []
  // Tasks are younger than declared items, so what they name in vain is lost and not merely undeclared.
  adoptRefs(items, (visit) => visitItemRefs({ ...data, tasks: undefined }, [], visit))
  if (items.length > 0 || data.items !== undefined) data.items = items
  return data
}

/**
 * Bring a loaded map up to declared items against its project: placement
 * references become ids and an item only the map named is added to the
 * project. Needs the project because the readable name only exists in the
 * old file. Returns whether anything changed.
 */
export function migrateMapItems(project: GameProjectData, map: MapData): boolean {
  const items = project.items ? [...project.items] : []
  const before = items.length
  let rewritten = false
  adoptRefs(items, (visit) =>
    visitItemRefs({}, [map], (ref) => {
      const was = ref.itemId
      visit(ref)
      if (ref.holder[ref.key] !== was) rewritten = true
    }),
  )
  if (items.length !== before) project.items = items
  return rewritten || items.length !== before
}
