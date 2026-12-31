import { pngOf, textureOf } from '@pixelrpg/gjs/drawing-picture'

import type { PicturePlace } from './picture-edits.ts'
import type { ProjectStore } from './project-store.ts'

/**
 * The same picture once more, behind the others on its sheet, with its walls,
 * its words and what it is made of. `null` when it could not be stored; the
 * store has said so then.
 */
export async function copyPicture(
  { pictures, sheets, resource }: Pick<ProjectStore, 'pictures' | 'sheets' | 'resource'>,
  { spriteSetId, spriteId }: PicturePlace,
): Promise<PicturePlace | null> {
  const picture = pictures.read({ spriteSetId, spriteId })
  const png = picture && pngOf(textureOf(picture))
  const like = resource?.spriteSets.get(spriteSetId)?.data?.sprites.find(({ id }) => id === spriteId)
  if (!png || !like) return null
  const ids = await sheets.addPictures(spriteSetId, [{ id: 0, png }], (draft, given) => {
    const at = draft.sprites.findIndex(({ id }) => id === given.get(0))
    const { id, col, row } = draft.sprites[at]
    draft.sprites[at] = { ...structuredClone(like), id, col, row }
  })
  return ids ? { spriteSetId, spriteId: ids[0] } : null
}
