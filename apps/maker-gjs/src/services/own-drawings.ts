import type { Picture } from '@pixelrpg/drawing'
import type { SpriteSetData } from '@pixelrpg/engine'
import { type NewPicture, pngOf, type SpriteSetImportResult, textureOf } from '@pixelrpg/gjs'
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

/**
 * Put a drawing into the game: behind the others on the sheet they share, so they
 * are found together and can be painted with on a map. The first one makes that
 * sheet. `null` when it could not be stored; the store has said so then.
 */
export async function keepDrawing(store: DrawingStore, picture: Picture): Promise<DrawingPlace | null> {
  const sheets = [...(store.resource?.spriteSets.values() ?? [])].map(({ data }) => data)
  const sheet = sheetOfDrawings(sheets, picture)
  if (!sheet) {
    const first = firstSheet(picture)
    const added = first && (await store.importSpriteSet(first, { isShown: true }))
    return added ? { spriteSetId: added.id, spriteId: 0 } : null
  }
  const png = pngOf(textureOf(picture))
  const added: NewPicture[] = png ? [{ id: 0, png }] : []
  const ids = added.length > 0 ? await store.sheets.addPictures(sheet.id, added, () => {}) : null
  return ids ? { spriteSetId: sheet.id, spriteId: ids[0] } : null
}

function firstSheet(picture: Picture): SpriteSetImportResult | null {
  const { data, width, height, stride = width * 4 } = picture
  const sheet = new Uint8Array(COLUMNS * width * height * 4)
  for (let row = 0; row < height; row++) {
    sheet.set(data.subarray(row * stride, row * stride + width * 4), row * COLUMNS * width * 4)
  }
  const image = pngOf(textureOf({ data: sheet, width: COLUMNS * width, height }))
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
      rows: 1,
      sprites: [{ id: 0, col: 0, row: 0 }],
    },
  }
}
