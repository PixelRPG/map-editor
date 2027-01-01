import {
  type GameProjectData,
  type ItemDefinition,
  type Named,
  nameText,
  resolveText,
  textLanguages,
} from '@pixelrpg/engine'

import { whoLooksLike } from './own-figure.ts'
import { type PicturePlace, type PiecePlace, tilesOf } from './picture-edits.ts'
import type { ProjectStore } from './project-store.ts'

type Languages = Pick<GameProjectData, 'languages' | 'plainTextLanguage'>

/** The name of somebody or something of the game in the language of the app, `locale`, when it has one there. */
export function nameHere(named: Named, project: Languages, locale: string): string {
  const languages = textLanguages(project)
  return resolveText(nameText(named, languages), locale, languages.plain) || (named.name ?? '')
}

/** Who of the library looks like that, by name. */
export const namesOfLook = (project: GameProjectData, spriteSetId: string, locale: string): string[] =>
  whoLooksLike(project, spriteSetId).map((one) => nameHere(one, project, locale))

/** An item in the language of the app. */
export const itemNameHere = ({ name }: Pick<ItemDefinition, 'name'>, project: Languages, locale: string): string =>
  resolveText(name, locale, textLanguages(project).default)

/**
 * What a picture shows. A sheet has its names in one language only, so the
 * thing or the item that looks like it is asked first. Only its look counts:
 * an open chest is no "Chest" because a chest turns into it. `translated` knows
 * the names in the sheets we ship.
 */
export function nameOfPicture(
  { data, resource }: Pick<ProjectStore, 'data' | 'resource'>,
  place: PicturePlace | PiecePlace,
  locale: string,
  translated: (sheetName: string) => string | null,
): string | undefined {
  const tiles = tilesOf(place)
  const isIt = (look: unknown) => {
    const { spriteSetId, spriteId } = (look ?? {}) as Partial<PicturePlace>
    return spriteSetId === place.spriteSetId && spriteId !== undefined && tiles.includes(spriteId)
  }
  const thing = data?.entityLibrary?.find(({ components }) =>
    components.some((component) => component.type === 'visual' && isIt(component)),
  )
  if (data && thing?.name) return nameHere(thing, data, locale)
  const item = data?.items?.find(({ icon }) => isIt(icon))
  if (data && item) return itemNameHere(item, data, locale)
  const sprites = resource?.spriteSets.get(place.spriteSetId)?.data?.sprites
  const name = sprites?.find(({ id }) => id === tiles[0])?.name
  return name && (translated(name) ?? name)
}
