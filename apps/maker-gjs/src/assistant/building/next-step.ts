import {
  type EntityDefinition,
  getComponentData,
  initialSaveRecord,
  isThere,
  type ObjectPlacement,
  resolvePlacementDefinition,
  sameJsonValue,
} from '@pixelrpg/engine'

import type { GameFacts } from '../game-facts.ts'
import type { Difference } from './difference.ts'

/**
 * The call that lets one hear what was just written, for the first whose talk
 * is another one now. `null` where that call would not get there: who stands on
 * no map, comes later in the story, or shares the name with somebody there.
 */
export function nextStep(before: GameFacts, after: GameFacts, { records, places }: Difference): string | null {
  const beginning = initialSaveRecord(after.data.flags)
  const talkIn = (facts: GameFacts, placement?: ObjectPlacement) =>
    placement && talkOf(resolvePlacementDefinition(placement, facts.data.entityLibrary ?? []))
  const isTouched = ({ id, defId }: ObjectPlacement) =>
    places.some((place) => place.id === id) || records.some((one) => one.list === 'entityLibrary' && one.id === defId)
  for (const map of after.maps) {
    const all = map.objectPlacements ?? []
    const was = before.maps.find(({ id }) => id === map.id)?.objectPlacements
    const there = all.flatMap((placement) => {
      const thing = resolvePlacementDefinition(placement, after.data.entityLibrary ?? [])
      return thing && isThere(placement, thing, beginning) ? [{ placement, name: thing.name }] : []
    })
    const heard = there.find(({ placement, name }) => {
      if (!isTouched(placement) || there.filter((one) => one.name === name).length > 1) return false
      const now = talkIn(after, placement)
      const old = talkIn(
        before,
        was?.find(({ id }) => id === placement.id),
      )
      return now !== undefined && !sameJsonValue(now, old)
    })
    if (heard) return `Next: play ${JSON.stringify({ map: map.id, do: [`talk ${heard.name}`] })}`
  }
  return null
}

/** What somebody says and does, and `undefined` for one who says nothing. */
const talkOf = (thing: EntityDefinition | null): unknown =>
  thing ? (getComponentData(thing, 'actions')?.actions ?? undefined) : undefined
