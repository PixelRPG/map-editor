import type { CreditEntry } from '../types/data/CreditEntry.ts'
import type { GameProjectData } from '../types/data/GameProjectData.ts'
import type { MapData } from '../types/data/MapData.ts'
import type { SpriteSetData } from '../types/data/SpriteSetData.ts'

export type CreditedProject = Pick<
  GameProjectData,
  'credits' | 'spriteSets' | 'entityLibrary' | 'items' | 'routines' | 'maps' | 'properties'
>

/** What is loaded of a project, to see which pictures it draws with. */
export interface LoadedPictures {
  readonly maps: readonly MapData[]
  sheet(id: string): Pick<SpriteSetData, 'properties' | 'kind'> | null | undefined
}

/** Licences that ask for no line. Anything else is taken to ask for one, also a licence nobody wrote down. */
const FREE_LICENCE = /^\s*(cc0|cc-?zero|public domain|0bsd|unlicense)\b/i

/**
 * The credits as the player reads them. A new game brings more pictures along
 * than it uses; who drew one that nobody will see is named only where its
 * licence asks for that. Pictures of one's own are the author's.
 */
export function shownCredits(project: CreditedProject, loaded: LoadedPictures): CreditEntry[] {
  const { credits = [], spriteSets = [] } = project
  const isUsed = usedSheets(project, loaded)
  const shown = credits.filter((entry) => {
    const about = spriteSets.find(({ id }) => isAboutSheet(entry, id))
    return !about || isUsed(about) || !FREE_LICENCE.test(entry.license ?? '')
  })
  const author = String(project.properties?.author ?? '').trim()
  const hasOwn = spriteSets.some((ref) => isUsed(ref) && isOwnSheet(ref, loaded.sheet(ref.id)))
  if (!author || !hasOwn || shown.some(({ role, name }) => role === 'art' && name.includes(author))) return shown
  return [{ id: 'own-pictures', role: 'art', name: author }, ...shown]
}

type SheetRef = GameProjectData['spriteSets'][number]

/** A pack names its credit after its sheet: `plum` is credited by `plum-figure`, `roguelike` by `roguelike-pack`. */
function isAboutSheet({ role, id }: CreditEntry, sheetId: string): boolean {
  return role === 'art' && [sheetId, `${sheetId}-figure`, `${sheetId}-pack`].includes(id)
}

/** Everything the app brings along has a category in the project or a maker in the sheet; an imported picture has neither. */
function isOwnSheet({ category }: SheetRef, sheet: ReturnType<LoadedPictures['sheet']>): boolean {
  return Boolean(sheet) && category === undefined && !sheet?.properties?.author
}

function usedSheets({ entityLibrary, items, routines, maps }: CreditedProject, loaded: LoadedPictures) {
  const ids = new Set<string>()
  collect([entityLibrary, items, routines], ids)
  for (const { layers, floor, objectPlacements } of loaded.maps) {
    collect([floor, objectPlacements], ids)
    for (const { sprites = [] } of layers ?? []) for (const { spriteSetId } of sprites) ids.add(spriteSetId)
  }
  // What is painted on a map that is still to be loaded, nobody knows; people are in the library.
  const knowsAll = loaded.maps.length >= (maps?.length ?? 0)
  return ({ id }: SheetRef): boolean =>
    ids.has(id) || (!knowsAll && (loaded.sheet(id)?.kind ?? 'tileset') === 'tileset')
}

function collect(value: unknown, ids: Set<string>): void {
  if (typeof value !== 'object' || value === null) return
  for (const [key, inner] of Object.entries(value)) {
    if (key === 'spriteSetId' && typeof inner === 'string') ids.add(inner)
    else collect(inner, ids)
  }
}
