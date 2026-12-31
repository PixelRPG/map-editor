import type { ComponentData, Condition, EntityDefinition, GameProjectData, MapResource } from '@pixelrpg/engine'

/** Games drawn with letters, for the specs of the walk. */

export type Kind = Pick<EntityDefinition, 'components' | 'states'>
export type Step = Record<string, unknown>

export const on = (mode: string, more: object = {}): ComponentData => ({ type: 'trigger', on: mode, ...more })
export const does = (...actions: Step[]) =>
  ({ type: 'actions', actions: actions.map((action, i) => ({ id: `s${i}`, ...action })) }) as ComponentData
export const sets = (flag: string, value = true): Step => ({ type: 'set-flag', flag, value })
export const gate = (when: Condition, ...more: ComponentData[]): Kind => ({
  components: [{ type: 'collision' }, ...more],
  states: [{ id: 'open', when, components: [{ type: 'collision', blocking: false }] }],
})
/** Down for as long as somebody stands on it. */
export const plate = (flag: string): Kind[] => [
  { components: [on('walk-onto'), does(sets(flag))] },
  { components: [on('walk-off'), does(sets(flag, false))] },
]

const WALL = 1
const sheet = { data: { sprites: [{ id: WALL, solid: true }] } }

/**
 * Maps by their id, the first of them the one where the game begins: `#` is a
 * wall, a letter of `kinds` all the things of that name on one tile, and
 * anything else free.
 */
export function drawnGame(
  drawn: Record<string, string[]>,
  kinds: Record<string, Kind[]>,
  more: Partial<GameProjectData> = {},
): { project: GameProjectData; maps: MapResource[] } {
  const entityLibrary = Object.entries(kinds).flatMap(([letter, all]) =>
    all.map((kind, i) => ({ id: `${letter}${i}`, name: letter, ...kind })),
  )
  const maps = Object.entries(drawn).map(([id, rows]) => {
    const cells = rows.flatMap((row, y) => [...row].map((letter, x) => ({ letter, x, y })))
    const sprites = cells.flatMap(({ letter, x, y }) =>
      letter === '#' ? [{ x, y, spriteSetId: 's', spriteId: WALL }] : [],
    )
    const objectPlacements = cells.flatMap(({ letter, x, y }) =>
      (kinds[letter] ?? []).map((_kind, i) => ({ id: `${letter}${i}`, defId: `${letter}${i}`, tileX: x, tileY: y })),
    )
    const layers = [{ id: 'l', visible: true, sprites }]
    const [columns, tileWidth, tileHeight] = [rows[0].length, 16, 16]
    return {
      mapData: { id, name: id, columns, rows: rows.length, tileWidth, tileHeight, layers, objectPlacements },
      tileMaps: () => [],
      getTileMapForLayer: () => undefined,
      getSpriteSetResource: () => sheet,
    } as unknown as MapResource
  })
  const project = {
    startup: { initialMapId: Object.keys(drawn)[0] },
    maps: maps.map(({ mapData }) => ({ id: mapData.id })),
    entityLibrary,
    flags: ['down', 'other'].map((id) => ({ id, name: id, kind: 'yes-no', scope: 'game', initial: false })),
    ...more,
  } as unknown as GameProjectData
  return { project, maps }
}
