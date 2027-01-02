import { emptyPicture, type Picture, tilesOfPicture } from '@pixelrpg/drawing'
import {
  buildingsIn,
  pictureOfBuilding,
  type SheetBuilding,
  type SheetPiece,
  type SpriteDataSet,
  type SpriteSetData,
  spriteOfPiece,
  tilesOfBuilding,
  withoutPiece,
  withPiece,
} from '@pixelrpg/engine'
import { pngOf, textureOf } from '@pixelrpg/gjs/drawing-picture'
import { gettext as _ } from 'gettext'

import { type DrawingStore, sheetOf } from './own-drawings.ts'
import type { PiecePlace } from './picture-edits.ts'
import type { ProjectStore } from './project-store.ts'

/** What the id of a sheet with large drawings begins with. */
export const OWN_PIECES = 'own-pieces'

/** Whether a sheet is one of those, whoever of a game with friends it belongs to. */
export const isOwnPieces = (spriteSetId: string): boolean => spriteSetId.startsWith(OWN_PIECES)

/** A picture of several tiles on a sheet, with all the sheet says of it: what one step of work brings, changes or takes. */
export interface PieceOnSheet {
  readonly spriteSetId: string
  /** How many tiles the sheet has in a row, for one that is not there yet. */
  readonly across: number
  readonly piece: SheetPiece
  /** Of its tiles, row by row. */
  readonly sprites: readonly SpriteDataSet[]
  readonly picture: Picture
  /** What is as big as one pulls it, and looks like this in its smallest size. */
  readonly building?: SheetBuilding
  /** The tiles of the building that are not in its picture: a window, a roof in another colour. Drawn below each other. */
  readonly more?: { readonly sprites: readonly SpriteDataSet[]; readonly picture: Picture }
}

/** All tiles that come and go with it. */
export const spritesOf = ({ sprites, more }: Pick<PieceOnSheet, 'sprites' | 'more'>): readonly SpriteDataSet[] =>
  more ? [...sprites, ...more.sprites] : sprites

type Shape = Pick<PieceOnSheet, 'spriteSetId' | 'piece' | 'sprites'>

export const placeOfPiece = ({ spriteSetId, piece, sprites }: Shape): PiecePlace => ({
  spriteSetId,
  spriteIds: sprites.map(({ id }) => id),
  columns: piece.columns,
})

/** What `piece` of a sheet is now, `null` where one of its tiles is gone or its file cannot be read. */
export function pieceOnSheet(
  { resource, pictures }: Pick<ProjectStore, 'resource' | 'pictures'>,
  spriteSetId: string,
  piece: SheetPiece,
): PieceOnSheet | null {
  const sheet = resource?.spriteSets.get(spriteSetId)?.data
  if (!sheet) return null
  const sprites = Array.from({ length: piece.columns * piece.rows }, (_one, i) =>
    spriteOfPiece(sheet, piece, i % piece.columns, Math.floor(i / piece.columns)),
  ).flatMap((id) => sheet.sprites.find((sprite) => sprite.id === id) ?? [])
  if (sprites.length < piece.columns * piece.rows) return null
  const picture = pictures.read(placeOfPiece({ spriteSetId, piece, sprites }))
  const building = buildingsIn(sheet).find((one) => {
    const own = pictureOfBuilding(sheet, one)
    return own?.col === piece.col && own.row === piece.row
  })
  if (!picture) return null
  const whole = { spriteSetId, across: sheet.columns, piece, sprites, picture }
  if (!building) return whole
  const own = new Set(sprites.map(({ id }) => id))
  const ids = new Set(tilesOfBuilding(building).filter((id) => !own.has(id)))
  // In the order of the building, where a colour that lost a tile is left out as in the app.
  const others = [...ids].flatMap((id) => sheet.sprites.find((sprite) => sprite.id === id) ?? [])
  if (others.length === 0) return { ...whole, building }
  const drawn = pictures.read({ spriteSetId, spriteIds: others.map(({ id }) => id), columns: 1 })
  return drawn && { ...whole, building, more: { sprites: others, picture: drawn } }
}

type PieceEditor = Pick<DrawingStore, 'resource' | 'sheets' | 'comingSheets'>

