import type Gtk from '@girs/gtk-4.0'
import type { PictureInGame, Size } from '@pixelrpg/drawing'
import type { SpriteSetData } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'
import {
  askWhere,
  type CellsAround,
  type ComponentRefOptions,
  presentPictureDialog,
  type ProposalSource,
  Where,
} from '@pixelrpg/gjs'

import { copyPicture } from './copy-picture.ts'
import { drawingAround } from './drawing-around.ts'
import { LARGEST_DRAWING } from './drawing-sizes.ts'
import { type PicturePlace, type PiecePlace, tilesOf } from './picture-edits.ts'
import { useWords, whyAsked } from './picture-use-words.ts'
import type { ProjectStore } from './project-store.ts'
import { Proposals } from './proposals.ts'
import { sheetNow } from './sheet-now.ts'
import { pictureUse } from './sheet-users.ts'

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
  /** Whether it is one of the ground of the open map. */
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
): Promise<void> {
  const place = one && {
    isStored: one.isStored,
    isThere: () => one.isThere?.() !== false,
    async copy() {
      const copy = await copyPicture(store, picture)
      const sheet = copy && sheetNow(store, copy.spriteSetId)
      return sheet && { place: copy, take: () => one.onCopied(copy, sheet) }
    },
  }
  return drawOn(store, parent, picture, place, onClosed)
}

/**
 * Let the person draw on a picture the game has, of one tile or of several. Each
 * stroke is in the game at once and everywhere the picture is seen; the page says
 * where that is. Whoever comes from one of several that show it is asked first,
 * and can have a picture for that one alone. There is nothing to store at the end,
 * `onClosed` only says that they are done looking.
 */
export async function drawOn(
  store: ProjectStore,
  parent: Gtk.Widget,
  picture: PicturePlace | PiecePlace,
  one?: PlaceOfPicture,
  onClosed: () => void = () => {},
): Promise<void> {
  const { resource, data } = store
  const sheet = resource?.spriteSets.get(picture.spriteSetId)?.data
  if (!resource || !data || !sheet || !canDrawOn(sheet)) return
  const { ramps, around } = await drawingAround(store)
  // Meanwhile another game was opened, or the place that asked is gone.
  const isGone = () => store.resource !== resource || !parent.get_root() || one?.isThere?.() === false
  const now = store.pictures.read(picture)
  if (!now || isGone()) return
  let place = picture
  let cells: CellsAround | undefined
  // What is painted on the open map counts as well.
  const { liveEngine } = store
  const open = liveEngine()?.currentMapId
  if (open) liveEngine()?.releaseMap(open)
  const use = pictureUse(place, data, store.mapDatas())
  if (one && use.choices > (one.isStored ? 1 : 0)) {
    const why = [whyAsked(use, !!one.isOnMap), ...(one.isPart ? [_('Here is only a part of it.')] : [])].join(' ')
    const where = await askWhere(parent, { picture: now, ground: around.ground, why })
    if (!where || isGone()) return
    if (where === Where.Here) {
      const copy = await one.copy()
      if (!copy || isGone()) return
      place = copy.place
      cells = copy.cells
      copy.take()
    }
  }
  // Read after the waits: a friend may have drawn meanwhile.
  const start = store.pictures.read(place)
  if (!start) return
  // Translators: below the name of a picture, where it is seen: only a part of the picture stands in that place.
  const partHere = _('Only here, a part of it')
  const here = one?.isPart ? partHere : _('Only here')
  const [first] = tilesOf(picture)
  presentPictureDialog(parent, {
    size: start,
    name: sheet.sprites.find(({ id }) => id === first)?.name,
    note: place === picture ? useWords(use) : here,
    papers: [{ start, inGame: inGame(store, place) }],
    ramps,
    around: { ...around, cells, isPiece: 'columns' in place },
    proposal: proposedFor(resource.path, place, start),
    follow: following(store, place.spriteSetId),
    async onDone() {
      onClosed()
      return true
    },
  })
}

/** What the assistant proposes for this picture, for the page it is drawn on. */
function proposedFor(projectPath: string, place: PicturePlace | PiecePlace, size: Size): ProposalSource {
  const proposals = new Proposals(projectPath)
  const names = new Map<string, string>()
  return {
    read() {
      const there = proposals.for(place, size)
      if (!there) return null
      const id = `${there.name} ${there.at}`
      names.set(id, there.name)
      return { ...there, id }
    },
    answer: (id, answer) => proposals.answer(names.get(id) ?? '', answer),
    follow: (changed) => proposals.follow(changed),
  }
}

/** Tells of whatever is drawn on a sheet, by whom ever. */
export const following =
  (store: Pick<ProjectStore, 'on'>, id: string) =>
  (changed: () => void): (() => void) =>
    store.on('picture-changed', ({ spriteSetId }) => {
      if (spriteSetId === id) changed()
    })

/** A picture for the page that is drawn on where it is. */
export function inGame({ pictures }: ProjectStore, place: PicturePlace | PiecePlace): PictureInGame {
  return {
    read: () => pictures.read(place),
    change: (change) => pictures.change(place, change) !== null,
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
