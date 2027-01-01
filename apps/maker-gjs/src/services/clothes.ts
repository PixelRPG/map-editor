import {
  type EntityDefinition,
  type GameProjectData,
  ITEM_SLOTS,
  type ItemDefinition,
  sameJsonValue,
  shownCellSize,
  type SpriteSetData,
  type WornSheet,
  wornSheetOf,
} from '@pixelrpg/engine'

import { canDrawClothes } from './clothes-drawing.ts'
import { listCharacterViewModels } from './cast-controller-view-model.ts'
import { spriteSetLabel } from './figures.ts'
import { nameHere } from './picture-name.ts'

/** A figure of the game that can have something on. People who look alike are one: clothes are drawn for the look. */
export interface Wearer {
  /** The id of the figure's own sheet. */
  readonly figure: string
  /** Who looks like that. */
  readonly name: string
  /** One plays them, so clothes are seen on them first. */
  readonly isHero: boolean
  /** The items somebody who looks like that wears or holds without being played (`outfit`). */
  readonly outfit: readonly string[]
}

/** A sheet of clothes there is. */
export interface ClothesSheet {
  readonly id: string
  readonly name: string
}

export interface Wardrobe {
  /** Heroes first, then the others in the order of the cast. */
  readonly wearers: readonly Wearer[]
  /** The clothes that fit a figure: drawn on a picture as large as theirs. */
  fitting(figure: string): readonly ClothesSheet[]
  /** One can draw clothes for that figure, or go on with those in `spriteSetId`. */
  canDraw(figure: string, spriteSetId: string | null): boolean
}

interface Dressed {
  readonly data:
    | Pick<GameProjectData, 'entityLibrary' | 'playerActorId' | 'moreHeroes' | 'languages' | 'plainTextLanguage'>
    | null
    | undefined
  readonly spriteSets: ReadonlyMap<string, { readonly data?: SpriteSetData | null }>
}

/** Who can have something on in this game, and which clothes there are for them. `locale` is the language of the app. */
export function wardrobeOf({ data, spriteSets }: Dressed, locale: string): Wardrobe {
  const heroes = new Set([data?.playerActorId, ...(data?.moreHeroes ?? [])])
  const looks = new Map<string, { names: string[]; isHero: boolean; outfit: string[] }>()
  for (const { id, name: plain, spriteSetId } of data ? listCharacterViewModels(data) : []) {
    if (!data || !spriteSets.get(spriteSetId)?.data) continue
    const def = data.entityLibrary?.find((one) => one.id === id)
    const name = nameHere(def ?? { name: plain }, data, locale)
    const look = looks.get(spriteSetId) ?? { names: [], isHero: false, outfit: [] }
    looks.set(spriteSetId, {
      names: look.names.includes(name) ? look.names : [...look.names, name],
      isHero: look.isHero || heroes.has(id),
      outfit: [...look.outfit, ...outfitOf(def)],
    })
  }
  const wearers = [...looks].map(([figure, { names, isHero, outfit }]) => ({
    figure,
    name: names.join(', '),
    isHero,
    outfit,
  }))
  return {
    wearers: [...wearers.filter(({ isHero }) => isHero), ...wearers.filter(({ isHero }) => !isHero)],
    fitting: (figure) => {
      const own = spriteSets.get(figure)?.data
      if (!own) return []
      return [...spriteSets].flatMap(([id, { data: sheet }]) =>
        sheet?.kind === 'clothes' && sameJsonValue(shownCellSize(sheet), shownCellSize(own))
          ? [{ id, name: spriteSetLabel(id, sheet) }]
          : [],
      )
    },
    canDraw: (figure, id) => canDrawClothes(spriteSets.get(figure)?.data, id ? spriteSets.get(id)?.data : null),
  }
}

/** The items somebody has on, in any of their states. */
function outfitOf(def: EntityDefinition | undefined): string[] {
  const lists = [def?.components, ...(def?.states ?? []).map(({ components }) => components)]
  return lists.flatMap((components) =>
    (components ?? [])
      .filter(({ type }) => type === 'outfit')
      .flatMap((outfit) => ITEM_SLOTS.flatMap((slot) => (typeof outfit[slot] === 'string' ? [outfit[slot]] : []))),
  )
}

/** What the form says about one figure and the item. */
export interface WearerLine extends Wearer {
  /** The sheet that shows the item on them; none yet = `null`. */
  readonly spriteSetId: string | null
  readonly canDraw: boolean
  /** The game has other clothes of their size to choose from. */
  readonly canChoose: boolean
}

export interface WearerLines {
  /** The heroes, everybody the item was drawn for, and whoever has it on. */
  readonly own: readonly WearerLine[]
  /** The others who could wear a picture the item has already, with that picture. */
  readonly alsoFor: readonly (Wearer & { readonly spriteSetId: string })[]
}

/** The figures in the form of the item `itemId` that has `sheets`. */
export function wearerLines(
  { wearers, fitting, canDraw }: Wardrobe,
  sheets: readonly WornSheet[],
  itemId = '',
): WearerLines {
  const known = wearers.map((wearer) => {
    const fits = fitting(wearer.figure)
    const has = wornSheetOf({ look: { sheets } }, wearer.figure) ?? null
    const isAsked = wearer.isHero || wearer.outfit.includes(itemId)
    const already = fits.find(({ id }) => sheets.some(({ spriteSetId }) => spriteSetId === id))
    return { wearer, has, isAsked, already, canChoose: fits.some(({ id }) => id !== has) }
  })
  return {
    own: known
      .filter(({ isAsked, has }) => isAsked || has)
      .map(({ wearer, has, canChoose }) => ({
        ...wearer,
        spriteSetId: has,
        canDraw: canDraw(wearer.figure, has),
        canChoose,
      })),
    alsoFor: known.flatMap(({ wearer, has, isAsked, already }) =>
      !isAsked && !has && already ? [{ ...wearer, spriteSetId: already.id }] : [],
    ),
  }
}

/** Who has the same clothes on: how many items, and the figures. */
export interface ClothesUse {
  readonly items: number
  readonly figures: readonly string[]
  /** There is somebody beside the one figure in the one form. */
  readonly isShared: boolean
}

/** Who wears the clothes `id`: in the form of the item `itemId` with `sheets`, and by what the other `items` are saved with. */
export function clothesUse(
  id: string,
  { itemId, sheets }: { readonly itemId: string; readonly sheets: readonly WornSheet[] },
  items: readonly Pick<ItemDefinition, 'id' | 'look'>[],
): ClothesUse {
  const worn = [
    { id: itemId, sheets },
    ...items.flatMap(({ id: other, look }) => (other === itemId ? [] : [{ id: other, sheets: look?.sheets ?? [] }])),
  ]
    .flatMap(({ id: item, sheets: own }) => own.map((sheet) => ({ ...sheet, item })))
    .filter(({ spriteSetId }) => spriteSetId === id)
  return {
    items: new Set(worn.map(({ item }) => item)).size,
    figures: [...new Set(worn.map(({ figure }) => figure))],
    isShared: worn.length > 1,
  }
}

/** `sheets` with `spriteSetId` for `figure`, or without any for them. */
export function wornBy(sheets: readonly WornSheet[], figure: string, spriteSetId: string | null): readonly WornSheet[] {
  const at = sheets.findIndex((sheet) => sheet.figure === figure)
  if (!spriteSetId) return sheets.filter((sheet) => sheet.figure !== figure)
  if (at < 0) return [...sheets, { figure, spriteSetId }]
  return sheets.map((sheet, i) => (i === at ? { ...sheet, spriteSetId } : sheet))
}
