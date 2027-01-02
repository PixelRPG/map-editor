import {
  effectiveLanguages,
  type GameProjectData,
  type MapData,
  resolvePlacementDefinition,
  resolveText,
} from '@pixelrpg/engine'

/** One picture of a sheet. */
export interface PictureRef {
  readonly spriteSetId: string
  readonly spriteId: number
}

/** One picture of several tiles of a sheet, row by row. */
export interface PieceRef {
  readonly spriteSetId: string
  readonly spriteIds: readonly number[]
  readonly columns: number
}

/** Several pictures of a sheet that change together. */
export type TogetherRef = Omit<PieceRef, 'columns'>

/** Where one picture is seen, in numbers. */
export interface PictureUse {
  readonly maps: number
  /** How often on those maps, on the ground and as a thing. */
  readonly times: number
  /** People and things of the library, whether they are on a map or not. */
  readonly things: number
  readonly items: number
  /** How many choose it, each cell of the ground, each thing and each item once: who would keep the old one if one of them gets its own. */
  readonly choices: number
}

/** Everything that would lose its picture with a sheet, by the names a person knows. */
export interface SheetUsers {
  /** Maps painted with it, or with a thing on them that has a picture of its own from it. */
  readonly maps: readonly string[]
  /** People and things of the library. */
  readonly things: readonly string[]
  readonly items: readonly string[]
  /** Scenes with a step that shows a picture of it. */
  readonly scenes: readonly string[]
  /** Ground brushes of its own sheet, where it is about one picture. */
  readonly grounds?: readonly string[]
}

type Project = Pick<GameProjectData, 'entityLibrary' | 'items' | 'languages' | 'routines'>

/** Who draws with the sheet `id`. A map that only lists it, and has no cell of it, does not. */
export const sheetUsers = (id: string, project: Project, maps: readonly MapData[]): SheetUsers =>
  usersOf((value) => value.spriteSetId === id, project, maps)

/** Who names one of the pictures `ids` of a sheet, or one of its `animations`. */
export function pictureUsers(
  { spriteSetId, ids, animations }: PicturesOfSheet,
  project: Project,
  maps: readonly MapData[],
): SheetUsers {
  const shows = ({ spriteId, animationId }: Naming) =>
    ids.includes(spriteId as number) || animations.includes(animationId as string)
  return usersOf((value) => value.spriteSetId === spriteSetId && shows(value), project, maps)
}

export interface PicturesOfSheet {
  readonly spriteSetId: string
  readonly ids: readonly number[]
  readonly animations: readonly string[]
}

/** The fields with which something says what it looks like. */
interface Naming {
  readonly spriteSetId?: unknown
  readonly spriteId?: unknown
  readonly animationId?: unknown
}

function usersOf(isMeant: (value: Naming) => boolean, project: Project, maps: readonly MapData[]): SheetUsers {
  const locale = effectiveLanguages(project.languages).default
  const does = (value: unknown) => names(value, isMeant)
  return {
    maps: maps.filter((map) => does(drawnParts(map))).map((map) => map.name?.trim() || map.id),
    things: (project.entityLibrary ?? []).filter(does).map((thing) => thing.name || thing.id),
    items: (project.items ?? []).filter(does).map(({ name }) => resolveText(name, locale, locale)),
    scenes: (project.routines ?? []).filter(does).map((scene) => scene.name || scene.id),
  }
}

/** Who draws with any of several sheets, each name once. */
export function usersOfAll(users: readonly SheetUsers[]): SheetUsers {
  const together = (of: (one: SheetUsers) => readonly string[]) => [...new Set(users.flatMap(of))]
  return {
    maps: together(({ maps }) => maps),
    things: together(({ things }) => things),
    items: together(({ items }) => items),
    scenes: together(({ scenes }) => scenes),
  }
}

export function isUsed({ maps, things, items, scenes, grounds = [] }: SheetUsers): boolean {
  return [maps, things, items, scenes, grounds].some((names) => names.length > 0)
}

