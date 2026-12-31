import type Gtk from '@girs/gtk-4.0'
import type { PictureInGame } from '@pixelrpg/drawing'
import type { SpriteSetData } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'
import {
  askWhere,
  type CellsAround,
  type ComponentRefOptions,
  loadPictureSheet,
  presentPictureDialog,
  Where,
} from '@pixelrpg/gjs'

import { copyPicture } from './copy-picture.ts'
import { drawingAround, LARGEST_DRAWING } from './drawing-around.ts'
import type { PicturePlace } from './picture-edits.ts'
import { useWords, whyAsked } from './picture-use-words.ts'
import type { ProjectStore } from './project-store.ts'
import { pictureUse } from './sheet-users.ts'

/**
 * Whether the pictures of this sheet can be drawn on. One picture of a figure is
 * one step of a walk: changed alone, the hero would have a hat in every fourth
 * step only.
 */
export function canDrawOn({ kind, spriteWidth, spriteHeight }: SpriteSetData): boolean {
  return kind !== 'character' && spriteWidth <= LARGEST_DRAWING && spriteHeight <= LARGEST_DRAWING
}

type From = Parameters<NonNullable<ComponentRefOptions['drawOnPicture']>['open']>[2]

/**
 * Let the person draw on a picture the game has. Each stroke is in the game at
 * once and everywhere the picture is seen; the page says where that is. Whoever
 * comes from one of several that show it is asked first, and can have a picture
 * for that one alone. There is nothing to store at the end, `onClosed` only says
 * that they are done looking.
 */
export async function drawOnPicture(
  store: ProjectStore,
  parent: Gtk.Widget,
  picture: PicturePlace,
  { place: one, onClosed }: From = { onClosed() {} },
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
    const where = await askWhere(parent, { picture: now, ground: around.ground, why: whyAsked(use, !!one.cells) })
    if (!where || isGone()) return
    if (where === Where.Here) {
      const copy = await copyPicture(store, place)
      const own = copy && (await loadPictureSheet(resource.spriteSets.get(copy.spriteSetId)))
      cells = await one.cells?.()
      if (!own || isGone()) return
      place = copy
      one.onCopied(copy, own)
    }
  }
  // Read after the waits: a friend may have drawn meanwhile.
  const start = store.pictures.read(place)
  if (!start) return
  presentPictureDialog(parent, {
    size: start,
    name: sheet.sprites.find(({ id }) => id === picture.spriteId)?.name,
    note: place === picture ? useWords(use) : _('Only here'),
    papers: [{ start, inGame: inGame(store, place) }],
    ramps,
    around: { ...around, cells },
    follow: following(store, place.spriteSetId),
    async onDone() {
      onClosed()
      return true
    },
  })
}

/** Tells of whatever is drawn on a sheet, by whom ever. */
export const following =
  (store: Pick<ProjectStore, 'on'>, id: string) =>
  (changed: () => void): (() => void) =>
    store.on('picture-changed', ({ spriteSetId }) => {
      if (spriteSetId === id) changed()
    })

/** A picture for the page that is drawn on where it is. */
export function inGame({ pictures }: ProjectStore, place: PicturePlace): PictureInGame {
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
