import type { Graphic } from 'excalibur'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { itemPicture } from '../services/bag-menu.ts'
import { type ItemDefinition, wornSheetOf } from '../types/data/index.ts'
import type { GameSystemRuntimeContext } from './game-system-spec.ts'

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
  return {
    icon: (itemId) => {
      const item = seen(itemId)
      const picture = item && itemPicture(item, entityLibrary)
      return picture ? sprite?.(picture) : undefined
    },
    sheet: (itemId, figure) => {
      const item = seen(itemId)
      const id = item && wornSheetOf(item, figure)
      return id === undefined ? null : sheet?.(id)
    },
  }
}
