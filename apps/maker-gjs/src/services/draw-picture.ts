import type Gtk from '@girs/gtk-4.0'
import { coloursIn, type Picture, rampsOf, type Size } from '@pixelrpg/drawing'
import { EDITOR_CONSTANTS, floorSpriteIdOf } from '@pixelrpg/engine'
import {
  type ComponentRefOptions,
  type GameAround,
  type GdkSpriteSetResource,
  loadPictureSheet,
  pixelsOf,
  presentPictureDialog,
} from '@pixelrpg/gjs'

import { type DrawingPlace, keepDrawing } from './own-drawings.ts'
import { pictureSizes } from './picture-sizes.ts'
import type { ProjectStore } from './project-store.ts'
import { UnfinishedDrawing } from './unfinished-drawing.ts'

/** Larger ones are no pictures to draw pixel by pixel. */
const LARGEST = 64

type OnDrawn = Parameters<NonNullable<ComponentRefOptions['drawPicture']>>[1]

/** For who asks for a certain picture. */
export interface DrawingWish {
  /** As large as a tile of the game without it. */
  readonly size?: Size
  /** Whose picture it will be; it stands above the page. */
  readonly name?: string
  /**
   * Puts the pictures somewhere else than on the sheet of the drawings, `null` for each that is as it was
   * at the beginning. Answers where the first one is; `null` when it failed, and the page stays.
   */
  keep?(pictures: ReadonlyArray<Picture | null>): Promise<DrawingPlace | null>
}

/** One of several pictures somebody draws together, all of them of the size of the wish. */
export interface WishedPicture {
  /** What it shows, in the language of the person: "Front". */
  readonly name: string
  /** Lies faintly below, to draw along it. Never part of what is kept. */
  readonly below?: Picture
  /** To go on with; empty without it. */
  readonly start?: Picture
}

/** For who asks for pictures that belong together, a figure from the front, the side and the back. */
export interface DrawingsWish extends DrawingWish {
  keep: NonNullable<DrawingWish['keep']>
  readonly pictures: readonly WishedPicture[]
  /**
   * The id of what they are drawn for. What was not finished comes back only
   * there: the hat of a child does not turn up among its boots.
   */
  readonly id?: string
}

/** Let the person draw a picture, or several, and put them into the game when they are done. Nothing happens where nothing changed. */
export async function drawPicture(
  store: ProjectStore,
  parent: Gtk.Widget,
  onDrawn: OnDrawn,
  wish: DrawingWish | DrawingsWish = {},
): Promise<void> {
  const resource = store.resource
  if (!resource) return
  const tile = tileSize(store)
  const sheets = await sheetsOf(store)
  const around = await gameAround(store, sheets, tile)
  // Meanwhile another game was opened, or the place that asked is gone.
  if (store.resource !== resource || !parent.get_root()) return
  const pictures = sheets.flatMap(({ imageTexture }) => (imageTexture?.texture ? [pixelsOf(imageTexture.texture)] : []))
  const size = wish.size ?? tile
  const papers = papersOf(wish, resource.path)
  presentPictureDialog(parent, {
    size,
    name: wish.name,
    papers: papers.map(({ draft, ...paper }) => ({ ...paper, unfinished: draft.read(size) })),
    ramps: rampsOf(coloursIn(pictures)),
    around,
    onDrawn: (at, picture) => papers[at].draft.write(picture),
    async onDone(pictures) {
      const forget = () => {
        for (const { draft } of papers) draft.forget()
      }
      if (pictures.every((picture) => !picture)) {
        forget()
        return true
      }
      // It stays kept beside its own game, and the page begins with it there.
      if (store.resource !== resource) return true
      const place = await keep(store, wish, pictures)
      if (!place) return false
      forget()
      const sheet = await loadPictureSheet(store.resource?.spriteSets.get(place.spriteSetId))
      if (sheet && store.resource === resource) onDrawn(place, sheet)
      return true
    },
  })
}

interface WishedPaper extends Partial<WishedPicture> {
  readonly draft: UnfinishedDrawing
}

function papersOf(wish: DrawingWish | DrawingsWish, projectPath: string): WishedPaper[] {
  if (!('pictures' in wish)) return [{ draft: new UnfinishedDrawing(projectPath) }]
  const { id = '', name = '' } = wish
  return wish.pictures.map((picture) => ({
    ...picture,
    draft: new UnfinishedDrawing(projectPath, [id, name, picture.name]),
  }))
}

async function keep(
  store: ProjectStore,
  wish: DrawingWish,
  pictures: ReadonlyArray<Picture | null>,
): Promise<DrawingPlace | null> {
  if (wish.keep) return wish.keep(pictures)
  return pictures[0] && keepDrawing(store, pictures[0])
}

function tileSize(store: ProjectStore): Size {
  const startMapId = store.data?.startup.initialMapId
  const maps = store.mapDatas()
  const map = maps.find(({ id }) => id === startMapId) ?? maps[0]
  const usual = EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
  return {
    width: Math.min(LARGEST, map?.tileWidth ?? usual),
    height: Math.min(LARGEST, map?.tileHeight ?? usual),
  }
}

async function sheetsOf(store: ProjectStore): Promise<GdkSpriteSetResource[]> {
  const sets = [...(store.resource?.spriteSets.values() ?? [])]
  return (await Promise.all(sets.map(loadPictureSheet))).flatMap((sheet) => sheet ?? [])
}

async function gameAround(
  store: ProjectStore,
  sheets: readonly GdkSpriteSetResource[],
  tile: Size,
): Promise<GameAround> {
  const floor = sheets.flatMap((sheet) => {
    const id = floorSpriteIdOf(sheet.data)
    const sprite = id === undefined ? null : sheet.getSprite(id)
    if (!sprite?.sourceTexture) return []
    const { x, y, width, height } = sprite
    return [{ texture: sprite.sourceTexture, area: { x, y, width, height } }]
  })[0]
  return { tile, ground: floor ?? null, hero: await pictureSizes(store).hero() }
}
