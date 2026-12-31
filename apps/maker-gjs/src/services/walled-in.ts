import {
  type ActionData,
  blockBodies,
  blockedTiles,
  type ComponentData,
  effectiveComponentRegistry,
  type GameProjectData,
  isInBounds,
  type MapResource,
  opensTheWay,
  resolvePlacementDefinition,
  tileKey,
  tilePropertiesAt,
} from '@pixelrpg/engine'

import type { CheckupLink, CheckupRow } from './checkup/row.ts'

/**
 * Why nobody gets to a way on, or through it: a wall on all four sides, a wall
 * where one has to step on it, or, for a gate, a wall behind it.
 */
export type Walled = 'around' | 'under' | 'behind'

/** A gate, a door or a hidden door that walls keep the hero from, also when it is open. */
export interface WalledIn {
  readonly mapId: string
  readonly placementId: string
  readonly name: string
  readonly walled: Walled
}

const SIDES = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
] as const

/**
 * The gates and doors with walls in the hero's way. Looks at the tiles right
 * beside each and no further: whether the hero gets as far as that is not asked.
 *
 * A tile that is only partly blocked counts as free, and so does water one can
 * swim in and the tile of another gate, which is a way through once it is open.
 */
export function walledIn(
  project: Pick<GameProjectData, 'entityLibrary' | 'gameSystems'>,
  maps: Iterable<MapResource>,
): WalledIn[] {
  const registry = effectiveComponentRegistry(project)
  const library = project.entityLibrary ?? []
  return [...maps].flatMap((map) => {
    const data = map.mapData
    if (!data) return []
    const ways = (data.objectPlacements ?? []).flatMap((placement) => {
      const thing = resolvePlacementDefinition(placement, library)
      // Beyond the edge there are no walls, and that has a row of its own (`beyondTheEdge`).
      if (!thing || !isInBounds(data, placement.tileX, placement.tileY)) return []
      const components = thing.components.filter(({ type }) => type in registry)
      const isGate = opensTheWay(components, thing.states)
      const leadsOn = leadsSomewhere(components)
      if (!isGate && !leadsOn) return []
      const isSteppedOn = isOpenGround(components)
      const { id, tileX, tileY } = placement
      return [{ id, tileX, tileY, name: thing.name, isGate, leadsOn, isSteppedOn }]
    })
    if (ways.length === 0) return []
    const beside = ({ tileX, tileY }: { tileX: number; tileY: number }) =>
      SIDES.map(([x, y]) => ({ tileX: tileX + x, tileY: tileY + y }))
    const walls = blockedTiles(map, [...ways, ...ways.flatMap(beside)])
    const gates = new Set(ways.filter(({ isGate }) => isGate).map(({ tileX, tileY }) => tileKey(tileX, tileY)))
    const isWall = (x: number, y: number) =>
      !isInBounds(data, x, y) ||
      (walls.get(tileKey(x, y)) === 'whole' && !gates.has(tileKey(x, y)) && !tilePropertiesAt(map, x, y).swimmable)

    return ways.flatMap((way) => {
      const free = beside(way).filter(({ tileX, tileY }) => !isWall(tileX, tileY)).length
      const walled: Walled | null =
        way.isSteppedOn && isWall(way.tileX, way.tileY)
          ? 'under'
          : free === 0
            ? 'around'
            : free === 1 && way.isGate && !way.leadsOn
              ? 'behind'
              : null
      return walled ? [{ mapId: data.id, placementId: way.id, name: way.name, walled }] : []
    })
  })
}

/**
 * The Checkup's rows, one for each reason. A gate with a wall behind it is a
 * hint: a locked door in the wall of a house may be there to be looked at.
 */
export function walledInRows(found: readonly WalledIn[] = [], mapNames: ReadonlyMap<string, string>): CheckupRow[] {
  return [...Map.groupBy(found, ({ walled }) => walled)].map(([walled, all]) => {
    const [{ mapId, name }] = all
    const mapNameOf = (id: string) => mapNames.get(id) ?? id
    const linkTo = (one: WalledIn): CheckupLink => ({
      action: 'win.focus-placement',
      target: [one.mapId, one.placementId],
    })
    return {
      id: `walled-in:${walled}`,
      fact: { kind: 'walled-in', walled, name, mapName: mapNameOf(mapId), others: all.length - 1 },
      severity: walled === 'behind' ? 'hint' : 'problem',
      link: linkTo(all[0]),
      ...(all.length > 1 && {
        places: all.map((one) => ({
          ownerKind: 'thing',
          ownerName: one.name,
          mapName: mapNameOf(one.mapId),
          link: linkTo(one),
        })),
      }),
    }
  })
}

const partOf = (components: readonly ComponentData[], type: string) =>
  components.find((component) => component.type === type) as Record<string, unknown> | undefined

/** Whether the hero is taken to another place there, wherever that is. A door without one is another row of the Checkup. */
export function leadsSomewhere(components: readonly ComponentData[]): boolean {
  const on = partOf(components, 'trigger')?.on
  if (on !== 'walk-onto' && on !== 'action-button') return false
  const leads = (list: readonly ActionData[]): boolean =>
    list.some((action) => action.type === 'teleport' || blockBodies(action).some(leads))
  return !!partOf(components, 'teleport') || leads((partOf(components, 'actions')?.actions ?? []) as ActionData[])
}

/** Whether something happens there only once the hero stands on it. */
function isOpenGround(components: readonly ComponentData[]): boolean {
  const collision = partOf(components, 'collision')
  return partOf(components, 'trigger')?.on === 'walk-onto' && (!collision || collision.blocking === false)
}
