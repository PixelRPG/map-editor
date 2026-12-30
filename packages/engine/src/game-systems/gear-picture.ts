import type { Graphic } from 'excalibur'
import { itemPicture } from '../services/bag-menu.ts'
import type { GameSystemRuntimeContext } from './game-system-spec.ts'

/** The picture of a piece of gear on a figure, by the id of the item; nothing for one that its author does not want seen. */
export function gearPicture({
  items,
  entityLibrary,
  sprite,
}: Pick<GameSystemRuntimeContext, 'items' | 'entityLibrary' | 'sprite'>): (itemId: string) => Graphic | undefined {
  return (itemId) => {
    const item = items?.find(({ id }) => id === itemId)
    const picture = item && !item.look?.isHidden && itemPicture(item, entityLibrary)
    return picture ? sprite?.(picture) : undefined
  }
}
