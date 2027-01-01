import type { Stage, TileArea } from '@pixelrpg/engine/stage'

import type { Asked } from './asked.ts'

/** A tile of a map somebody wants to look at. */
export interface TileOnMap {
  readonly map: string
  readonly column: number
  readonly row: number
}

export const ON_MAP_WORDS = '["village", column, row]'

const AROUND = { columns: 12, rows: 9 }

/** The field "on_map" of a call. */
export function tileAsked(asked: Asked): TileOnMap {
  const [map, column, row] = asked.list('on_map') ?? []
  if (typeof map !== 'string' || !Number.isInteger(column) || !Number.isInteger(row)) {
    return asked.refuse('on_map', 'has to be a map, a column and a row, as ["village", 8, 9]')
  }
  return { map, column: Number(column), row: Number(row) }
}

/** That tile with what is around it, moved inside where the map ends. */
export function areaAround(stage: Stage, { column, row }: TileOnMap): TileArea {
  const whole = stage.tell().area
  const from = (at: number, room: number, all: number) => Math.max(0, Math.min(at - Math.floor(room / 2), all - room))
  return {
    x: from(column, AROUND.columns, whole.columns),
    y: from(row, AROUND.rows, whole.rows),
    columns: Math.min(AROUND.columns, whole.columns),
    rows: Math.min(AROUND.rows, whole.rows),
  }
}

/** Where that is, for whoever cannot look. */
export function nearWords(stage: Stage, area: TileArea, { map, column, row }: TileOnMap): string {
  const beside = stage
    .tell(area)
    .things.filter(({ x, y }) => Math.abs(x - column) < 4 && Math.abs(y - row) < 4)
    .map(({ name, x, y }) => `${name} at ${x},${y}`)
  return `On ${map} at ${column},${row}. Near it: ${beside.join(', ') || 'nothing but the ground'}.`
}