/**
 * Puts `to` on its sheet in the place of `from`, in one step: the picture, which
 * tiles it is, and the building. With `isNewSheet` a sheet is made for it, and
 * its id may be another one where that is taken. Answers the id of the sheet, `null` when it could not be stored; the store has said so then.
 */
export async function putPiece(
  store: PieceEditor,
  from: PieceOnSheet | null,
  to: PieceOnSheet,
  isNewSheet = !store.resource?.spriteSets.has(to.spriteSetId),
): Promise<string | null> {
  const { spriteSetId, across, piece, picture, building, more } = to
  const sprites = spritesOf(to)
  const size = { width: picture.width / piece.columns, height: picture.height / piece.rows }
  const drawings = [picture, ...(more ? [more.picture] : [])].flatMap((one) => tilesOfPicture(one, size))
  const tiles = drawings.map((one, i) => ({ id: sprites[i].id, picture: one, like: sprites[i] }))
  if (isNewSheet) {
    // Translators: the set of the pictures somebody drew in the app that are larger than one tile.
    const first = sheetOf({ id: spriteSetId, name: _('Own large drawings'), columns: across }, tiles)
    if (!first) return null
    const data = { ...first.data, pieces: [piece], ...(building && { buildings: [building] }) }
    const added = await store.comingSheets.import({ ...first, data }, { isShown: true })
    return added?.id ?? null
  }
  const left = (from ? spritesOf(from) : []).filter(({ id }) => !sprites.some((sprite) => sprite.id === id))
  const clear = left.map(({ id }) => ({ id, picture: emptyPicture(size) }))
  const drawn = [...tiles, ...clear].flatMap(({ id, picture: one }) => {
    const png = pngOf(textureOf(one))
    return png ? [{ id, png }] : []
  })
  if (drawn.length < tiles.length + clear.length) return null
  const ids = await store.sheets.addPictures(
    spriteSetId,
    drawn,
    (draft) => say(draft, from, to),
    drawn.map(({ id }) => id),
  )
  return ids && spriteSetId
}

/**
 * Takes a picture off its sheet again, with its building, and a sheet of large
 * drawings that has nothing else left. Whoever asks looks first whether something still shows it.
 */
export function takePieceOut(store: Pick<ProjectStore, 'resource' | 'sheets' | 'deleteSpriteSet'>, from: PieceOnSheet) {
  const { spriteSetId } = from
  const sheet = store.resource?.spriteSets.get(spriteSetId)?.data
  const isLast = isOwnPieces(spriteSetId) && sheet?.sprites.length === spritesOf(from).length
  if (isLast && store.deleteSpriteSet(spriteSetId, { isUndo: true })) return true
  return store.sheets.takeOutPictures(
    spriteSetId,
    spritesOf(from).map(({ id }) => id),
    (draft) => say(draft, from, null),
  )
}

/** What the sheet says of it. Its buildings stay in their order, also those nobody can read. */
function say(draft: SpriteSetData, from: PieceOnSheet | null, to: PieceOnSheet | null): void {
  const own = new Map((to ? spritesOf(to) : []).map((sprite) => [sprite.id, sprite]))
  const left = new Set((from ? spritesOf(from) : []).flatMap(({ id }) => (own.has(id) ? [] : [id])))
  draft.sprites = draft.sprites.filter(({ id }) => !left.has(id)).map((sprite) => own.get(sprite.id) ?? sprite)
  const others = from ? withoutPiece(draft.pieces ?? [], from.piece) : (draft.pieces ?? [])
  draft.pieces = to ? withPiece(others, to.piece) : others
  sayBuilding(draft, from?.building, to?.building)
}

/** `now` in the place of `before` among the buildings of a sheet; either may be none. */
export function sayBuilding(
  draft: Pick<SpriteSetData, 'buildings'>,
  before: SheetBuilding | undefined,
  now: SheetBuilding | undefined,
): void {
  if (!before && !now) return
  const all: SheetBuilding[] = Array.isArray(draft.buildings) ? draft.buildings : []
  // One of that id which is no longer a building of this picture makes room, too.
  const at = all.findIndex((one) => one?.id === (before ?? now)?.id)
  const buildings = at < 0 ? [...all, ...(now ? [now] : [])] : all.toSpliced(at, 1, ...(now ? [now] : []))
  if (buildings.length > 0) draft.buildings = buildings
  else delete draft.buildings
}
