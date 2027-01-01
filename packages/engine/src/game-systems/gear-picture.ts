import type { Graphic } from 'excalibur'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { itemPicture } from '../services/item-picture.ts'
import { type ItemDefinition, wornSheetOf } from '../types/data/index.ts'
import type { GameSystemRuntimeContext } from './game-system-spec.ts'

/** The picture of an item, by its id. */
export function iconOf({
  items,
  entityLibrary,
  sprite,
}: Pick<GameSystemRuntimeContext, 'items' | 'entityLibrary' | 'sprite'>): (itemId: string) => Graphic | undefined {
  return (itemId) => {
    const item = items?.find(({ id }) => id === itemId)
    const picture = item && itemPicture(item, entityLibrary)
    return picture ? sprite?.(picture) : undefined
  }
}

/** What a piece of gear looks like on a figure. Nothing for one that its author does not want seen. */
export interface GearPictures {
  /** The picture of the item. */
  readonly icon: (itemId: string) => Graphic | undefined
  /** The sheet with it on the figure of the sheet `figure`: `null` where none was drawn, `undefined` while it is not loaded. */
  readonly sheet: (itemId: string, figure: string) => SpriteSetResource | null | undefined
}

export function gearPictures({
  items,
  entityLibrary,
  sprite,
  sheet,
}: Pick<GameSystemRuntimeContext, 'items' | 'entityLibrary' | 'sprite' | 'sheet'>): GearPictures {
  const seen = (itemId: string): ItemDefinition | undefined =>
    items?.find(({ id, look }) => id === itemId && !look?.isHidden)
  const pictureOf = iconOf({ items, entityLibrary, sprite })
  return {
    icon: (itemId) => (seen(itemId) ? pictureOf(itemId) : undefined),
    sheet: (itemId, figure) => {
      const item = seen(itemId)
      const id = item && wornSheetOf(item, figure)
      return id === undefined ? null : sheet?.(id)
    },
  }
}
