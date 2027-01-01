import type { Picture } from '@pixelrpg/drawing'
import { firstSpriteId, type SpriteSetImportResult } from '@pixelrpg/gjs'

import type { ThingPicture } from './new-thing.ts'
import { type DrawingPlace, keepDrawings } from './own-drawings.ts'
import type { ProjectStore } from './project-store.ts'
import { isUsed, pictureUsers } from './sheet-users.ts'
import type { BroughtPack } from './thing-pictures.ts'

/** The look of somebody or something new that is not in the game yet: a file they chose, or what they drew just now. */
export interface OwnLook {
  readonly sheet: SpriteSetImportResult
  readonly drawing?: OwnDrawing
}

export interface OwnDrawing {
  /** The one picture of a thing. It goes to the other drawings; a figure has a sheet of its own. */
  readonly picture?: Picture
  /** It is in the game, so the next one begins on empty paper. */
  finished(): void
  /** It is out of the game again, and the page begins with it, unless another was begun since. */
  unfinished(): void
}

export type BroughtLook = BroughtPack & { readonly picture: ThingPicture }

/** Put it into the game for who is called `name`; `null` when it could not be stored. */
export async function bringOwnLook(
  store: ProjectStore,
  { sheet, drawing }: OwnLook,
  name: string,
): Promise<BroughtLook | null> {
  const { data } = store
  const brought = await (drawing?.picture
    ? bringPicture(store, drawing.picture, name)
    : bringSheet(store, drawing ? { ...sheet, data: { ...sheet.data, name } } : sheet))
  if (!brought || !drawing) return brought
  drawing.finished()
  return {
    ...brought,
    undo() {
      if (!brought.undo()) return false
      if (store.data === data) drawing.unfinished()
      return true
    },
  }
}

async function bringSheet(store: ProjectStore, sheet: SpriteSetImportResult): Promise<BroughtLook | null> {
  const added = await store.comingSheets.import(sheet, { quiet: true })
  return (
    added && {
      isOwn: true,
      name: added.name,
      picture: { spriteSetId: added.id, ids: [firstSpriteId(sheet.data)] },
      undo: () => store.deleteSpriteSet(added.id, { isUndo: true }) !== null,
    }
  )
}

async function bringPicture(store: ProjectStore, picture: Picture, name: string): Promise<BroughtLook | null> {
  const { data } = store
  const [place] = (await keepDrawings(store, [{ picture, name }])) ?? []
  if (!place) return null
  return {
    isOwn: true,
    name,
    picture: { spriteSetId: place.spriteSetId, ids: [place.spriteId] },
    undo: () => store.data !== data || takeOut(store, place),
  }
}

/** Off the sheet again, and the sheet with it when there is nothing else on it. `false` where something shows the picture by now. */
function takeOut(store: ProjectStore, { spriteSetId, spriteId }: DrawingPlace): boolean {
  const engine = store.liveEngine()
  // What is painted on the open map counts as well.
  if (engine?.currentMapId) engine.releaseMap(engine.currentMapId)
  const ofPicture = { spriteSetId, ids: [spriteId], animations: [] }
  if (!store.data || isUsed(pictureUsers(ofPicture, store.data, store.mapDatas()))) return false
  const isLast = store.resource?.spriteSets.get(spriteSetId)?.data?.sprites.every(({ id }) => id === spriteId)
  if (isLast && store.deleteSpriteSet(spriteSetId, { isUndo: true })) return true
  return store.sheets.takeOutPictures(spriteSetId, [spriteId], () => {})
}
