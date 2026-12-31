import { effectiveLanguages, type GameProjectData, type MapData, resolveText } from '@pixelrpg/engine'

/** Everything that would lose its picture with a sheet, by the names a person knows. */
export interface SheetUsers {
  /** Maps painted with it, or with a thing on them that has a picture of its own from it. */
  readonly maps: readonly string[]
  /** People and things of the library. */
  readonly things: readonly string[]
  readonly items: readonly string[]
  /** Scenes with a step that shows a picture of it. */
  readonly scenes: readonly string[]
}

type Project = Pick<GameProjectData, 'entityLibrary' | 'items' | 'languages' | 'routines'>

/** Who draws with the sheet `id`. A map that only lists it, and has no cell of it, does not. */
export function sheetUsers(id: string, project: Project, maps: readonly MapData[]): SheetUsers {
  const locale = effectiveLanguages(project.languages).default
  return {
    maps: maps.filter((map) => drawsWith(map, id)).map((map) => map.name?.trim() || map.id),
    things: (project.entityLibrary ?? []).filter((thing) => names(thing, id)).map((thing) => thing.name || thing.id),
    items: (project.items ?? []).filter((item) => names(item, id)).map(({ name }) => resolveText(name, locale, locale)),
    scenes: (project.routines ?? []).filter((scene) => names(scene, id)).map((scene) => scene.name || scene.id),
  }
}

export function isUsed({ maps, things, items, scenes }: SheetUsers): boolean {
  return maps.length + things.length + items.length + scenes.length > 0
}

/** What the editor remembers about a map (`editorData`) shows nothing in the game. */
const drawnParts = ({ layers, floor, objectPlacements }: MapData) => [layers, floor, objectPlacements]

function drawsWith(map: MapData, id: string): boolean {
  return names(drawnParts(map), id)
}

/** How many maps draw with each sheet that a map lists. Reads each map once, however many sheets there are. */
export function countMapsBySheet(maps: readonly MapData[]): Map<string, number> {
  const counts = new Map(maps.flatMap((map) => map.spriteSets?.map((ref): [string, number] => [ref.id, 0]) ?? []))
  for (const map of maps) {
    for (const id of addNamed(drawnParts(map), new Set())) {
      const count = counts.get(id)
      if (count !== undefined) counts.set(id, count + 1)
    }
  }
  return counts
}

/** Add every sheet that is named anywhere in `value` to `found`. */
function addNamed(value: object, found: Set<string>): Set<string> {
  // Not `Object.entries`: a pair for each field of ten thousands of cells took most of the time.
  for (const key of Object.keys(value)) {
    const inner = (value as Record<string, unknown>)[key]
    if (typeof inner === 'object' && inner !== null) addNamed(inner, found)
    else if (key === 'spriteSetId' && typeof inner === 'string') found.add(inner)
  }
  return found
}

/** Every sheet that `value` draws with. */
export function sheetsNamedIn(value: object): ReadonlySet<string> {
  return addNamed(value, new Set())
}

/** Every sheet that `map` shows a picture of. */
export const sheetsDrawnOn = (map: MapData): ReadonlySet<string> => sheetsNamedIn(drawnParts(map))

function names(value: unknown, id: string): boolean {
  if (typeof value !== 'object' || value === null) return false
  return Object.entries(value).some(([key, inner]) => (key === 'spriteSetId' ? inner === id : names(inner, id)))
}
