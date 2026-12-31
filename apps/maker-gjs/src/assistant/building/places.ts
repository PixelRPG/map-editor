import type { MapData } from '@pixelrpg/engine'

import { refuse, shown } from './faults.ts'
import type { Names } from './names.ts'

export interface Place {
  readonly map: MapData
  readonly x: number
  readonly y: number
}

/** A place as `["Village", 6, 9]`: a map, a column and a row. */
export function placeAsked(value: unknown, at: string, names: Names): Place {
  const [name, x, y] = Array.isArray(value) && value.length === 3 ? value : []
  if (!Number.isInteger(x) || !Number.isInteger(y))
    return refuse(at, `expected ["map", column, row], not ${shown(value)}`)
  const id = names.get('map', name, at)
  const map = names.draft.maps.find((one) => one.id === id)
  return map ? { map, x, y } : refuse(at, `the file of the map "${name}" cannot be read`)
}
