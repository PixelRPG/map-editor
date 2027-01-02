import type Gtk from '@girs/gtk-4.0'
import { isSamePicture, type PictureInGame } from '@pixelrpg/drawing'
import { isSmallEnough, type SpriteSetData } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'
import {
  askWhere,
  type CellsAround,
  type ComponentRefOptions,
  type FriendsSource,
  presentPictureDialog,
  shippedPictureName,
  type StepsOnPage,
  Where,
  type WhereQuestion,
} from '@pixelrpg/gjs'
import { uiLocale } from '@pixelrpg/gjs/ui-locale'

import { copyPicture } from './copy-picture.ts'
import { drawingAround } from './drawing-around.ts'
import { LARGEST_DRAWING } from './drawing-sizes.ts'
import { earlierPictures } from './earlier-pictures.ts'
import { MadeOfPicture } from './keep-pull.ts'
import { friendsAtPicture } from './friends-at-picture.ts'
import { piecesOfGround, strokeOnGround } from './ground-follows.ts'
import type { PicturePlace, PiecePlace } from './picture-edits.ts'
import { movesInGame } from './moves-in-game.ts'
import { nameOfPicture } from './picture-name.ts'
import { useWords, whyAsked } from './picture-use-words.ts'
import type { ProjectStore } from './project-store.ts'
import { proposedForPicture } from './proposals-on-page.ts'
import { sheetNow } from './sheet-now.ts'
import { stepsInGame } from './steps-in-game.ts'
import { type PictureUse, pictureUse } from './sheet-users.ts'

/**
 * Whether the pictures of this sheet can be drawn on one by one. One of a figure
 * is one step of a walk: changed alone, the hero would have a hat in every fourth
 * step only. A figure is drawn as a whole, see `drawFigure`.
 */
export function canDrawOn({ kind, spriteWidth, spriteHeight }: SpriteSetData): boolean {
  return kind !== 'character' && spriteWidth <= LARGEST_DRAWING && spriteHeight <= LARGEST_DRAWING
}

type From = Parameters<NonNullable<ComponentRefOptions['drawOnPicture']>['open']>[2]

/** One place that shows a picture, for whoever comes from there. */
export interface PlaceOfPicture {
  /** Whether the game has it there already. */
  readonly isStored?: boolean
  /** Whether it is one of the open map, of its ground or a thing that stands there. */
  readonly isOnMap?: boolean
  /** Whether only some tiles of the picture are there. */
  readonly isPart?: boolean
  isThere?(): boolean
  /** A picture for this place alone. `take` gives it to the place. */
  copy(): Promise<{
    readonly place: PicturePlace | PiecePlace
    /** The place with what is around it. */
    readonly cells?: CellsAround
    take(): void
  } | null>
}

/** Let the person draw on the picture that a thing, an item or a tile of the Library shows; see {@link drawOn}. */
export function drawOnPicture(
  store: ProjectStore,
  parent: Gtk.Widget,
  picture: PicturePlace,
  { place: one, onClosed }: From = { onClosed() {} },
  isOnMap = false,
): Promise<void> {
  const place = one && {
    isStored: one.isStored,
    isOnMap,
    isThere: () => one.isThere?.() !== false,
    async copy() {
      const copy = await copyPicture(store, picture)
      const sheet = copy && sheetNow(store, copy.spriteSetId)
      return sheet && { place: copy, take: () => one.onCopied(copy, sheet) }
    },
  }
  return drawOn(store, parent, picture, place, () => onClosed())
}

/**
 * Let the person draw on a picture the game has, of one tile or of several. Each
 * stroke is in the game at once and everywhere the picture is seen; the page says
 * where that is. Whoever comes from one of several that show it is asked first,
 * and can have a picture for that one alone. There is nothing to store at the end,
 * `onClosed` only says that they are done looking, and on which picture they drew, `null` for none.
 */
export async function drawOn(
  store: ProjectStore,
  parent: Gtk.Widget,
  picture: PicturePlace | PiecePlace,
  one?: PlaceOfPicture,
  onClosed: (drawn: PicturePlace | PiecePlace | null) => void = () => {},
): Promise<void> {
  const { resource, data } = store
  const sheet = resource?.spriteSets.get(picture.spriteSetId)?.data
  if (!resource || !data || !sheet || !canDrawOn(sheet)) return
  const { ramps, around } = await drawingAround(store)
  // Meanwhile another game was opened, or the place that asked is gone.
  const isGone = () => store.resource !== resource || !parent.get_root() || one?.isThere?.() === false
  const now = store.pictures.read(picture)
  if (!now || isGone()) return
  // What is painted on the open map counts as well.
  const open = store.liveEngine()?.currentMapId
  if (open) store.liveEngine()?.releaseMap(open)
  // The edges of a ground go along with its tile.
  const pieces = 'columns' in picture ? null : piecesOfGround(store, picture)
  const { spriteSetId } = picture
  const use = pictureUse(pieces ? { spriteSetId, spriteIds: pieces } : picture, data, store.mapDatas())
  const why = one && whyAskedAt(one, use)
  const question = { picture: now, ground: around.ground, why }
  const chosen: Chosen | null = why ? await askedAt(parent, { one, picture, isGone }, question) : { place: picture }
  if (!chosen) return
  const { place, cells } = chosen
  // Read after the waits: a friend may have drawn meanwhile.
  const start = store.pictures.read(place)
  if (!start) return
  // Translators: below the name of a picture, where it is seen: only a part of the picture stands in that place.
  const partHere = _('Only here, a part of it')
  const here = one?.isPart ? partHere : _('Only here')
  const made = 'columns' in place ? new MadeOfPicture(store, place) : null
  const follow = following(store, place.spriteSetId)
  presentPictureDialog(parent, {
    size: start,
    name: nameOfPicture(store, picture, uiLocale(), shippedPictureName),
    note: place === picture ? useWords(use) : here,
    papers: [{ start, inGame: inGame(store, place), moves: movesInGame(store, place), steps: stepsOn(store, place) }],
    ramps,
    around: { ...around, cells, isPiece: 'columns' in place, isGround: pieces !== null && !cells },
    proposal: proposedForPicture(resource.path, { place, copyOf: picture }, start),
    earlier: earlierPictures(store, [place]),
    friends: friendsAt(store, [place]),
    follow: (changed) =>
      follow(() => {
        made?.look()
        changed()
      }),
    async onDone() {
      made?.keepUp()
      const now = store.pictures.read(place)
      onClosed(now && !isSamePicture(now, start) ? place : null)
      return true
    },
  })
}

