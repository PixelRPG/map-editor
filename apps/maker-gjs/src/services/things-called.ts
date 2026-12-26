import { type GameProjectData, type LocalizedText, type MapData, resolvePlacementDefinition } from '@pixelrpg/engine'

import { wordsOf } from './find-in-game.model.ts'

interface Named {
  readonly id: string
  readonly name?: LocalizedText
  readonly title?: LocalizedText
  readonly names?: Readonly<Record<string, string>>
}

/** What a page calls it: a thing without a name goes by its id. */
const isCalled = (name: string, { id, name: own, title, names }: Named): boolean =>
  [id, ...wordsOf(own), ...wordsOf(title), ...Object.values(names ?? {})].includes(name)

/**
 * How many things of the game go by `name`. For what can only be told by its
 * name: whether something that a friend removed is there again.
 */
export function thingsCalled(name: string, project: GameProjectData | null, maps: readonly MapData[]): number {
  if (!project) return 0
  const { entityLibrary = [], items = [], routines = [], tasks = [] } = project
  const placed = maps.flatMap(({ objectPlacements = [] }) =>
    objectPlacements.map((placement): Named => {
      const { name, names } = resolvePlacementDefinition(placement, entityLibrary) ?? placement.overrides ?? {}
      return { id: placement.id, name, names }
    }),
  )
  const parts = maps.flatMap((map): Named[] => [map, ...map.layers, ...(map.zones ?? [])])
  const all: Named[] = [...entityLibrary, ...items, ...routines, ...tasks, ...placed, ...parts]
  return all.filter((one) => isCalled(name, one)).length
}
