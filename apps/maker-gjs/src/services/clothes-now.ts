import { emptyPicture, mirroredPicture, type Picture, type Size } from '@pixelrpg/drawing'
import { type ItemDefinition, type SpriteSetData, type WornSheet, wornFrame, wornSheetOf } from '@pixelrpg/engine'

import { canDrawClothes, CLOTHES_SIDES } from './clothes-drawing.ts'
import type { ProjectStore } from './project-store.ts'
import type { ClothesOnFigure, ReadProposed, WaitingProposal } from './proposals.ts'

type ClothesStore = Pick<ProjectStore, 'resource' | 'pictures' | 'items'>

export interface ClothesNow {
  readonly item: ItemDefinition
  /** As large as the figure. */
  readonly size: Size
  /** The sheet the item has for the figure; `null` while nobody drew one. */
  readonly spriteSetId: string | null
  /** One for each of the `CLOTHES_SIDES`, empty where nothing is drawn. */
  readonly sides: readonly Picture[]
  /** The figure itself from there, where it has that side. */
  readonly below: ReadonlyArray<Picture | null>
}

/** What an item looks like on a figure as both are now; `null` when one of them is gone, or nobody can draw there. */
export function clothesNow(store: ClothesStore, { item: id, figure }: ClothesOnFigure): ClothesNow | null {
  const { resource, pictures } = store
  const item = store.items().find((one) => one.id === id)
  const look = resource?.spriteSets.get(figure)?.data
  if (!item || !look || !isWorn(item)) return null
  const spriteSetId = wornSheetOf(item, figure) ?? null
  const clothes = spriteSetId ? resource?.spriteSets.get(spriteSetId)?.data : null
  if ((spriteSetId && !clothes) || !canDrawClothes(look, clothes)) return null
  const size = { width: look.spriteWidth, height: look.spriteHeight }
  const seen = (sheet: string, { characterAnimations = [] }: SpriteSetData) =>
    CLOTHES_SIDES.map((side) => {
      const frame = wornFrame(characterAnimations, side)
      const picture = frame && pictures.read({ spriteSetId: sheet, spriteId: frame.spriteId })
      return picture && frame.mirrored ? mirroredPicture(picture) : picture
    })
  const drawn = spriteSetId && clothes ? seen(spriteSetId, clothes) : [null, null, null]
  return { item, size, spriteSetId, sides: drawn.map((side) => side ?? emptyPicture(size)), below: seen(figure, look) }
}

/** What a proposal for clothes is worn on, from the side it shows. */
export const belowProposed = (store: ClothesStore, { clothes, place }: WaitingProposal): Picture | null =>
  (clothes && 'spriteId' in place && clothesNow(store, clothes)?.below[place.spriteId]) || null

/** Whether it is seen on a body: what one holds is its icon, and nobody draws that on a figure. */
export const isWorn = ({ slot }: Pick<ItemDefinition, 'slot'>): boolean => slot !== undefined && slot !== 'hand'

/** The pictures of proposals as this game has them now. */
export const readProposed =
  (store: ClothesStore): ReadProposed =>
  (place, clothes) => {
    if (!clothes) return store.pictures.read(place)
    return ('spriteId' in place && clothesNow(store, clothes)?.sides[place.spriteId]) || null
  }

/** The sheets of an item, an empty list for one without. */
export const sheetsOf = ({ look }: Pick<ItemDefinition, 'look'>): readonly WornSheet[] => look?.sheets ?? []