/** What the editor remembers about a map (`editorData`) shows nothing in the game. */
const drawnParts = ({ layers, floor, objectPlacements }: MapData) => [layers, floor, objectPlacements]

/**
 * How many maps draw with each sheet that a map lists. Reads each map once, however many sheets there are.
 * `entryOf` names the sheet that stands for it where several are listed as one: a map with two of them is one map.
 */
export function countMapsBySheet(
  maps: readonly MapData[],
  entryOf: (spriteSetId: string) => string = (id) => id,
): Map<string, number> {
  const counts = new Map(
    maps.flatMap((map) => map.spriteSets?.map((ref): [string, number] => [entryOf(ref.id), 0]) ?? []),
  )
  for (const map of maps) {
    for (const id of new Set([...addNamed(drawnParts(map), new Set())].map(entryOf))) {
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

function names(value: unknown, isMeant: (value: Naming) => boolean): boolean {
  if (typeof value !== 'object' || value === null) return false
  // Not `Object.values`, for the same reason as in `addNamed`.
  return isMeant(value) || Object.keys(value).some((key) => names((value as Record<string, unknown>)[key], isMeant))
}

/**
 * Where the picture `ref` is seen. A thing that looks different on a map than in the library counts there as it looks.
 * One of several tiles counts once for each place it stands in, also where only some of them are there.
 */
export function pictureUse(
  ref: PictureRef | PieceRef | TogetherRef,
  project: Project,
  maps: readonly MapData[],
): PictureUse {
  const library = project.entityLibrary ?? []
  const ids: readonly unknown[] = 'spriteIds' in ref ? ref.spriteIds : [ref.spriteId]
  const isMeant = ({ spriteSetId, spriteId }: Naming) => spriteSetId === ref.spriteSetId && ids.includes(spriteId)
  const shows = (value: unknown) => names(value, isMeant)
  const onMaps = maps.map((map) => {
    const { layers, floor, objectPlacements = [] } = map
    const ground = 'columns' in ref ? timesStanding(map, ref) : timesShown([layers, floor], isMeant)
    const things = objectPlacements.filter((placement) => shows(resolvePlacementDefinition(placement, library)))
    const ownLooks = objectPlacements.filter(({ inline, overrides }) => shows([inline, overrides]))
    return { times: ground + things.length, choices: ground + ownLooks.length }
  })
  const things = library.filter(shows).length
  const items = (project.items ?? []).filter(shows).length
  return {
    maps: onMaps.filter(({ times }) => times > 0).length,
    times: sumOf(onMaps.map(({ times }) => times)),
    things,
    items,
    choices: sumOf(onMaps.map(({ choices }) => choices)) + things + items,
  }
}

/** The tiles of a picture can lie on several layers, a crown above the hero and the trunk below. */
function timesStanding({ layers, floor }: MapData, { spriteSetId, spriteIds, columns }: PieceRef): number {
  const at = new Map(spriteIds.map((id, i) => [id, i]))
  const corners = new Set<string>()
  for (const { sprites = [] } of layers) {
    for (const sprite of sprites) {
      const i = sprite.spriteSetId === spriteSetId ? at.get(sprite.spriteId) : undefined
      if (i !== undefined) corners.add(`${sprite.x - (i % columns)},${sprite.y - Math.floor(i / columns)}`)
    }
  }
  return corners.size + (floor?.spriteSetId === spriteSetId && at.has(floor.spriteId) ? 1 : 0)
}

const sumOf = (numbers: readonly number[]): number => numbers.reduce((sum, number) => sum + number, 0)

function timesShown(value: unknown, isMeant: (value: Naming) => boolean): number {
  if (typeof value !== 'object' || value === null) return 0
  let count = isMeant(value) ? 1 : 0
  // Not `Object.values`, for the same reason as in `addNamed`.
  for (const key of Object.keys(value)) {
    const inner = (value as Record<string, unknown>)[key]
    if (typeof inner === 'object' && inner !== null) count += timesShown(inner, isMeant)
  }
  return count
}
