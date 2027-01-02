import {
  isDrawnMovement,
  pieceOfSprite,
  type SpriteDataSet,
  type SpriteSetData,
  terrainSpriteIds,
} from '@pixelrpg/engine'
import { pngOf, textureOf } from '@pixelrpg/gjs/drawing-picture'
import { gettext as _ } from 'gettext'

import type { PicturePlace } from './picture-edits.ts'
import { isOwnPieces } from './drawn-sheets.ts'
import { pieceOnSheet, sayPiece, spritesOf } from './piece-on-sheet.ts'
import type { ProjectStore } from './project-store.ts'
import { isUsed, pictureUsers, type SheetUsers } from './sheet-users.ts'
import type { UndoOffer } from './undo-toasts.ts'

type Sheet = Pick<SpriteSetData, 'sprites' | 'pieces'>

/** What became of a drawing somebody wants to be rid of: gone, with the way back, or still used by somebody. */
export type DrawingDeletion = { readonly name: string } & (
  | { readonly offer: UndoOffer }
  | { readonly users: SheetUsers }
)

/** The pictures that are steps in the movement of one of `sprites`, and not one of them. */
function stepsOf(sprites: readonly SpriteDataSet[]): number[] {
  const own = new Set(sprites.map(({ id }) => id))
  const steps = sprites.flatMap(({ moves }) => (isDrawnMovement(moves) ? moves.frames : []))
  return [...new Set(steps.map(({ spriteId }) => spriteId))].filter((id) => !own.has(id))
}

/** Whether a picture is only there for another one that moves. */
export const isStepOfAnother = ({ sprites }: Sheet, spriteId: number): boolean =>
  sprites.some((sprite) => stepsOf([sprite]).includes(spriteId))

/** How many pictures somebody drew on a sheet: one of several tiles is one, and so is one that moves. */
export function countDrawings(spriteSetId: string, { sprites, pieces = [] }: Sheet): number {
  if (isOwnPieces(spriteSetId)) return pieces.length
  const steps = new Set(sprites.flatMap((sprite) => stepsOf([sprite])))
  return sprites.filter(({ id }) => !steps.has(id)).length
}

type Store = Pick<
  ProjectStore,
  'data' | 'resource' | 'mapDatas' | 'liveEngine' | 'pictures' | 'sheets' | 'deleteSpriteSet'
>

/** Who shows one of the pictures `ids`, also on the open map, and which ground brushes paint with one. */
export function usersOfPictures(
  store: Pick<Store, 'data' | 'resource' | 'mapDatas' | 'liveEngine'>,
  spriteSetId: string,
  ids: readonly number[],
): SheetUsers {
  const engine = store.liveEngine()
  // What is painted on the open map counts as well.
  if (engine?.currentMapId) engine.releaseMap(engine.currentMapId)
  const terrains = store.resource?.spriteSets.get(spriteSetId)?.data?.terrains ?? []
  const grounds = terrains.filter((terrain) => ids.some((id) => terrainSpriteIds(terrain).has(id)))
  return {
    ...pictureUsers({ spriteSetId, ids, animations: [] }, store.data ?? {}, store.mapDatas()),
    grounds: grounds.map(({ name, id }) => name || id),
  }
}

/**
 * Delete one drawing, all of it when it has several tiles or steps. It stays as long as something shows it. The sheet
 * goes with the last one. `null` when it is gone already or could not be taken out; the store has said so then.
 */
export function deleteDrawing(store: Store, { spriteSetId, spriteId }: PicturePlace): DrawingDeletion | null {
  const { resource } = store
  const sheet = resource?.spriteSets.get(spriteSetId)?.data
  const shown = sheet?.sprites.find(({ id }) => id === spriteId)
  if (!sheet || !shown) return null
  const piece = pieceOfSprite(sheet, spriteId)?.piece
  const whole = piece ? pieceOnSheet(store, spriteSetId, piece) : null
  if (piece && !whole) return null
  const own = whole ? spritesOf(whole) : [shown]
  const ids = [...own.map(({ id }) => id), ...stepsOf(own)]
  const name = shown.name || _('Picture')
  const users = usersOfPictures(store, spriteSetId, ids)
  if (isUsed(users)) return { name, users }
  if (sheet.sprites.every(({ id }) => ids.includes(id))) {
    const offer = store.deleteSpriteSet(spriteSetId)
    return offer && { name, offer }
  }
  const pictures = store.pictures.readAll(ids.map((id) => ({ spriteSetId, spriteId: id })))
  const taken = store.sheets.takeOutPictures(spriteSetId, ids, (draft) => {
    if (whole) sayPiece(draft, whole, null)
  })
  if (!pictures || !taken) return null
  const spritesNow = () => resource.spriteSets.get(spriteSetId)?.data?.sprites
  const isThere = (id: number) => spritesNow()?.some((sprite) => sprite.id === id) ?? true
  // A step that another picture shows as well stayed.
  const gone = sheet.sprites.filter(({ id }) => ids.includes(id) && !isThere(id))
  const drawn = gone.flatMap(({ id }) => {
    const png = pngOf(textureOf(pictures[ids.indexOf(id)]))
    return png ? [{ id, png }] : []
  })
  return {
    name,
    offer: {
      // Somebody may have drawn another one in its place.
      left: () => store.resource === resource && !gone.some(({ id }) => isThere(id)),
      undo: () =>
        void store.sheets.addPictures(
          spriteSetId,
          drawn,
          (draft) => {
            for (const sprite of gone) Object.assign(draft.sprites.find(({ id }) => id === sprite.id) ?? {}, sprite)
            if (whole) sayPiece(draft, null, whole)
          },
          drawn.map(({ id }) => id),
        ),
    },
  }
}
