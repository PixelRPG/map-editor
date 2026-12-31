import { type EntityDefinition, type MapData, type ObjectPlacement, resolvePlacementDefinition } from '@pixelrpg/engine'

import { refuse } from './faults.ts'
import type { Names } from './names.ts'
import { namesLike } from './near-words.ts'
import type { Place } from './places.ts'

/** Somebody or something of the game: wherever it is, or only where it stands. */
export interface Meant {
  readonly entity: EntityDefinition
  /** Absent = everywhere. */
  readonly there?: { readonly map: MapData; readonly placement: ObjectPlacement }
}

interface Standing {
  readonly map: MapData
  readonly placement: ObjectPlacement
  readonly entity: EntityDefinition
}

const isCalled = ({ id, name, names = {} }: EntityDefinition, word: string) =>
  [id, name, ...Object.values(names)].some((one) => one.trim().toLowerCase() === word.trim().toLowerCase())

const idsOf = (things: readonly EntityDefinition[]) => things.map(({ id }) => id).join(', ')
const whereIs = ({ map, placement }: Standing) => `${map.id} ${placement.tileX},${placement.tileY}`

/**
 * Who is called `name`. One of the library is meant wherever it stands, unless
 * a place is said; what only stands on a map is known by its place.
 */
export function whoIsMeant(name: string, place: Place | null, at: string, { draft }: Names): Meant {
  const library = draft.data.entityLibrary ?? []
  const standing = draft.maps.flatMap((map) =>
    (map.objectPlacements ?? []).flatMap((placement): Standing[] => {
      const entity = resolvePlacementDefinition(placement, library)
      return entity ? [{ map, placement, entity }] : []
    }),
  )
  const called = standing.filter(({ entity }) => isCalled(entity, name))
  if (place) {
    const here = called.filter(
      ({ map, placement }) => map === place.map && placement.tileX === place.x && placement.tileY === place.y,
    )
    const [first, ...more] = here
    if (first && more.length === 0) return { entity: first.entity, there: first }
    if (first)
      return refuse(
        at,
        `several called "${name}" are there. Say which by its id: ${idsOf(here.map(({ entity }) => entity))}`,
      )
    const others = called.map(whereIs).join(' · ')
    return refuse(
      at,
      `"${name}" is not at ${place.map.id} ${place.x},${place.y}. ${others ? `It is at: ${others}` : 'It is on no map'}`,
    )
  }
  const [known, ...more] = library.filter((entity) => isCalled(entity, name))
  if (known && more.length === 0) return { entity: known }
  const [only, ...others] = called.filter(({ placement }) => placement.inline)
  if (!known && only && others.length === 0) return { entity: only.entity, there: only }
  if (known || only) {
    const places = called.map(whereIs).slice(0, 8).join(' · ')
    const byId = more.length > 0 ? ` by its id, ${idsOf([known, ...more])}, or` : ''
    return refuse(at, `several are called "${name}". Say which${byId} by its place: ${places}`)
  }
  const all = [...library, ...standing.map(({ entity }) => entity)].map((entity) => entity.name)
  return refuse(at, `there is nobody and nothing called "${name}". There are: ${namesLike(name, all)}`)
}
