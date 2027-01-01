import {
  type BuildingOnMap,
  resolvePlacementDefinition,
  buildingBetween,
  type BuildingInHand,
  type BuildingPlan,
  type EntityDefinition,
  hasDoor,
  type MapData,
  type MapResource,
  type ObjectPlacement,
  type PieceArea,
  whoStepsAside,
} from '@pixelrpg/engine'
import { namesInPiece } from '@pixelrpg/engine/stage'
import { readDoorTeleport } from '@pixelrpg/gjs/door-target'

import { findEntityTemplate } from '../../services/entity-templates.ts'
import { seedThing } from '../../services/new-thing.ts'
import { doorOfBuilding } from '../../services/ready-made.ts'
import { READY_MADE_SHEET } from '../../services/starter-cells.ts'
import { ownCopyOf } from '../../services/starter-names.ts'
import { doorOn, leadsSomewhere, noteLeftBehind } from './doors.ts'
import type { Doorway, Paint, Tile } from './map-canvas.ts'
import { layerFor } from './places.ts'
import type { Stroke } from './strokes.ts'
import { wordsOf } from './talk.ts'
import type { Work } from './work.ts'
import { areaWords, boxAround, groupsOf } from './written-map.ts'

type Building = Paint & { readonly kind: 'building' }

/** A building that stands, and the tile with its door or, of a cave, the gap one walks through; a market stall has none. */
export interface Built {
  readonly mapId: string
  readonly name: string
  readonly area: PieceArea
  readonly way?: Tile
  readonly plan: BuildingPlan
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

/** The doors of houses that are gone now go with them, unless another one of the same call has its door there. */
export function takeDoors(
  doorways: readonly Doorway[],
  strokes: readonly Stroke[],
  { map, work }: Omit<Onto, 'painted'>,
): void {
  const { draft } = work.names
  const locked = new Set(map.layers.flatMap(({ id, locked: isLocked }) => (isLocked ? [id] : [])))
  const ways = new Set(
    strokes.flatMap(({ paint, tiles }) => {
      const own = doorsIn(paint, work)
      return tiles.flatMap(({ x, y }) => own.map((at) => `${x + at.x},${y + at.y}`))
    }),
  )
  for (const tile of doorways) {
    const door = doorOn(map, tile, work)
    if (!door || locked.has(door.placement.layerId) || ways.has(`${tile.x},${tile.y}`)) continue
    const { placement, entity } = door
    map.objectPlacements = map.objectPlacements?.filter(({ id }) => id !== placement.id)
    draft.notes.push(
      `"${entity.name}" at ${tile.x},${tile.y} went with ${tile.of ?? 'its building'}.${lostWords(entity, work)}`,
    )
    noteLeftBehind({ mapId: map.id, placement }, draft)
  }
}

/** Where a house has its door, counted from its top left; one that is a picture has it painted at its foot. */
function doorsIn(paint: Paint, { sheets }: Work): readonly Tile[] {
  if (paint.kind === 'building') return paint.stamp.doorway ? [paint.stamp.doorway] : []
  const sheet = paint.kind === 'piece' ? sheets.get(paint.spriteSetId)?.data : undefined
  return paint.kind === 'piece' && sheet ? namesInPiece(sheet.sprites, paint.piece).parts : []
}

/** What somebody gave a door and has to give again to another one. */
function lostWords(door: EntityDefinition, { names }: Work): string {
  const { targetMapId, targetTileX: x, targetTileY: y } = readDoorTeleport(door.components) ?? {}
  const said = wordsOf(door, names)
  return [targetMapId && ` It led to ${targetMapId} ${x},${y}.`, said && ` It said: ${said}.`].filter(Boolean).join('')
}

interface Onto {
  readonly map: MapData
  readonly painted: MapResource
  readonly work: Work
}

/** Nobody begins or stands in the walls of a house that is there now. */
export function stepAside({ name, ...house }: BuildingOnMap & { readonly name: string }, { map, painted, work }: Onto) {
  const { data, notes, steppedAside } = work.names.draft
  const library = data.entityLibrary ?? []
  for (const { placement, to, isStart } of whoStepsAside(painted, library, house)) {
    const moved = { ...placement, tileX: to.x, tileY: to.y }
    map.objectPlacements = map.objectPlacements?.map((one) => (one.id === placement.id ? moved : one))
    steppedAside.push(placement.id)
    const who = isStart ? 'The start' : `"${resolvePlacementDefinition(placement, library)?.name}"`
    notes.push(`${who} was where ${name} stands now, and is at ${to.x},${to.y}.`)
  }
}

function furnishOne({ name, stamp }: Building, origin: Tile, { map, painted, work }: Onto): void {
  const { draft } = work.names
  stepAside({ name, stamp, origin }, { map, painted, work })
  const { doorway, columns, rows, building } = stamp
  const { plan } = building
  const way = doorway && { x: origin.x + doorway.x, y: origin.y + doorway.y }
  if (way && hasDoor(plan) && !doorOn(map, way, work)) putDoorIn(map, way, building, work)
  draft.built.push({ mapId: map.id, name, area: { ...origin, columns, rows }, plan, way })
}

/** The maker's own door as it looks in this building; it leads nowhere before somebody says where to. */
function putDoorIn(map: MapData, { x, y }: Tile, building: BuildingInHand, { names, sheets }: Work): void {
  const set = sheets.get(building.spriteSetId)
  const template = findEntityTemplate('door')
  const { picture } = doorOfBuilding(building, set ? ownCopyOf(READY_MADE_SHEET, set) : null)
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
  const words = here.map(({ name, area: { x, y, columns, rows }, plan, way }) => {
    const corner = { x: x + columns - 1, y: y + rows - 1 }
    const at = way ? ` with its ${hasDoor(plan) ? 'door' : 'way in'} at ${way.x},${way.y}` : ''
    return `${name} ${areaWords([{ x, y }, corner])}${at}`
  })
  const tall = new Set(here.flatMap(({ name, plan: { above = 0 } }) => (above > 0 ? [name] : [])))
  const isOneRow = here.every(({ plan: { above = 0 } }) => above <= 1)
  const behind =
    tall.size > 0 ? ` One walks behind the upper ${isOneRow ? 'row' : 'rows'} of ${[...tall].join(', ')}.` : ''
  notes.push(`Built on ${map.id}: ${words.join('; ')}.${behind}`)
  const shut = here.flatMap(({ name, plan, way }) =>
    way && hasDoor(plan) && !leadsSomewhere(map, way, work) ? [{ name, plan, door: way }] : [],
  )
  // The door of a room is the way out of it.
  for (const { name, door, plan } of shut) {
    if (!plan.inside) continue
    const call = JSON.stringify({ door: [map.id, door.x, door.y], to: ['<map>', 0, 0] })
    notes.push(`The way out of ${name} leads nowhere yet: ${call}.`)
  }
  tellShut(
    map,
    shut.flatMap(({ door, plan }) => (plan.inside ? [] : [door])),
    notes,
  )
}

function tellShut(map: MapData, shut: readonly Tile[], notes: string[]): void {
  const [first] = shut
  if (!first) return
  const which = shut.length === 1 ? 'One door leads' : `${shut.length} doors lead`
  const call = JSON.stringify({ door: [map.id, first.x, first.y], room: true })
  notes.push(`${which} nowhere yet: ${call} makes a room behind it, "to" leads elsewhere.`)
}
