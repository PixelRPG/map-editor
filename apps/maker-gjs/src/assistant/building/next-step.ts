import {
  type EntityDefinition,
  getComponentData,
  isPerson,
  initialSaveRecord,
  isThere,
  type ObjectPlacement,
  playersOf,
  resolvePlacementDefinition,
  sameJsonValue,
} from '@pixelrpg/engine'
import { readDoorTeleport } from '@pixelrpg/gjs/door-target'

import type { GameFacts } from '../game-facts.ts'
import type { Difference } from './difference.ts'
import { heroesBetween } from './who-plays.ts'

/**
 * The call that lets one see what was just written, for the first whose talk,
 * or what it gives, is another one now. `null` where that call would not get there: who stands on
 * no map, comes later in the story, or shares the name with somebody there.
 */
export function nextStep(before: GameFacts, after: GameFacts, { records, places, start }: Difference): string | null {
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
      return thing && isThere(placement, thing, beginning) ? [{ placement, thing, name: thing.name }] : []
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
    if (heard) return `Next: play ${JSON.stringify({ map: map.id, do: [deedFor(heard.thing, heard.placement)] })}`
  }
  const players = playersOf(after.data)
  const heroes = heroesBetween(before.data, after.data)
  const isForMore = players !== playersOf(before.data) || heroes.some(({ player }) => player > 1)
  if (players > 1 && isForMore) return `Next: play ${JSON.stringify({ players, do: ['look'] })}`
  return start || heroes.length > 0 ? 'Next: play {"do":["look"]}' : null
}

/** What one does with it who plays. What nobody sees one can only walk onto, or it comes by itself. */
function deedFor(thing: EntityDefinition, { tileX, tileY }: ObjectPlacement): string {
  if (getComponentData(thing, 'trigger')?.on === 'auto') return 'look'
  if (getComponentData(thing, 'hostile')) return `hit ${thing.name}`
  if (isPerson(thing)) return `talk ${thing.name}`
  if (getComponentData(thing, 'item')) return `take ${thing.name}`
  return getComponentData(thing, 'visual') ? `use ${thing.name}` : `walk ${tileX},${tileY}`
}

/** What somebody or something says, does and gives, and where it leads, and `undefined` for one of whom there is nothing of the kind. */
function talkOf(thing: EntityDefinition | null): unknown {
  if (!thing) return undefined
  const { targetMapId } = readDoorTeleport(thing.components) ?? {}
  const said = [getComponentData(thing, 'actions')?.actions, getComponentData(thing, 'item')?.itemId, targetMapId]
  return said.some((one) => one !== undefined) ? said : undefined
}
