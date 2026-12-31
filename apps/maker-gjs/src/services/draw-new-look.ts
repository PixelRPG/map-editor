import type Gtk from '@girs/gtk-4.0'
import {
  changeBetween,
  DRAWN_WAYS,
  type DrawnWay,
  isClear,
  partOf,
  type Picture,
  type PictureInGame,
  type PixelChange,
  sidePictures,
  type Size,
  withChange,
} from '@pixelrpg/drawing'
import type { SpriteSetData } from '@pixelrpg/engine'
import { type PaperStart, type PictureDialogOptions, presentPictureDialog, type ReadWalk } from '@pixelrpg/gjs'
import { pixelsOf, pngOf, textureOf } from '@pixelrpg/gjs/drawing-picture'
import { gettext as _ } from 'gettext'

import { standingCell } from './clothes-drawing.ts'
import { CutLine } from './cut-line.ts'
import { drawingAround } from './drawing-around.ts'
import { LARGEST_DRAWING } from './drawing-sizes.ts'
import { FigureDraft, figureOfPage, pageOfFigure } from './figure-draft.ts'
import type { OfferedTemplate } from './entity-templates.ts'
import { figureSheet, STEP_MS } from './figure-sheet.ts'
import { FigureSide } from './figure-ways.ts'
import { sheetOf } from './own-drawings.ts'
import type { OwnLook } from './own-look.ts'
import type { ProjectStore } from './project-store.ts'
import { sheetNow } from './sheet-now.ts'
import { nameOfSide, nameOfStep } from './side-names.ts'
import { loadFigures, loadStarterPacks, sheetOfPack } from './starter-pack-catalog.ts'
import { cellOfPicture } from './starter-packs.ts'
import { UnfinishedDrawing } from './unfinished-drawing.ts'

const SHEET_ID = 'own-figure'
const SIDES: Readonly<Record<DrawnWay, FigureSide>> = {
  down: FigureSide.Front,
  left: FigureSide.Side,
  up: FigureSide.Back,
}
/** One foot, standing, the other foot, standing, as on the sheet. */
const WALK = [1, 0, 2, 0]

type OnDrawn = (look: OwnLook | null) => void

/** A drawing for somebody or something that is not in the game yet, as the page begins with it. */
interface NewDrawing extends Pick<PictureDialogOptions, 'size' | 'papers' | 'follow' | 'onDrawn'> {
  /** What was drawn, `null` for nothing, `undefined` when it cannot be stored. */
  look(): OwnLook | null | undefined
}

/**
 * Let somebody draw the look of a new figure, on empty paper with the sheet
 * `look` faintly below it.
 */
export function drawNewFigure(
  store: ProjectStore,
  parent: Gtk.Widget,
  look: string | undefined,
  onDrawn: OnDrawn,
): Promise<void> {
  // One for a game, whoever it will be.
  const begin = (file: UnfinishedDrawing, tile: Size) => newFigure(file, lookOf(store, look), tile)
  return drawNew(store, parent, { name: _('New character'), purpose: ['new-figure'], begin }, onDrawn)
}

/** The same for a new thing of `template`: a figure for whoever walks, and one picture for all others. */
export function drawNewThing(
  store: ProjectStore,
  template: OfferedTemplate,
  parent: Gtk.Widget,
  look: string | undefined,
  onDrawn: OnDrawn,
): Promise<void> {
  if (loadFigures(template.id).length > 0) return drawNewFigure(store, parent, look, onDrawn)
  const begin = (file: UnfinishedDrawing, tile: Size) => newPicture(file, pictureOf(store, template), tile)
  return drawNew(store, parent, { name: _(template.label), purpose: ['new-thing', template.id], begin }, onDrawn)
}

/**
 * What is drawn is kept beside the game after each stroke, until it is in the
 * game: that is up to whoever gets the {@link OwnLook}.
 */
async function drawNew(
  store: ProjectStore,
  parent: Gtk.Widget,
  wish: {
    readonly name: string
    readonly purpose: readonly string[]
    begin(file: UnfinishedDrawing, tile: Size): NewDrawing
  },
  onDrawn: OnDrawn,
): Promise<void> {
  const { resource } = store
  if (!resource) return
  const { ramps, around } = await drawingAround(store)
  // Meanwhile another game was opened, or the window that asked is gone.
  if (store.resource !== resource || !parent.get_root()) return
  const { look, ...page }: NewDrawing = wish.begin(new UnfinishedDrawing(resource.path, wish.purpose), around.tile)
  presentPictureDialog(parent, {
    ...page,
    name: wish.name,
    ramps,
    around,
    async onDone() {
      const drawn = look()
      if (drawn === undefined) return false
      if (store.resource === resource) onDrawn(drawn)
      return true
    },
  })
}

