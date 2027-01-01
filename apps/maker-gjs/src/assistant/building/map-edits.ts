import {
  boundsAfter,
  boundsOf,
  fillOf,
  isCalled,
  type LocalizedText,
  type MapBounds,
  type MapData,
  mapLeft,
  mapTop,
  MAX_MAP_SIDE,
  MIN_MAP_SIDE,
  nameText,
  NO_CHANGE,
  sameBounds,
  sameJsonValue,
  type SideChange,
  withNameText,
} from '@pixelrpg/engine'
import { readDoorTeleport } from '@pixelrpg/gjs/door-target'

import type { Asked } from '../asked.ts'
import type { Draft } from './draft.ts'
import { Faults, isRecord, refuse, shown } from './faults.ts'
import { giveGround } from './grounds.ts'
import { AIR_FIELDS, giveAir } from './map-air.ts'
import { mapOnData } from './map-canvas.ts'
import { calledNow, renameIn } from './names-changed.ts'
import { sizeAsked } from './new-maps.ts'
import { around, resize } from './sizes.ts'
import { GAME_FIELDS, setHeroes, setPlayers } from './who-plays.ts'
import type { Work } from './work.ts'

/** What a map takes beside a new name. */
export const MAP_FIELDS = {
  size: 'of a map: columns x rows, "24x14", which come or go at the right and below; or tiles more on a side, fewer with a minus, {"left": 4, "top": -2}. All that stays keeps its column and row',
  ground:
    'of a map: "Sand" lies now wherever its ground was, and the eraser gives it back. Paths, ponds and all that stands there stay',
  with_all: 'true where a map gets smaller and what is on the part that goes may go along',
  ...AIR_FIELDS,
}
const SIDES = Object.keys(NO_CHANGE) as (keyof SideChange)[]

/**
 * Another name for a map or the game, another size, ground, music or light for a map, or
 * how many can play the game. It is done before the rest of the call, so that one can paint
 * on the new part; what is cut off goes last. Answers what can only be done once
 * everybody new in the call has a name.
 */
export function changeWhole(kind: 'map' | 'game', name: string, asked: Asked, work: Work): () => void {
  const { names } = work
  const { draft } = names
  const takes = Object.keys(kind === 'map' ? MAP_FIELDS : GAME_FIELDS)
  const strange = asked.written().find((key) => !['change', 'name', 'kind', ...takes].includes(key))
  if (strange)
    refuse(asked.nameOf(strange), `${kind === 'map' ? 'a map' : 'the game'} takes: ${['name', ...takes].join(', ')}`)
  if (!['name', ...takes].some((key) => key !== 'with_all' && asked.has(key)))
    refuse(asked.nameOf('change'), 'says nothing to change')
  const mapId = kind === 'map' ? names.get('map', name, asked.nameOf('change')) : null
  const faults = new Faults()
  if (asked.has('name')) faults.try(() => giveName(mapId, asked, work))
  const map = draft.maps.find(({ id }) => id === mapId)
  if (map) {
    if (asked.has('size')) faults.try(() => giveSize(map, asked, work))
    if (asked.has('ground')) faults.try(() => giveGround(map, asked, work))
    faults.try(() => giveAir(map, asked, names))
  } else if (Object.keys(MAP_FIELDS).some((key) => asked.has(key))) {
    faults.try(() => asked.refuse('change', 'is a map whose file cannot be read'))
  }
  if (asked.has('players')) faults.try(() => setPlayers(asked, draft.data))
  faults.end()
  const { entityLibrary, playerActorId } = draft.data
  const hero = entityLibrary?.find(({ id }) => id === playerActorId)
  return () => setHeroes(asked, names, hero)
}

function giveName(mapId: string | null, asked: Asked, { names }: Work): void {
  const { draft } = names
  const at = asked.nameOf('name')
  const text = draft.words(asked.value('name'), at)
  const words = names.firstWords(text)
  if (mapId !== null && draft.data.maps.some((one) => one.id !== mapId && isCalled(one, words))) {
    refuse(at, `there is a map "${words}" already`)
  }
  const before = calledNow(draft.data, mapId, draft.languages)
  renameIn(draft, mapId, text)
  if (mapId !== null && before !== null) renameDoors(mapId, before, text, draft)
}

/** The doors to a map are mostly called as it is, and then they are from now on, too. */
function renameDoors(mapId: string, before: LocalizedText, text: LocalizedText, { maps, languages }: Draft): void {
  for (const map of maps) {
    map.objectPlacements = map.objectPlacements?.map((one) => {
      const leads = readDoorTeleport(one.inline?.components)?.targetMapId === mapId
      return one.inline && leads && sameJsonValue(nameText(one.inline, languages), before)
        ? { ...one, inline: withNameText(one.inline, text, languages) }
        : one
    })
  }
}

function giveSize(map: MapData, asked: Asked, { names, ground, sheets }: Work): void {
  const { draft } = names
  const to = boundsAsked(map, asked)
  const room = around(map, to)
  if (Math.max(room.columns, room.rows) > MAX_MAP_SIDE) {
    asked.refuse(
      'size',
      `needs more than ${MAX_MAP_SIDE} tiles on the way. Take away on one side first, in a call of its own`,
    )
  }
  if (!sameBounds(map, room)) {
    const hasGround = fillOf(map) !== null
    resize(map, room, sheets)
    ground.set(map.id, mapOnData(map, sheets))
    if (!hasGround)
      draft.notes.push(`Nothing lies on the new part of ${map.id} yet, as its ground has holes. Paint it.`)
  }
  if (!sameBounds(room, to)) {
    draft.goingLast.push({ mapId: map.id, to, withAll: asked.flag('with_all'), at: asked.nameOf('size') })
  }
}

function boundsAsked(map: MapData, asked: Asked): MapBounds {
  const value = asked.value('size')
  if (!isRecord(value)) return boundsOf({ ...sizeAsked(asked), origin: { x: mapLeft(map), y: mapTop(map) } })
  const isRight = Object.entries(value).every(([side, by]) => SIDES.some((one) => one === side) && Number.isInteger(by))
  const bounds = isRight ? boundsAfter(map, { ...NO_CHANGE, ...value }) : null
  const isSide = (side: number) => side >= MIN_MAP_SIDE && side <= MAX_MAP_SIDE
  if (bounds && isSide(bounds.columns) && isSide(bounds.rows)) return boundsOf(bounds)
  return asked.refuse(
    'size',
    bounds
      ? `would make it ${bounds.columns} x ${bounds.rows}, and a side has ${MIN_MAP_SIDE} to ${MAX_MAP_SIDE} tiles`
      : `is "24x14", or whole numbers by side, {"left": 4, "top": -2}, not ${shown(value)}`,
  )
}
