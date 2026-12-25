import { effectiveLanguages, type GameProjectData, type MapData, resolveText } from '@pixelrpg/engine'

/** Everything that would lose its picture with a sheet, by the names a person knows. */
export interface SheetUsers {
  /** Maps painted with it, or with a thing on them that has a picture of its own from it. */
  readonly maps: readonly string[]
  /** People and things of the library. */
  readonly things: readonly string[]
  readonly items: readonly string[]
}

type Project = Pick<GameProjectData, 'entityLibrary' | 'items' | 'languages'>

/** Who draws with the sheet `id`. A map that only lists it, and has no cell of it, does not. */
export function sheetUsers(id: string, project: Project, maps: readonly MapData[]): SheetUsers {
  const locale = effectiveLanguages(project.languages).default
  return {
    maps: maps.filter((map) => drawsWith(map, id)).map((map) => map.name?.trim() || map.id),
    things: (project.entityLibrary ?? []).filter((thing) => names(thing, id)).map((thing) => thing.name || thing.id),
    items: (project.items ?? []).filter((item) => names(item, id)).map(({ name }) => resolveText(name, locale, locale)),
  }
}

export function isUsed({ maps, things, items }: SheetUsers): boolean {
  return maps.length + things.length + items.length > 0
}

/** What the editor remembers about a map (`editorData`) shows nothing in the game. */
function drawsWith({ layers, floor, objectPlacements }: MapData, id: string): boolean {
  return names([layers, floor, objectPlacements], id)
}

/** How many maps draw with each sheet. */
export function countMapsBySheet(maps: readonly MapData[]): Map<string, number> {
  const ids = new Set(maps.flatMap((map) => map.spriteSets?.map((ref) => ref.id) ?? []))
  return new Map([...ids].map((id) => [id, maps.filter((map) => drawsWith(map, id)).length]))
}

function names(value: unknown, id: string): boolean {
  if (typeof value !== 'object' || value === null) return false
  return Object.entries(value).some(([key, inner]) => (key === 'spriteSetId' ? inner === id : names(inner, id)))
}
