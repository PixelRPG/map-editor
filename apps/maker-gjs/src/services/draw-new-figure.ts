import type Gtk from '@girs/gtk-4.0'
import {
  changeBetween,
  DRAWN_WAYS,
  type DrawnWay,
  isClear,
  type Picture,
  type PictureInGame,
  type PixelChange,
  sidePictures,
  type Size,
  withChange,
} from '@pixelrpg/drawing'
import type { SpriteSetData } from '@pixelrpg/engine'
import { type PaperStart, presentPictureDialog, type ReadWalk, type SpriteSetImportResult } from '@pixelrpg/gjs'
import { pixelsOf, pngOf, textureOf } from '@pixelrpg/gjs/drawing-picture'
import { gettext as _ } from 'gettext'

import { standingCell } from './clothes-drawing.ts'
import { CutLine } from './cut-line.ts'
import { drawingAround } from './drawing-around.ts'
import { LARGEST_DRAWING } from './drawing-sizes.ts'
import { FigureDraft, figureOfPage, pageOfFigure } from './figure-draft.ts'
import { figureSheet, STEP_MS } from './figure-sheet.ts'
import { FigureSide } from './figure-ways.ts'
import type { ProjectStore } from './project-store.ts'
import { sheetNow } from './sheet-now.ts'
import { nameOfSide, nameOfStep } from './side-names.ts'
import { loadStarterPacks, sheetOfPack } from './starter-pack-catalog.ts'
import { UnfinishedDrawing } from './unfinished-drawing.ts'

const SHEET_ID = 'own-figure'
const SIDES: Readonly<Record<DrawnWay, FigureSide>> = {
  down: FigureSide.Front,
  left: FigureSide.Side,
  up: FigureSide.Back,
}
/** One foot, standing, the other foot, standing, as on the sheet. */
const WALK = [1, 0, 2, 0]

/** One unfinished figure for a game, whoever it will be. */
const draftOf = (projectPath: string) => new UnfinishedDrawing(projectPath, ['new-figure'])

/**
 * Let somebody draw a figure that is not in the game yet, on empty paper with
 * `look` faintly below it. It is kept beside the game after each stroke, until
 * {@link forgetNewFigure}. Answers its sheet, `null` when nothing is drawn.
 */
export async function drawNewFigure(
  store: ProjectStore,
  parent: Gtk.Widget,
  look: string | undefined,
  onDrawn: (sheet: SpriteSetImportResult | null) => void,
): Promise<void> {
  const { resource } = store
  if (!resource) return
  const { ramps, around } = await drawingAround(store)
  // Meanwhile another game was opened, or the window that asked is gone.
  if (store.resource !== resource || !parent.get_root()) return
  const file = draftOf(resource.path)
  const page = file.read()
  const saved = page && figureOfPage(page)
  const model = lookOf(store, look)
  // What was begun keeps its size, whatever look is picked now.
  const size: Size = saved?.down.standing ?? model?.sides.find(Boolean) ?? around.tile
  const draft = new FigureDraft({ width: size.width, height: size.height }, saved ?? undefined)
  const keep = () => file.write(draft.pictures && pageOfFigure(draft.figure))
  const unfollow = draft.follow(keep)
  presentPictureDialog(parent, {
    size: draft.size,
    name: _('New character'),
    papers: papersOf(draft, model?.sides ?? []),
    ramps,
    around,
    follow: (changed) => draft.follow(changed),
    async onDone() {
      const { pictures } = draft
      const sheet = pictures && sheetOf(pictures, model?.worldHeight)
      if (pictures && !sheet) return false
      unfollow()
      if (store.resource === resource) onDrawn(sheet)
      return true
    },
  })
}

/** The figure is in the game, so the next one begins on empty paper. */
export function forgetNewFigure({ resource }: Pick<ProjectStore, 'resource'>): void {
  if (resource) draftOf(resource.path).forget()
}

function papersOf(draft: FigureDraft, guides: ReadonlyArray<Picture | undefined>): PaperStart[] {
  const cut = new CutLine()
  const isGuide = (one: Picture | undefined) => one?.width === draft.size.width && one.height === draft.size.height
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
        guide: isGuide(guides[side]) ? guides[side] : null,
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

function sheetOf(pictures: readonly Picture[], worldHeight?: number): SpriteSetImportResult | null {
  const { picture, look } = figureSheet(pictures, worldHeight)
  const image = pngOf(textureOf(picture))
  const data = { version: '1.0.0', id: SHEET_ID, name: _('Own character'), ...look }
  return image ? { sourcePath: '', image, data } : null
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

function sheetWithPixels(store: ProjectStore, id: string): { data: SpriteSetData; image: Picture } | null {
  const own = store.resource?.spriteSets.has(id) ? sheetNow(store, id) : null
  if (own?.imageTexture?.texture) return { data: own.data, image: pixelsOf(own.imageTexture.texture) }
  const entry = loadStarterPacks().find(({ pack }) => pack.id === id)
  const data = entry && sheetOfPack(entry)
  return data && entry.preview ? { data, image: pixelsOf(entry.preview) } : null
}