/** Why somebody who comes from `one` is asked first, `null` where nothing else shows the picture. */
function whyAskedAt({ isStored, isOnMap = false, isPart }: PlaceOfPicture, use: PictureUse): string | null {
  // Things on a map have the look of the Library together: one choice, and a stroke changes all of them.
  const shown = isOnMap ? Math.max(use.choices, use.times + use.items) : use.choices
  if (shown <= (isStored ? 1 : 0)) return null
  return [whyAsked(use, isOnMap), ...(isPart ? [_('Here is only a part of it.')] : [])].join(' ')
}

/** What somebody draws on: the picture itself, or a copy for one place, with what is around it. */
interface Chosen {
  readonly place: PicturePlace | PiecePlace
  readonly cells?: CellsAround
}

interface Asked {
  readonly one: PlaceOfPicture
  readonly picture: PicturePlace | PiecePlace
  isGone(): boolean
}

/** Ask whether the picture changes everywhere or only at `one`, which gets its copy then. `null` for nowhere. */
async function askedAt(
  parent: Gtk.Widget,
  { one, picture, isGone }: Asked,
  question: WhereQuestion,
): Promise<Chosen | null> {
  const where = await askWhere(parent, question)
  if (!where || isGone()) return null
  if (where === Where.Everywhere) return { place: picture }
  const copy = await one.copy()
  if (!copy || isGone()) return null
  copy.take()
  return copy
}

/** Tells of whatever is drawn on a sheet, and how its pictures move, by whom ever. */
export const following =
  (store: Pick<ProjectStore, 'on'>, id: string) =>
  (changed: () => void): (() => void) => {
    const isOurs = ({ spriteSetId }: { spriteSetId?: string }) => {
      if (spriteSetId === id) changed()
    }
    const stops = [store.on('picture-changed', isOurs), store.on('sprite-sets-changed', isOurs)]
    return () => {
      for (const stop of stops) stop()
    }
  }

/** Who else is at one of these pictures, for the page that shows them in this order. */
export function friendsAt(store: ProjectStore, places: readonly (PicturePlace | PiecePlace)[]): FriendsSource {
  const tileOf = (id: string) => {
    const sheet = store.resource?.spriteSets.get(id)?.data
    return sheet ? { width: sheet.spriteWidth, height: sheet.spriteHeight } : null
  }
  const onDrawn = (id: string, drawn: () => void) =>
    store.on('picture-changed', ({ spriteSetId }) => {
      if (spriteSetId === id) drawn()
    })
  return friendsAtPicture({ people: () => store.people(), tileOf, onDrawn }, places)
}

/** A picture for the page that is drawn on where it is. */
export function inGame(store: ProjectStore, place: PicturePlace | PiecePlace): PictureInGame {
  const { pictures } = store
  return {
    read: () => pictures.read(place),
    change(change) {
      const all = 'columns' in place ? null : strokeOnGround(store, place, change)
      return (all ? pictures.changeAll(place.spriteSetId, all) : pictures.change(place, change)) !== null
    },
    undo: () => pictures.undo(place),
    redo: () => pictures.redo(place),
    get canUndo() {
      return pictures.canUndo(place)
    },
    get canRedo() {
      return pictures.canRedo(place)
    },
  }
}

/** The steps somebody draws for it. `undefined` for a picture that cannot have any: too large, or a part of one. */
export function stepsOn(store: ProjectStore, place: PicturePlace | PiecePlace): StepsOnPage | undefined {
  const { pictures } = store
  const [steps, picture] = [stepsInGame(store, place), pictures.read(place)]
  if (!steps || !picture || !isSmallEnough(picture)) return undefined
  return {
    ...steps,
    inGame: (id) => ({
      read: () => steps.list().find((step) => step.id === id)?.picture ?? null,
      change: (change) => steps.change(id, change) !== null,
      // One row of them for the picture and all of its steps.
      undo: () => pictures.undo(place),
      redo: () => pictures.redo(place),
      get canUndo() {
        return pictures.canUndo(place)
      },
      get canRedo() {
        return pictures.canRedo(place)
      },
    }),
  }
}
