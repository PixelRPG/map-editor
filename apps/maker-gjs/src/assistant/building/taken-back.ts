import type { MapData } from '@pixelrpg/engine'

import type { PaintChange } from '../../services/painted-between.ts'
import { Refusal } from '../tool.ts'
import { bridgesTakenBack } from './bridges.ts'
import { areasTakenBack } from './areas.ts'
import type { Difference, Later } from './difference.ts'
import type { Draft } from './draft.ts'
import { placeTakenBack, recordTakenBack } from './entries-taken-back.ts'
import { floorTakenBack } from './grounds.ts'
import { airTakenBack } from './map-air.ts'
import type { Sheets } from './map-canvas.ts'
import { putMapBack, startTakenBack, takeMapsBack } from './map-taken-back.ts'
import { nameTakenBack } from './names-changed.ts'
import { unpaint } from './painted.ts'
import { movesTakenBack } from './picture-moves.ts'
import { type SizeChange, takeRoom, uncut } from './sizes.ts'
import { systemsTakenBack } from './systems-taken-back.ts'
import { heroTakenBack } from './who-plays.ts'

/**
 * Takes the piece of work `name` out of `draft` again. What came since and has
 * nothing to do with it stays. Where the very same was changed since, it is
 * refused: neither that work nor half of an undo would be what somebody wants.
 */
export function takeBack(draft: Draft, difference: Difference, name: string, sheets: Sheets): void {
  const { data, maps } = draft
  const { records, maps: whole = [], places, painted, systems, start } = difference
  const {
    sizes = [],
    names = [],
    heroes = [],
    airs = [],
    areas = [],
    floors = [],
    bridges = [],
    moves = [],
  } = difference
  const again = new Set<string>()
  const later: Later = (what) => again.add(what)

  const ofThatSize = sizes.filter((size) => cutTakenBack(maps, size, sheets, later))
  for (const change of records) recordTakenBack(draft, change, later)
  for (const change of places) placeTakenBack(maps, change, later)
  for (const change of painted) paintTakenBack(maps, change, later)
  for (const change of areas) if (!areasTakenBack(maps, change)) later(`the areas of ${change.mapId}`)
  // Nothing of this piece of work is on the new part any more: what is there came later.
  for (const size of ofThatSize) roomTakenBack(maps, size, sheets, later)
  for (const change of names) nameTakenBack(draft, change, later)
  for (const change of floors) if (!floorTakenBack(maps, change)) later(`the ground of ${change.mapId}`)
  draft.bridges.push(...bridges.flatMap((change) => bridgesTakenBack(change, sheets)))
  draft.moves.push(...moves.map((change) => movesTakenBack(change, sheets, later)))
  for (const change of airs) if (!airTakenBack(maps, change)) later(`the ${change.part} of ${change.mapId}`)
  if (systems) data.gameSystems = systemsTakenBack(data.gameSystems, systems, later)
  for (const change of heroes) heroTakenBack(data, change, later)

  // The map it began on comes back before it begins there again, and the one it leaves goes after that.
  const [toGo, toCome] = [whole.filter(({ after }) => after), whole.filter(({ after }) => !after)]
  for (const change of toCome) putMapBack(draft, change)
  if (start) startTakenBack(data, start, later)
  // The doors of this piece of work are gone by now; those that are left came later.
  const onMaps = takeMapsBack(draft, toGo, name)

  if (again.size > 0 || onMaps.length > 0) throw refusalFor(name, [...again], onMaps)
}

/** `false` for a map that has another size by now, or is gone: then its new room is not to be taken off either. */
function cutTakenBack(maps: readonly MapData[], size: SizeChange, sheets: Sheets, later: Later): boolean {
  const map = maps.find(({ id }) => id === size.mapId)
  if (!map) return false
  const isBack = uncut(map, size, sheets)
  if (!isBack) later(`the size of ${map.id}`)
  return isBack
}

function roomTakenBack(maps: readonly MapData[], size: SizeChange, sheets: Sheets, later: Later): void {
  const map = maps.find(({ id }) => id === size.mapId)
  if (map && !takeRoom(map, size, sheets)) later(`what is on the new part of ${map.id}`)
}

function paintTakenBack(maps: readonly MapData[], change: PaintChange, later: Later): void {
  const map = maps.find(({ id }) => id === change.mapId)
  const tiles = map ? unpaint(map, change) : 0
  if (tiles > 0) later(`${tiles} ${tiles === 1 ? 'tile' : 'tiles'} of ${change.mapId}`)
}

/** Why the piece of work `name` stays: what was changed `again` since, and the lines about its maps. */
function refusalFor(name: string, again: readonly string[], onMaps: readonly string[]): Refusal {
  const mend =
    onMaps.length > 0
      ? 'take the map away as it is with "remove" and "with_all"'
      : 'make it as it should be with "change"'
  const changed = again.length > 0 ? `The same was changed again since "${name}": ${again.join(', ')}. ` : ''
  return new Refusal([...onMaps, `${changed}Take that back first, or ${mend}.`].join('\n'))
}
