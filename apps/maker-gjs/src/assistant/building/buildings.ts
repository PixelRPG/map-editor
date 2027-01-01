import {
  buildingBetween,
  type MapData,
  type MapResource,
  type ObjectPlacement,
  type PieceArea,
  startsUnder,
} from '@pixelrpg/engine'

import { findEntityTemplate } from '../../services/entity-templates.ts'
import { seedThing } from '../../services/new-thing.ts'
import { doorPicture } from '../../services/ready-made.ts'
import { doorOn, leadsSomewhere } from './doors.ts'
import type { Paint, Tile } from './map-canvas.ts'
import { layerFor } from './places.ts'
import type { Stroke } from './strokes.ts'
import type { Work } from './work.ts'
import { areaWords, boxAround, groupsOf } from './written-map.ts'

type Building = Paint & { readonly kind: 'building' }

/** A building that stands, and the tile its door is in; a market stall has none. */
export interface Built {
  readonly mapId: string
  readonly name: string
  readonly area: PieceArea
  readonly door?: Tile
}

/** One building for each group of marks that touch, as big as the box around them. */
export function buildingsIn(
  { name, stamp }: Building,
  marks: readonly Tile[],
  map: MapData,
  notes: string[],
): Stroke[] {
  return groupsOf(marks).map((group) => {
    const { left, right, top, bottom } = boxAround(group)
    const fit = buildingBetween(stamp.building, { x: left, y: top }, { x: right, y: bottom }, map)
    const { x, y, columns, rows } = fit.area
    const [wide, high] = [right - left + 1, bottom - top + 1]
    // One mark says where, and no size.
    if (group.length > 1 && (columns !== wide || rows !== high)) {
      notes.push(`${name} at ${x},${y} is ${columns}x${rows} and not ${wide}x${high}: that is the nearest size it has.`)
    }
    return { paint: { kind: 'building', name, stamp: fit.stamp }, tiles: [{ x, y }] }
  })
}

/** What the buildings of a call have besides their tiles: a door in each doorway, and no start inside the walls. */
export function furnish(strokes: readonly Stroke[], onto: Onto): void {
  for (const { paint, tiles } of strokes) {
    if (paint.kind === 'building') for (const origin of tiles) furnishOne(paint, origin, onto)
  }
}

interface Onto {
  readonly map: MapData
  readonly painted: MapResource
  readonly work: Work
}

function furnishOne({ name, stamp }: Building, origin: Tile, { map, painted, work }: Onto): void {
  const { draft } = work.names
  for (const { placement, to } of startsUnder(painted, draft.data.entityLibrary ?? [], { stamp, origin })) {
    const moved = { ...placement, tileX: to.x, tileY: to.y }
    map.objectPlacements = map.objectPlacements?.map((one) => (one.id === placement.id ? moved : one))
    draft.notes.push(`The start was where ${name} stands now, and is at ${to.x},${to.y}.`)
  }
  const { doorway, columns, rows } = stamp
  const door = doorway && { x: origin.x + doorway.x, y: origin.y + doorway.y }
  if (door && !doorOn(map, door, work)) putDoorIn(map, door, stamp.building.spriteSetId, work)
  draft.built.push({ mapId: map.id, name, area: { ...origin, columns, rows }, ...(door ? { door } : {}) })
}

/** The maker's own door with the picture of the sheet; it leads nowhere before somebody says where to. */
function putDoorIn(map: MapData, { x, y }: Tile, spriteSetId: string, { names, sheets }: Work): void {
  const sheet = sheets.get(spriteSetId)?.data
  const template = findEntityTemplate('door')
  const picture = sheet && doorPicture(sheet)
  if (!picture || !template) return
  const id = names.draft.newPlacementId('door')
  const inline = seedThing(id, template, template.label, picture)
  const placement: ObjectPlacement = { id, layerId: layerFor(map), tileX: x, tileY: y, inline }
  map.objectPlacements = [...(map.objectPlacements ?? []), placement]
}

/** Says where the buildings on `map` stand, and how to lead on those of their doors that the call left leading nowhere. */
export function tellBuilt(map: MapData, work: Work): void {
  const { notes, built } = work.names.draft
  const here = built.filter(({ mapId }) => mapId === map.id)
  if (here.length === 0) return
  const words = here.map(({ name, area: { x, y, columns, rows }, door }) => {
    const corner = { x: x + columns - 1, y: y + rows - 1 }
    return `${name} ${areaWords([{ x, y }, corner])}${door ? ` with its door at ${door.x},${door.y}` : ''}`
  })
  notes.push(`Built on ${map.id}: ${words.join('; ')}. One walks behind the upper row.`)
  const shut = here.flatMap(({ door }) => (door && !leadsSomewhere(map, door, work) ? [door] : []))
  const [first] = shut
  if (!first) return
  const which = shut.length === 1 ? 'One door leads' : `${shut.length} doors lead`
  const call = JSON.stringify({ door: [map.id, first.x, first.y], room: true })
  notes.push(`${which} nowhere yet: ${call} makes a room behind it, "to" leads elsewhere.`)
}
