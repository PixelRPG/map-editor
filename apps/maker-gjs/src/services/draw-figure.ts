import type Gtk from '@girs/gtk-4.0'
import { changeAlong, type PixelChange } from '@pixelrpg/drawing'
import {
  askWhere,
  type PaperStart,
  presentPictureDialog,
  type ReadWalk,
  Where,
  type WhereQuestion,
} from '@pixelrpg/gjs'
import { uiLocale } from '@pixelrpg/gjs/ui-locale'

import { listCharacterViewModels } from './cast-controller-view-model.ts'
import { CutLine } from './cut-line.ts'
import { following, friendsAt, inGame } from './draw-on-picture.ts'
import { drawingAround } from './drawing-around.ts'
import { earlierPictures } from './earlier-pictures.ts'
import { canDrawFigure, type FigureFrame, figureWays } from './figure-ways.ts'
import { giveOwnSheet, whoLooksLike } from './own-figure.ts'
import type { FigurePlace } from './picture-edits.ts'
import { nameHere, namesOfLook } from './picture-name.ts'
import { seenOn } from './picture-use-words.ts'
import type { ProjectStore } from './project-store.ts'
import { proposedForFigure } from './proposals-on-page.ts'
import { nameOfSide, nameOfStep } from './side-names.ts'

/**
 * Let somebody draw on a figure the game has, from every side and in its steps.
 * Each stroke is in the game at once, and what is drawn on the figure that
 * stands goes along into its steps. Everybody who looks like that changes, so
 * where there are several the person is asked first, and can have the one with
 * the `id` changed alone.
 */
export async function drawFigure(
  store: ProjectStore,
  parent: Gtk.Widget,
  { id, spriteSetId: worn }: { readonly id: string; readonly spriteSetId: string },
): Promise<void> {
  const beside = await drawingAround(store)
  const spriteSetId = await sheetToDrawOn(store, parent, { id, spriteSetId: worn }, beside.around.ground)
  const copyOf = spriteSetId === worn ? undefined : worn
  const entity = store.findEntity(id)
  const name = entity && store.data ? nameHere(entity, store.data, uiLocale()) : undefined
  if (spriteSetId) await drawLook(store, parent, spriteSetId, { name, beside, copyOf })
}

interface LookOptions {
  readonly name?: string
  readonly beside?: Awaited<ReturnType<typeof drawingAround>>
  /** The sheet this one was copied from a moment ago. */
  readonly copyOf?: string
}

/** The same for everybody who looks like that, without a question. */
export async function drawLook(
  store: ProjectStore,
  parent: Gtk.Widget,
  spriteSetId: string,
  { name, beside, copyOf }: LookOptions = {},
): Promise<void> {
  const { resource, pictures } = store
  const { ramps, around } = beside ?? (await drawingAround(store))
  const data = resource?.spriteSets.get(spriteSetId)?.data
  if (!data || !canDrawFigure(data) || store.resource !== resource || !parent.get_root()) return
  const ways = figureWays(data.characterAnimations ?? [], (spriteId) => pictures.read({ spriteSetId, spriteId }))
  const cut = new CutLine()
  const papers = ways.flatMap(({ side, pictures: all, walk: frames }): PaperStart[] => {
    const walk = frames.length > 0 ? walkOf(store, spriteSetId, frames) : undefined
    return all.map(({ spriteId, along }, at) => {
      const place: FigurePlace = { spriteSetId, spriteId, along }
      return {
        name: nameOfSide(side),
        step: nameOfStep(at),
        start: pictures.read(place),
        walk,
        ...cut.watched(inGame(store, place), (change) => isCutInSteps(store, place, change)),
      }
    })
  })
  const places = ways.flatMap((way) =>
    way.pictures.map(({ spriteId, along }): FigurePlace => ({ spriteSetId, spriteId, along })),
  )
  const [first] = papers
  if (!first?.start) return
  const names = store.data ? namesOfLook(store.data, spriteSetId, uiLocale()) : []
  const isHero = listCharacterViewModels(store.data).some((one) => one.isPlayer && one.spriteSetId === spriteSetId)
  presentPictureDialog(parent, {
    size: first.start,
    name: name ?? names[0] ?? data.name,
    note: seenOn(names),
    papers,
    ramps,
    // The hero would stand beside themselves.
    around: isHero ? { ...around, hero: null } : around,
    proposal: proposedForFigure(store, resource.path, spriteSetId, {
      spriteIds: ways.flatMap((way) => way.pictures.map(({ spriteId }) => spriteId)),
      size: first.start,
      copyOf,
    }),
    earlier: earlierPictures(store, places),
    friends: friendsAt(store, places),
    follow: following(store, spriteSetId),
    onDone: async () => true,
  })
}

/** The sheet of a figure, or a copy for it alone if the person wants that; `null` = nowhere, after all. */
async function sheetToDrawOn(
  store: ProjectStore,
  parent: Gtk.Widget,
  { id, spriteSetId }: { readonly id: string; readonly spriteSetId: string },
  ground: WhereQuestion['ground'],
): Promise<string | null> {
  const { resource, data } = store
  if (!data || !whoLooksLike(data, spriteSetId).some((one) => one.id !== id)) return spriteSetId
  const sheet = resource?.spriteSets.get(spriteSetId)?.data
  const read = (spriteId: number) => store.pictures.read({ spriteSetId, spriteId })
  const [front] = sheet && canDrawFigure(sheet) ? figureWays(sheet.characterAnimations ?? [], read) : []
  const picture = front && read(front.pictures[0].spriteId)
  if (!picture || !parent.get_root()) return null
  const where = await askWhere(parent, {
    picture,
    ground,
    why: seenOn(namesOfLook(data, spriteSetId, uiLocale())) ?? '',
  })
  if (where !== Where.Here) return where && spriteSetId
  return store.resource === resource ? giveOwnSheet(store, id, spriteSetId) : null
}

/** The walk as it is drawn now; the sheet is read once for all of its pictures. */
function walkOf({ pictures }: ProjectStore, spriteSetId: string, frames: readonly FigureFrame[]): ReadWalk {
  const spriteIds = [...new Set(frames.map(({ spriteId }) => spriteId))]
  return () => {
    const now = pictures.readTiles({ spriteSetId, spriteIds, columns: spriteIds.length }) ?? []
    return frames.flatMap(({ spriteId, mirrored, duration }) => {
      const picture = now[spriteIds.indexOf(spriteId)]
      return picture ? [{ picture, ms: duration, isMirrored: mirrored }] : []
    })
  }
}

function isCutInSteps({ pictures }: ProjectStore, place: FigurePlace, change: PixelChange): boolean {
  const standing = pictures.read(place)
  return place.along.some(({ spriteId, how }) => {
    const other = pictures.read({ ...place, spriteId })
    return !!standing && !!other && changeAlong(change, how, standing, other).isCut
  })
}
