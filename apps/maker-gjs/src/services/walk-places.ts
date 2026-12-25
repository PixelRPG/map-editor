import type { MapData } from '@pixelrpg/engine'
import type { ActionMapQuestion } from '@pixelrpg/gjs'
import type { ActionHome } from './action-asker.ts'

type OnTheMap = Exclude<ActionMapQuestion, { kind: 'arrival' }>

/**
 * The maps on which the way of a walk or a place to look at can be shown: the
 * one the list is on, else those its thing or the one who walks stands on.
 * Empty when nothing says so, as in a routine: then any map will do.
 */
export function mapsToShowOn(home: ActionHome, question: OnTheMap, maps: readonly MapData[]): string[] {
  if (home.kind === 'placement') return [home.mapId]
  const walk = question.kind === 'way' ? question.walks.at(-1) : undefined
  const walkerId = walk?.target === 'placement' ? walk.targetPlacementId : undefined
  if (walkerId) {
    const theirs = maps.filter((map) => map.objectPlacements?.some(({ id }) => id === walkerId))
    if (theirs.length > 0) return theirs.map(({ id }) => id)
  }
  if (home.kind !== 'entity') return []
  return maps.filter((map) => map.objectPlacements?.some(({ defId }) => defId === home.id)).map(({ id }) => id)
}

/**
 * The thing on `map` that the list belongs to. `''` when none can be named:
 * several of one kind stand there, or the list is a routine's. A tap then says
 * where the walk starts.
 */
export function ownerOn(home: ActionHome, map: MapData | undefined): string {
  if (home.kind === 'placement') return home.placementId
  if (home.kind !== 'entity') return ''
  const its = map?.objectPlacements?.filter(({ defId }) => defId === home.id) ?? []
  return its.length === 1 ? its[0].id : ''
}
