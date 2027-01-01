import type { EntityDefinition, Facing, MapData } from '@pixelrpg/engine'
import type { Tile } from '@pixelrpg/gjs/door-target'

import { duplicateMapName } from '../../services/project-store-maps.ts'
import { READY_MADE_SHEET } from '../../services/starter-cells.ts'
import { roomFor, roomMap } from '../../services/room-behind.ts'
import { ownCopyOf } from '../../services/starter-names.ts'
import type { Asked } from '../asked.ts'
import { refuse } from './faults.ts'
import { mapOnData, type Sheets } from './map-canvas.ts'
import type { Place } from './places.ts'
import type { Work } from './work.ts'

/** The door back out of a room, and where it leads. */
interface WayBack {
  readonly definition: EntityDefinition
  readonly out: { readonly tile: Tile; readonly facing: Facing }
}

/** The room the maker offers behind the door at `from`, as a new map, and where one comes in. */
export function roomBehind(
  asked: Asked,
  { map, x, y }: Place,
  { names, sheets, ground }: Work,
  { definition, out }: WayBack,
): Place & { readonly heading: Facing } {
  const { draft } = names
  const at = asked.nameOf('room')
  const value = asked.value('room')
  const resource = ground.get(map.id) ?? mapOnData(map, sheets)
  const sheet = starterSheet(sheets)
  const offer = sheet && roomFor(resource, { x, y }, sheet)
  if (!offer) {
    return refuse(
      at,
      `is made of the sheet "${READY_MADE_SHEET}", which this game does not have. Make it with {"map": "a name", "size": "10x8", "ground": …}, paint it, and lead the door there with "to"`,
    )
  }
  const { room } = offer
  const known = draft.data.maps.map(({ id, name }) => name ?? id)
  const text = value === true ? duplicateMapName(room.name, known, '%s') : draft.words(value, at)
  if (names.isCalled('map', names.firstWords(text))) {
    return refuse(at, `there is a map "${names.firstWords(text)}" already. To lead there, "to" instead of "room"`)
  }
  const made: MapData = draft.newMap(text, (id, name) =>
    roomMap(
      offer,
      { definition, mapId: map.id, out, id: draft.newPlacementId(`door-to-${map.id}`) },
      { ...{ id, name }, slot: { x: 0, y: 0 }, layerName: 'Ground' },
    ),
  )
  ground.set(made.id, mapOnData(made, sheets))
  return { map: made, x: room.arrival.x, y: room.arrival.y, heading: 'up' }
}

/** The starter's sheet, also as an older game's own copy. */
function starterSheet(sheets: Sheets) {
  for (const [id, set] of sheets) {
    const own = set.data && set.data.kind !== 'character' ? ownCopyOf(READY_MADE_SHEET, set) : null
    if (own) return { ...own, id }
  }
  return null
}
