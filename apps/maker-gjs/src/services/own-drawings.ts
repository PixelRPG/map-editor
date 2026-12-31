import { emptyPicture, type Picture, withLaidOn } from '@pixelrpg/drawing'
import type { SpriteSetData } from '@pixelrpg/engine'
import type { NewPicture, SpriteSetImportResult } from '@pixelrpg/gjs'
import { pngOf, textureOf } from '@pixelrpg/gjs/drawing-picture'
import { gettext as _ } from 'gettext'

import type { ProjectStore } from './project-store.ts'

/** What the id of a sheet with drawings begins with. The person may give the sheet another name. */
const SHEET_ID = 'own-drawings'
const COLUMNS = 8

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
  importSpriteSet: ProjectStore['importSpriteSet']
}

/** The sheet with the drawings of this size, `null` while there is none. */
export function sheetOfDrawings<T extends SheetShape>(
  sheets: Iterable<T | undefined>,
  { width, height }: Pick<Picture, 'width' | 'height'>,
): T | null {
  const isMeant = (sheet: T | undefined): sheet is T =>
    !!sheet &&
    (sheet.id === SHEET_ID || sheet.id.startsWith(`${SHEET_ID}-`)) &&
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
    const first = firstSheet(drawings)
    const added = first && (await store.importSpriteSet(first, { isShown: true }))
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

function firstSheet(drawings: readonly NewDrawing[]): SpriteSetImportResult | null {
  const { width, height } = drawings[0].picture
  const rows = Math.ceil(drawings.length / COLUMNS)
  const cells = drawings.map((_drawing, id) => ({ id, col: id % COLUMNS, row: Math.floor(id / COLUMNS) }))
  const size = { width: COLUMNS * width, height: rows * height }
  const laid = drawings.map(({ picture }, i) => ({
    picture,
    place: { row: cells[i].row * height, column: cells[i].col * width },
  }))
  const image = pngOf(textureOf(withLaidOn(emptyPicture(size), laid)))
  if (!image) return null
  return {
    sourcePath: '',
    image,
    data: {
      version: '1.0.0',
      id: SHEET_ID,
      // Translators: the set of pictures of a game that somebody drew in the app.
      name: _('Own drawings'),
      kind: 'tileset',
      spriteWidth: width,
      spriteHeight: height,
      columns: COLUMNS,
      rows,
      sprites: cells.map((cell, i) => ({ ...cell, ...wordsOf(drawings[i]) })),
    },
  }
}
