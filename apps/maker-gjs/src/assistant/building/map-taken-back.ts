import { findArrivals, MapFormat, type MapData, resolvePlacementDefinition, sameJsonValue } from '@pixelrpg/engine'

import { isSameRoom } from '../../services/room-behind.ts'
import type { MapChange, WholeMap } from './difference.ts'
import type { Draft } from './draft.ts'
import { paintedBetween } from './painted.ts'

/**
 * Takes a map that a call made out of `draft` again, or puts one back that an
 * undo took away. Answers a line for each reason not to: what somebody built on
 * it since would go with it, and a door there would lead nowhere.
 */
export function takeMapBack(draft: Draft, { id, before, after }: MapChange, name: string): string[] {
  const now = draft.maps.find((map) => map.id === id)
  if (!after) {
    if (before && !now) putBack(draft, before)
    return []
  }
  if (!now) return []
  const called = `the map ${draft.data.maps.find((one) => one.id === id)?.name ?? id}`
  const more = moreOn(MapFormat.open(JSON.stringify(after.data)), now, draft)
  const doors = doorsInto(id, draft)
  const lines = [
    ...(more.length > 0
      ? [`On ${called} there is more since "${name}", and it would go with it: ${more.join(' · ')}.`]
      : []),
    ...(doors.length > 0 ? [`To ${called} one still gets by ${doors.join(' · ')}: that would lead nowhere.`] : []),
    ...(draft.data.startup.initialMapId === id ? [`The game begins on ${called} since then.`] : []),
    ...(draft.maps.length === 1 ? [`There is no other map than ${called}, and a game needs one.`] : []),
  ]
  if (lines.length === 0) {
    draft.data.maps = draft.data.maps.filter((one) => one.id !== id)
    draft.maps.splice(draft.maps.indexOf(now), 1)
  }
  return lines
}

function putBack({ data, maps }: Draft, { reference, data: map }: WholeMap): void {
  data.maps = [...data.maps, reference]
  maps.push(map)
}

/** What `now` has that `made` had not, or has another way. */
function moreOn(made: MapData, now: MapData, { data }: Draft): string[] {
  if (isSameRoom(made, now)) return []
  const library = data.entityLibrary ?? []
  const known = new Map(made.objectPlacements?.map((one) => [one.id, one]))
  const others = (now.objectPlacements ?? []).filter((one) => !sameJsonValue(one, known.get(one.id)))
  const things = others.map((one) => {
    const name = resolvePlacementDefinition(one, library)?.name ?? 'something'
    return `${name} at ${one.tileX},${one.tileY}${known.has(one.id) ? ', changed' : ''}`
  })
  const tiles = new Set(paintedBetween(made, now)?.cells.map(({ tileX, tileY }) => `${tileX},${tileY}`)).size
  const told = [...things, ...(tiles > 0 ? [`${tiles} painted ${tiles === 1 ? 'tile' : 'tiles'}`] : [])]
  return told.length > 0 ? told : ['something else was changed on it']
}

/** Whatever takes the hero to `mapId` from elsewhere: a door, a talk, an item, a scene. */
function doorsInto(mapId: string, { data, maps }: Draft): string[] {
  const from = findArrivals(data, maps).flatMap((one) =>
    one.mapId === mapId && one.from?.mapId !== mapId ? [one.from] : [],
  )
  const told = from.map((one) => {
    const placement = maps
      .find(({ id }) => id === one?.mapId)
      ?.objectPlacements?.find(({ id }) => id === one?.placementId)
    if (!placement) return 'an item or a scene'
    const thing = resolvePlacementDefinition(placement, data.entityLibrary ?? [])
    return `"${thing?.name}" at ${one?.mapId} ${placement.tileX},${placement.tileY}`
  })
  return [...new Set(told)]
}
