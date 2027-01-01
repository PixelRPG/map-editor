import type Gtk from '@girs/gtk-4.0'
import { buildingsIn } from '@pixelrpg/engine'
import { lookWords, presentPictureDialog, presentPullDialog } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import { drawingAround } from './drawing-around.ts'
import { keepPull, mapsInLook, pictureAt, type PullKept } from './keep-pull.ts'
import type { PiecePlace } from './picture-edits.ts'
import type { ProjectStore } from './project-store.ts'
import { PullInWork } from './pull-in-work.ts'
import { pieceAt, piecesOf } from './pulled-picture.ts'

export interface PullLargerHost {
  /** Kept: it is pulled larger from now on, or with `false` no more. */
  onKept(kept: PullKept, isPulled: boolean): void
  /** Somebody else took the picture away while the page was open. */
  onGone(): void
}

/** Let somebody say how the picture at `place` gets larger as they pull it. */
export async function pullLarger(
  store: ProjectStore,
  parent: Gtk.Widget,
  place: PiecePlace,
  { onKept, onGone }: PullLargerHost,
): Promise<void> {
  const { resource } = store
  const { ramps, around } = await drawingAround(store)
  // Meanwhile another game was opened, or the picture is gone.
  const on = store.resource === resource && parent.get_root() ? pictureAt(store, place) : null
  if (!on) return
  const work = new PullInWork(on, {
    ramps,
    nameOf: lookWords,
    // Translators: a house somebody drew comes in several colours. The first is what all of them are called together, the second the one it was drawn in.
    words: { name: _('Colour'), drawn: _('As it was drawn') },
    mapsInLook(name) {
      const now = pictureAt(store, place)
      return now ? mapsInLook(store, now, name) : []
    },
  })
  const drawPieces = (page: Gtk.Widget) =>
    new Promise<void>((resolve) => {
      const { pulled } = work
      const { used } = piecesOf(pulled)
      const first = pieceAt(pulled, used[0])
      presentPictureDialog(page, {
        size: first,
        name: _('Pieces in between'),
        papers: used.map((column, at) => ({
          start: pieceAt(pulled, column),
          name: used.length === 1 ? undefined : at === 0 ? _('Left') : _('Right'),
        })),
        ramps,
        around: { ...around, isPiece: true },
        async onDone(pictures) {
          const drawn = pictures.flatMap((picture, at) => (picture ? [[used[at], picture] as const] : []))
          work.drawPieces(new Map(drawn))
          resolve()
          return true
        },
      })
    })
  presentPullDialog(parent, {
    name: on.building?.name ?? newName(store),
    isPulled: !!on.building,
    ground: around.ground,
    tile: around.tile.width,
    read: () => work.onPage(),
    tapColumn: (column) => work.tapColumn(column),
    tapRow: (row) => work.tapRow(row),
    tapDoor: (x, y) => work.tapDoor(x, y),
    tapWindows: (comeAgain) => work.tapWindows(comeAgain),
    tapLook: (at) => work.tapLook(at),
    tapOwnLook: () => work.tapOwnLook(),
    takeColour: (part, colour) => work.takeColour(part, colour),
    drawPieces,
    follow(changed) {
      const look = ({ spriteSetId }: { spriteSetId?: string }) => {
        if (spriteSetId && spriteSetId !== place.spriteSetId) return
        const now = pictureAt(store, place)
        if (now) work.follow(now)
        changed(now === null)
        if (!now) onGone()
      }
      const stops = [store.on('picture-changed', look), store.on('sprite-sets-changed', look)]
      return () => {
        for (const stop of stops) stop()
      }
    },
    async onDone(name) {
      // It is kept beside its own game, or nowhere.
      if (store.resource !== resource) return true
      const kept = await keepPull(store, place, name === null ? null : work.pulled, name ?? '')
      if (kept) onKept(kept, name !== null)
      return kept !== null
    },
  })
}

/** One nobody has to think of, and that no other has. */
function newName({ resource }: ProjectStore): string {
  const all = [...(resource?.spriteSets.values() ?? [])].flatMap(({ data }) => (data ? buildingsIn(data) : []))
  const names = new Set(all.map(({ name }) => name))
  // Translators: what the app calls a house somebody drew, until they call it something else; %d counts them.
  const word = _('Drawn by me %d')
  const nameAt = (count: number) => word.replace('%d', () => String(count))
  let count = 1
  while (names.has(nameAt(count))) count++
  return nameAt(count)
}
