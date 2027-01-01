import { isDrawnMovement, type SpriteDataSet } from '@pixelrpg/engine'
import { pngOf, textureOf } from '@pixelrpg/gjs/drawing-picture'

import { keepPiece } from './own-pieces.ts'
import type { PicturePlace, PiecePlace } from './picture-edits.ts'
import type { ProjectStore } from './project-store.ts'
import type { WholePicture } from './whole-picture.ts'

type CopyStore = Pick<ProjectStore, 'pictures' | 'sheets' | 'resource' | 'comingSheets'>

/**
 * What is known of a picture, for its copy. It moves in the same way. Steps that are tiles of
 * the sheet would go on showing the one it is a copy of, so with those it stands still.
 */
function knownOf(picture: SpriteDataSet): SpriteDataSet {
  const { moves, ...known } = structuredClone(picture)
  return moves && !isDrawnMovement(moves) ? { ...known, moves } : known
}

/**
 * The same picture once more, behind the others on its sheet, with its walls,
 * its words and what it is made of. `null` when it could not be stored; the
 * store has said so then.
 */
export async function copyPicture(
  { pictures, sheets, resource }: Pick<CopyStore, 'pictures' | 'sheets' | 'resource'>,
  { spriteSetId, spriteId }: PicturePlace,
): Promise<PicturePlace | null> {
  const picture = pictures.read({ spriteSetId, spriteId })
  const png = picture && pngOf(textureOf(picture))
  const like = resource?.spriteSets.get(spriteSetId)?.data?.sprites.find(({ id }) => id === spriteId)
  if (!png || !like) return null
  const ids = await sheets.addPictures(spriteSetId, [{ id: 0, png }], (draft, given) => {
    const at = draft.sprites.findIndex(({ id }) => id === given.get(0))
    const { id, col, row } = draft.sprites[at]
    draft.sprites[at] = { ...knownOf(like), id, col, row }
  })
  return ids ? { spriteSetId, spriteId: ids[0] } : null
}

/** The same for one of several tiles. It goes to the large drawings of whoever does it. */
export async function copyPiece(store: CopyStore, whole: WholePicture): Promise<PiecePlace | null> {
  const pictures = store.pictures.readTiles(whole)
  const known = store.resource?.spriteSets.get(whole.spriteSetId)?.data?.sprites ?? []
  const tiles = pictures?.map((picture, at) => {
    const like = known.find(({ id }) => id === whole.spriteIds[at])
    return { picture, like: like && knownOf(like) }
  })
  return tiles ? keepPiece(store, { ...whole, tiles }) : null
}
