import {
  type EntityDefinition,
  type MapData,
  MAX_MAP_SIDE,
  resolvePlacementDefinition,
  resolveTerrainTile,
  TERRAIN_MASK_FULL,
} from '@pixelrpg/engine'
import { readDoorTeleport } from '@pixelrpg/gjs/door-target'

import { newInWorld } from '../../services/map-comes-back.ts'
import {
  draftMapData,
  floorCandidates,
  floorName,
  type MapGround,
  MAP_SIZE_PRESETS,
  type MapSize,
} from '../../services/project-store-maps.ts'
import type { Asked } from '../asked.ts'
import type { Draft } from './draft.ts'
import { Faults, refuse, shown } from './faults.ts'
import { AIR_FIELDS, giveAir } from './map-air.ts'
import { mapOnData, type Sheets } from './map-canvas.ts'
import { Palette } from './palette.ts'
import { A_NEW_NAME, type ChangeKind } from './work.ts'

const { small } = MAP_SIZE_PRESETS

/** A map there was not, all of one ground, to be painted in the same call or later. */
export const map: ChangeKind = {
  itself: A_NEW_NAME,
  fields: {
    size: `columns x rows, "${small.columns}x${small.rows}", which it is without it`,
    ground: 'of a new map: what all of it is at first, "Grass"',
    ...AIR_FIELDS,
  },
  about: [
    'Maps come first, whatever the order: "paint", "door" and "at" of the same call can name it.',
    'Without "ground" you hear what there is. Nobody gets there without a "door".',
  ],
  example: { map: 'Mill meadow', size: '16x12', ground: 'garden:Grass' },
  begin(asked, { names, sheets, ground }) {
    const { draft } = names
    const faults = new Faults()
    const text = draft.words(asked.value('map'), asked.nameOf('map'))
    const name = names.firstWords(text)
    if (names.isCalled('map', name)) {
      return refuse(
        asked.nameOf('map'),
        `there is a map "${name}" already. {"paint": "${name}", …} and {"change": "${name}", "size": …, "ground": …} change it`,
      )
    }
    const size = faults.try(() => sizeAsked(asked)) ?? small
    const floor = faults.try(() => floorAsked(asked, sheets))
    // It is there also when something is wrong with it, or all else in the call would be told that there is no such map.
    const made = draft.newMap(text, (id, called) => mapOf(id, called, size, floor))
    faults.try(() => giveAir(made, asked, names))
    ground.set(made.id, mapOnData(made, sheets))
    faults.end()
    return () => {}
  },
}

/** A size as `20x14`. */
export function sizeAsked(asked: Asked): MapSize {
  const words = asked.text('size')
  if (words === undefined) return small
  const [, columns, rows] = /^\s*(\d{1,4})\s*[x×*]\s*(\d{1,4})\s*$/i.exec(words)?.map(Number) ?? []
  const fits = (side: number) => side >= 1 && side <= MAX_MAP_SIDE
  if (columns === undefined || !fits(columns) || !fits(rows)) {
    return refuse(
      asked.nameOf('size'),
      `expected columns x rows, "20x14", each up to ${MAX_MAP_SIDE}, not ${shown(words)}`,
    )
  }
  return { columns, rows }
}

/** The tile for a whole `map`, which draws from its sheet from now on. Without a map for one that is still to come. */
export function floorAsked(asked: Asked, sheets: Sheets, map = draftMapData('', '', small, { x: 0, y: 0 })): MapGround {
  const at = asked.nameOf('ground')
  const name = asked.text('ground') ?? refuse(at, `is missing. There are: ${groundsOf(sheets)}`)
  const paint = new Palette(map, sheets).find(name, at)
  if (paint.kind === 'tile') {
    const { spriteSetId, spriteId } = paint.sprite
    return { spriteSetId, floorSpriteId: spriteId }
  }
  if (paint.kind === 'terrain') {
    const { spriteSetId, terrainId } = paint.terrain
    const data = sheets.get(spriteSetId)?.data
    const terrain = data?.terrains?.find(({ id }) => id === terrainId)
    // The tile the sheet itself names as its floor, where that is called so: the meadow of the starter is that one.
    const own = data?.sprites.find(({ id }) => id === data.floorSpriteId)
    const floorSpriteId = own?.name === paint.name ? own.id : terrain && resolveTerrainTile(terrain, TERRAIN_MASK_FULL)
    if (floorSpriteId != null) return { spriteSetId, floorSpriteId }
  }
  return refuse(at, `"${name}" is nothing that can lie everywhere. There are: ${groundsOf(sheets)}`)
}

/** The grounds of each sheet that the maker offers for a new map, those with a name. */
function groundsOf(sheets: Sheets): string {
  return [...sheets.values()]
    .flatMap(({ data }) => {
      // A sheet of furniture has none, and the maker offers its first tiles.
      if (!data || data.kind === 'character' || (!data.terrains?.length && data.floorSpriteId === undefined)) return []
      const names = floorCandidates(data).flatMap((id) => floorName(data, id) ?? [])
      return names.length > 0 ? [[...new Set(names)].map((name) => `${data.id}:${name}`).join(', ')] : []
    })
    .join('; ')
}

/** Its ground, and what stands on it and above the hero on layers of their own, as the maps of the harvest have it. */
function mapOf(id: string, name: string, size: MapSize, floor?: MapGround): MapData {
  const made = draftMapData(id, name, size, { x: 0, y: 0 }, 'Ground', floor)
  const [ground] = made.layers
  return {
    ...made,
    layers: [
      { ...ground, plane: 'ground' },
      { id: 'layer_things', name: 'Things', visible: true, plane: 'hero', sprites: [] },
      { id: 'layer_above', name: 'Above', visible: true, plane: 'overlay', sprites: [] },
    ],
  }
}

/** Gives each new map its place in World: beside the map a door leads there from. */
export function placeInWorld({ data, maps, newMaps }: Draft): void {
  const placed = maps.filter(({ id }) => !newMaps.has(id))
  const waiting = maps.filter(({ id }) => newMaps.has(id))
  while (waiting.length > 0) {
    const doors = waiting.map((one) => doorInto(one.id, placed, data.entityLibrary ?? []))
    const next = Math.max(
      0,
      doors.findIndex((door) => door !== undefined),
    )
    const [[one], door] = [waiting.splice(next, 1), doors[next]]
    one.editorData = newInWorld(one, door, placed).editorData
    placed.push(one)
  }
}

function doorInto(mapId: string, maps: readonly MapData[], library: EntityDefinition[]) {
  return maps
    .flatMap((one) => (one.objectPlacements ?? []).map((placement) => ({ ...placement, mapId: one.id })))
    .find((one) => readDoorTeleport(resolvePlacementDefinition(one, library)?.components)?.targetMapId === mapId)
}
