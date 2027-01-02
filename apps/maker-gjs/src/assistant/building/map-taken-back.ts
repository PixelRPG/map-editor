import {
  type GameProjectData,
  MapFormat,
  type MapData,
  resolvePlacementDefinition,
  sameJsonValue,
} from '@pixelrpg/engine'

import { isSameRoom } from '../../services/room-behind.ts'
import type { Changed } from '../../services/built-step.ts'
import type { MapChange, WholeMap } from '../../services/step-maps.ts'
import type { Later } from './difference.ts'
import type { Draft } from './draft.ts'
import { paintedBetween } from '../../services/painted-between.ts'
import { wayTold, waysTo } from './ways-to.ts'

/** Puts a map back that an undo took away. */
export function putMapBack(draft: Draft, { id, before }: MapChange): void {
  if (before && !draft.maps.some((map) => map.id === id)) putBack(draft, before)
}

/** Lets the game begin where it did before the change, unless somebody chose yet another map since. */
export function startTakenBack(data: GameProjectData, { before, after }: Changed<string>, later: Later): void {
  const now = data.startup.initialMapId
  if (now === before) return
  if (!before || now !== after) later('where the game begins')
  else if (data.maps.some(({ id }) => id === before)) data.startup = { ...data.startup, initialMapId: before }
  else later(`the map ${before}, where the game began and which is gone`)
}

/**
 * Takes the maps that one call made out of `draft` again. Answers a line for
 * each reason not to: what somebody built on one since would go with it, and a
 * door there would lead nowhere. A house and the meadow it stands on lead to
 * each other and go together.
 */
export function takeMapsBack(draft: Draft, changes: readonly MapChange[], name: string): string[] {
  const going = new Set(changes.map(({ id }) => id))
  return changes.flatMap((change) => takeMapBack(draft, change, name, going))
}

function takeMapBack(draft: Draft, { id, after }: MapChange, name: string, going: ReadonlySet<string>): string[] {
  const now = draft.maps.find((map) => map.id === id)
  if (!after || !now) return []
  const called = `the map ${draft.data.maps.find((one) => one.id === id)?.name ?? id}`
  const more = moreOn(MapFormat.open(JSON.stringify(after.data)), now, draft)
  const fromElsewhere = waysTo(id, draft).filter(({ from }) => !from || !going.has(from.map.id))
  const doors = [...new Set(fromElsewhere.map(wayTold))]
  const lines = [
    ...(more.length > 0
      ? [`On ${called} there is more since "${name}", and it would go with it: ${more.join(' · ')}.`]
      : []),
    ...(doors.length > 0 ? [`To ${called} one still gets by ${doors.join(' · ')}: that would lead nowhere.`] : []),
    ...(draft.data.startup.initialMapId === id ? [`The game begins on ${called}.`] : []),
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
