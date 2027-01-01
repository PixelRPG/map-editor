import { type Picture, scaledUp, withTileNumbers } from '@pixelrpg/drawing'
import type { PlaceLetters, Stage, TileArea } from '@pixelrpg/engine/stage'

import { Asked } from './asked.ts'
import { ownWayLines } from './by-themselves.ts'
import { thingsThere } from './game-facts.ts'
import { MOMENT_INPUT, MOMENT_KEYS, placeAsked, playersAsked, startAsked } from './moment-asked.ts'
import { placeWords } from './place-words.ts'
import { sharedTileLines } from './shared-tiles.ts'
import type { Answer, Tool } from './tool.ts'
import type { Workbench } from './workbench.ts'

/** So many tiles around a place, to each side. */
const NEAR = { columns: 8, rows: 6 }
const LONGEST = { small: 640, full: 1280 } as const
const LARGEST_SCALE = 4

/** A map of the game at a moment of its story. */
export const lookAtPlaceTool: Tool = {
  name: 'look_at_place',
  isReading: true,
  description:
    'A map of the game at a moment of the story, a letter for each tile: walls, grounds, who stands where, where doors ' +
    'lead, who is not there now, and what nobody can reach. Nothing is played and nothing changes.',
  input: {
    type: 'object',
    additionalProperties: false,
    properties: {
      ...MOMENT_INPUT,
      from: {
        type: 'string',
        description: 'A moment a play ended with, "m3"; with "map" or "at" the same moment, but there.',
      },
      near: { type: 'array', description: 'Only what is around this tile, [column, row].' },
      area: { type: 'string', description: 'Only this part, as "row 2-12 column 4-19".' },
    },
  },

  async run(input, bench) {
    const asked = new Asked(input, [...MOMENT_KEYS, 'near', 'area'])
    const moment = startAsked(asked, bench, ['map', 'at', 'players'])
    if (asked.has('near') && asked.has('area')) asked.refuse('near', 'and "area" say two things: send one of them')
    const players = playersAsked(asked, moment, bench.store.data)
    return bench.onStage(async (stage) => {
      await stage.begin(moment, players, placeAsked(asked, bench.store.data))
      const { data } = bench.store
      const things = thingsThere({ data, maps: bench.store.mapDatas() })
      return placeShown(stage, areaAsked(asked, stage.tell().area), bench, (place) =>
        placeWords(place, [...sharedTileLines(place, things), ...ownWayLines(place, things, data)]),
      )
    })
  },
}

/** A part of the map on the stage, in letters and for whoever looks at pictures in one. */
export function placeShown(
  stage: Stage,
  area: TileArea,
  bench: Workbench,
  words: (place: PlaceLetters) => string,
): Answer {
  const text = words(stage.tell(area))
  if (bench.pictures === 'none') return { text }
  const { pixels, width, height } = stage.look(area)
  return { text, pictures: [withNumbers({ data: pixels, width, height }, area, bench)] }
}

function withNumbers(picture: Picture, area: TileArea, { pictures }: Workbench): Picture {
  const longest = LONGEST[pictures === 'small' ? 'small' : 'full']
  const most = Math.floor(longest / Math.max(picture.width, picture.height))
  const scale = Math.max(1, Math.min(LARGEST_SCALE, most))
  const tile = { width: (picture.width / area.columns) * scale, height: (picture.height / area.rows) * scale }
  return withTileNumbers(scaledUp(picture, scale), tile, { row: area.y, column: area.x })
}

const RANGE = '(-?\\d+)(?:-(-?\\d+))?'
const ROWS_FIRST = new RegExp(`^rows? ${RANGE}[, ]+columns? ${RANGE}$`)
const COLUMNS_FIRST = new RegExp(`^columns? ${RANGE}[, ]+rows? ${RANGE}$`)

/** The same written with the columns first. */
function inRowsFirst(text: string): (string | undefined)[] {
  const [, left, right, top, bottom] = COLUMNS_FIRST.exec(text) ?? []
  return [text, top, bottom, left, right]
}

/** What of the map is asked for, cut at its edges. */
function areaAsked(asked: Asked, whole: TileArea): TileArea {
  const near = asked.list('near')
  if (near) {
    const [column, row] = near.map(Number)
    if (near.length !== 2 || !near.every((one) => Number.isInteger(one)))
      asked.refuse('near', 'has to be [column, row]')
    return inside(asked, 'near', whole, [
      column - NEAR.columns,
      row - NEAR.rows,
      column + NEAR.columns,
      row + NEAR.rows,
    ])
  }
  const text = asked.text('area')
  if (text === undefined) return whole
  const [, top, bottom = top, left, right = left] = ROWS_FIRST.exec(text.trim()) ?? inRowsFirst(text.trim())
  if (top === undefined) return asked.refuse('area', 'has to be written as "row 2-12 column 4-19"')
  return inside(asked, 'area', whole, [left, top, right, bottom].map(Number))
}

function inside(asked: Asked, key: string, whole: TileArea, [left, top, right, bottom]: readonly number[]): TileArea {
  const [x, y] = [Math.max(whole.x, left), Math.max(whole.y, top)]
  const columns = Math.min(whole.x + whole.columns - 1, right) - x + 1
  const rows = Math.min(whole.y + whole.rows - 1, bottom) - y + 1
  if (columns > 0 && rows > 0) return { x, y, columns, rows }
  const [lastColumn, lastRow] = [whole.x + whole.columns - 1, whole.y + whole.rows - 1]
  return asked.refuse(key, `is not on this map: columns ${whole.x} to ${lastColumn}, rows ${whole.y} to ${lastRow}`)
}
