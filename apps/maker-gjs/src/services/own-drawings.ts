import { emptyPicture, type Picture, withLaidOn } from '@pixelrpg/drawing'
import type { SpriteDataSet, SpriteSetData } from '@pixelrpg/engine'
import type { NewPicture, SpriteSetImportResult } from '@pixelrpg/gjs'
import { pngOf, textureOf } from '@pixelrpg/gjs/drawing-picture'
import { gettext as _ } from 'gettext'

import type { ProjectStore } from './project-store.ts'

/** What the id of a sheet with drawings begins with. The person may give the sheet another name. */
const SHEET_ID = 'own-drawings'
const COLUMNS = 8

/** Whether a sheet is one of those. */
export const isOwnDrawings = (spriteSetId: string): boolean => `${spriteSetId}-`.startsWith(`${SHEET_ID}-`)

type SheetShape = Pick<SpriteSetData, 'id' | 'kind' | 'spriteWidth' | 'spriteHeight'>

/** Where a picture of a sheet is. */
export interface DrawingPlace {
  readonly spriteSetId: string
  readonly spriteId: number
}

/** What of the open project the drawings need. */
export interface DrawingStore {
  readonly resource: { readonly spriteSets: ReadonlyMap<string, { readonly data?: SpriteSetData }> } | null
  readonly sheets: Pick<ProjectStore['sheets'], 'addPictures'>
  readonly comingSheets: Pick<ProjectStore['comingSheets'], 'import'>
}

/** The sheet with the drawings of this size, `null` while there is none. */
export function sheetOfDrawings<T extends SheetShape>(
  sheets: Iterable<T | undefined>,
  { width, height }: Pick<Picture, 'width' | 'height'>,
): T | null {
  const isMeant = (sheet: T | undefined): sheet is T =>
    !!sheet &&
    isOwnDrawings(sheet.id) &&
    sheet.kind !== 'character' &&
    sheet.spriteWidth === width &&
    sheet.spriteHeight === height
  return [...sheets].find(isMeant) ?? null
}

/** A drawing on its way into the game. */
export interface NewDrawing {
  readonly picture: Picture
  readonly name?: string
  /** Whether nobody can walk through it. */
  readonly isSolid?: boolean
}

/**
 * Put a drawing into the game: behind the others on the sheet they share, so they
 * are found together and can be painted with on a map. The first one makes that
 * sheet. `null` when it could not be stored; the store has said so then.
 */
export async function keepDrawing(store: DrawingStore, picture: Picture): Promise<DrawingPlace | null> {
  const places = await keepDrawings(store, [{ picture }])
  return places?.[0] ?? null
}

/** The same for several of one size, onto the sheet `into` or the one all drawings share. */
export async function keepDrawings(
  store: DrawingStore,
  drawings: readonly NewDrawing[],
  into?: Pick<SheetShape, 'id'>,
): Promise<DrawingPlace[] | null> {
  const sheets = [...(store.resource?.spriteSets.values() ?? [])].map(({ data }) => data)
  const sheet = into ?? sheetOfDrawings(sheets, drawings[0].picture)
  if (!sheet) {
    const first = sheetOf(
      // Translators: the set of pictures of a game that somebody drew in the app.
      { id: SHEET_ID, name: _('Own drawings'), columns: COLUMNS },
      drawings.map((drawing, id) => ({ id, picture: drawing.picture, like: wordsOf(drawing) })),
    )
    const added = first && (await store.comingSheets.import(first, { isShown: true }))
    return added ? drawings.map((_drawing, spriteId) => ({ spriteSetId: added.id, spriteId })) : null
  }
  const added = drawings.flatMap(({ picture }, id): NewPicture[] => {
    const png = pngOf(textureOf(picture))
    return png ? [{ id, png }] : []
  })
  if (added.length < drawings.length) return null
  const ids = await store.sheets.addPictures(sheet.id, added, (draft, given) => {
    for (const [i, id] of given) {
      const sprite = draft.sprites.find((one) => one.id === id)
      if (sprite) Object.assign(sprite, wordsOf(drawings[i]))
    }
  })
  return ids?.map((spriteId) => ({ spriteSetId: sheet.id, spriteId })) ?? null
}

const wordsOf = ({ name, isSolid }: NewDrawing) => ({ ...(name ? { name } : {}), ...(isSolid ? { solid: true } : {}) })

/** A new sheet with these pictures, each in the place of its number; `null` when it cannot be drawn. */
export function sheetOf(
  { id, name, columns }: Pick<SpriteSetData, 'id' | 'name' | 'columns'>,
  pictures: readonly { readonly id: number; readonly picture: Picture; readonly like?: Partial<SpriteDataSet> }[],
): SpriteSetImportResult | null {
  const { width, height } = pictures[0].picture
  const cells = pictures.map((one) => ({ id: one.id, col: one.id % columns, row: Math.floor(one.id / columns) }))
  const rows = Math.max(...cells.map(({ row }) => row + 1))
  const laid = pictures.map(({ picture }, i) => ({
    picture,
    place: { row: cells[i].row * height, column: cells[i].col * width },
  }))
  const image = pngOf(textureOf(withLaidOn(emptyPicture({ width: columns * width, height: rows * height }), laid)))
  if (!image) return null
  return {
    sourcePath: '',
    image,
    data: {
      version: '1.0.0',
      id,
      name,
      kind: 'tileset',
      spriteWidth: width,
      spriteHeight: height,
      columns,
      rows,
      sprites: cells.map((cell, i) => ({ ...pictures[i].like, ...cell })),
    },
  }
}
