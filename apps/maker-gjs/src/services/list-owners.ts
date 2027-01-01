import {
  type ArrivalPlace,
  type EntityDefinition,
  freeArrival,
  type GameProjectData,
  type HouseWay,
  type ItemDefinition,
  type ListPlace,
  type ListPlaces,
  type MapData,
  type MapResource,
  type ObjectPlacement,
  resolvePlacementDefinition,
  resolveText,
  type RoutineDefinition,
  waysWith,
} from '@pixelrpg/engine'

/** A record of the game with lists in it, whose steps can lead somewhere or look at a tile. */
export type ListOwner = {
  /** As somebody would call it in English; empty where it has no name. */
  readonly name: string
  /** The maps where its lists are known to run. */
  readonly onMaps: readonly string[]
  /** The things its lists run at; `null` where that can be anywhere. */
  readonly runsAt: readonly ListPlace[] | null
} & (
  | { readonly kind: 'entity'; readonly record: EntityDefinition }
  | { readonly kind: 'item'; readonly record: ItemDefinition }
  | { readonly kind: 'routine'; readonly record: RoutineDefinition }
  | { readonly kind: 'placement'; readonly record: ObjectPlacement; readonly mapId: string }
)

type ListData = Pick<GameProjectData, 'entityLibrary' | 'items' | 'routines'>

/** All of them, the library first and then the things map by map. `places` says where the lists run. */
export function listOwners(data: ListData, maps: readonly MapData[], places: ListPlaces): ListOwner[] {
  const { entityLibrary: library = [], items = [], routines = [] } = data
  return [
    ...library.map((record) => {
      const runsAt = places.ofEntity(record.id)
      const onMaps = [...new Set(runsAt.map(({ mapId }) => mapId))]
      return { kind: 'entity' as const, record, name: record.name, onMaps, runsAt }
    }),
    ...items.map((record) => {
      return { kind: 'item' as const, record, name: resolveText(record.name, 'en', 'en'), onMaps: [], runsAt: null }
    }),
    ...routines.map((record) => {
      return { kind: 'routine' as const, record, name: record.name, onMaps: [], runsAt: places.ofRoutine(record.id) }
    }),
    ...maps.flatMap(({ id: mapId, objectPlacements = [] }) =>
      objectPlacements.map((record) => {
        const name = resolvePlacementDefinition(record, library)?.name ?? ''
        const runsAt = [{ mapId, placementId: record.id }]
        return { kind: 'placement' as const, mapId, record, name, onMaps: [mapId], runsAt }
      }),
    ),
  ]
}

/**
 * Where the ways into a house lead once it is moved: inside all is as it was, before its door something
 * else may stand now. `painted` is the map it stands on.
 */
export function waysToHouse(way: HouseWay, library: readonly EntityDefinition[], painted: MapResource | undefined) {
  const wayOf = waysWith(way, library)
  return (onMaps: readonly string[]) =>
    (at: ArrivalPlace): ArrivalPlace | null => {
      const to = wayOf(onMaps)(at)
      if (!to) return null
      const { mapId, tileX, tileY, isInside } = to
      if (isInside || !painted) return { mapId, tileX, tileY }
      const free = freeArrival(painted, library, { x: tileX, y: tileY })
      return { mapId, tileX: free.x, tileY: free.y }
    }
}