function newFigure(file: UnfinishedDrawing, model: ReturnType<typeof lookOf>, tile: Size): NewDrawing {
  const kept = file.read()
  const saved = kept && figureOfPage(kept)
  // What was begun keeps its size, whatever look is picked now: that of its pixels, and how tall it is in the game.
  const { width, height }: Size = saved?.down.standing ?? model?.sides.find(Boolean) ?? tile
  const worldHeight = saved ? Number(file.note) || undefined : model?.worldHeight
  const draft = new FigureDraft({ width, height }, saved ?? undefined)
  const page = () => draft.pictures && pageOfFigure(draft.figure)
  const note = worldHeight && String(worldHeight)
  draft.follow(() => file.write(page(), note))
  return {
    size: draft.size,
    papers: papersOf(draft, model?.sides ?? []),
    follow: (changed) => draft.follow(changed),
    look() {
      const { pictures } = draft
      if (!pictures) return null
      const { picture, look } = figureSheet(pictures, worldHeight)
      const image = pngOf(textureOf(picture))
      const data = { version: '1.0.0', id: SHEET_ID, name: _('Own character'), ...look }
      const drawing = { finished: () => file.forget(), unfinished: () => file.putBack(page(), note) }
      return image ? { sheet: { sourcePath: '', image, data }, drawing } : undefined
    },
  }
}

function newPicture(file: UnfinishedDrawing, model: Picture | null, tile: Size): NewDrawing {
  let now = file.read()
  const size: Size = now ?? tile
  return {
    size: { width: size.width, height: size.height },
    papers: [{ guide: isOfSize(model, size) ? model : null, unfinished: now }],
    onDrawn(_at, picture) {
      now = picture
      file.write(picture)
    },
    look() {
      const picture = now
      if (!picture) return null
      const sheet = sheetOf({ id: SHEET_ID, name: _('Own drawing'), columns: 1 }, [{ id: 0, picture }])
      const drawing = { picture, finished: () => file.forget(), unfinished: () => file.putBack(picture) }
      return sheet ? { sheet, drawing } : undefined
    },
  }
}

const isOfSize = (one: Picture | null | undefined, { width, height }: Size): boolean =>
  one?.width === width && one.height === height

function papersOf(draft: FigureDraft, guides: ReadonlyArray<Picture | undefined>): PaperStart[] {
  const cut = new CutLine()
  return DRAWN_WAYS.flatMap((way, side) => {
    const walk: ReadWalk = () => {
      const shown = draft.shown(way)
      return shown.length > 0 ? WALK.map((at) => ({ picture: shown[at], ms: STEP_MS })) : []
    }
    return [0, 1, 2].map((at): PaperStart => {
      const game = draft.paper(way, at)
      const now = game.read()
      return {
        name: nameOfSide(SIDES[way]),
        step: nameOfStep(at),
        guide: isOfSize(guides[side], draft.size) ? guides[side] : null,
        unfinished: now && !isClear(now) ? now : null,
        walk,
        ...(at === 0 ? cut.watched(game, (change) => isCutInSteps(game, change)) : { inGame: game }),
      }
    })
  })
}

/** Something new in the top row, on a figure that goes up in its steps. */
function isCutInSteps(game: PictureInGame, change: PixelChange): boolean {
  const now = game.read()
  if (!now || !change.cells.some(([, y, colour]) => y === 0 && colour !== null)) return false
  const [standing, step] = sidePictures({ standing: withChange(now, change) })
  return changeBetween(standing, step).cells.length > 0
}

/** A figure one can wear, from three sides; of the game or one that comes with the app. `null` for one too large to draw. */
function lookOf(store: ProjectStore, id: string | undefined) {
  const sheet = id ? sheetWithPixels(store, id) : null
  if (!sheet || Math.max(sheet.data.spriteWidth, sheet.data.spriteHeight) > LARGEST_DRAWING) return null
  return {
    sides: DRAWN_WAYS.map((way) => standingCell(sheet.data, sheet.image, way)),
    worldHeight: sheet.data.worldHeight,
  }
}

/** What a new thing of `template` looks like without a drawing. */
function pictureOf(store: ProjectStore, { id, picture }: OfferedTemplate): Picture | null {
  const pack = loadStarterPacks().find((entry) => entry.pack.pictures[id])?.pack
  const { spriteSetId, spriteId } = picture ?? { spriteSetId: pack?.id ?? '', spriteId: pack?.pictures[id]?.[0] }
  const sheet = sheetWithPixels(store, spriteSetId)
  const cell = sheet && cellOfPicture(sheet.data, spriteId)
  return cell ? partOf(sheet.image, { row: cell.y, column: cell.x }, cell) : null
}

function sheetWithPixels(store: ProjectStore, id: string): { data: SpriteSetData; image: Picture } | null {
  const own = store.resource?.spriteSets.has(id) ? sheetNow(store, id) : null
  if (own?.imageTexture?.texture) return { data: own.data, image: pixelsOf(own.imageTexture.texture) }
  const entry = loadStarterPacks().find(({ pack }) => pack.id === id)
  const data = entry && sheetOfPack(entry)
  return data && entry.preview ? { data, image: pixelsOf(entry.preview) } : null
}
