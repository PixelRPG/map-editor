/** The widget half of `delete-drawing.probe.spec.ts`, loaded lazily so the node test bundle never sees `gi://`. */

import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import type { SpriteSetData } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'

import { countDrawings, deleteDrawing, isStepOfAnother } from '../services/delete-drawing.ts'
import { keepPiece } from '../services/own-pieces.ts'
import type { ProjectStore } from '../services/project-store.ts'
import { gameWithDrawings, grey } from './drawn-together.probe.ts'
import { confirmDrawingsDelete } from './tiles/tiles-dialogs.ts'

export { hasDisplay } from '@pixelrpg/gjs'
export { countDrawings, isStepOfAnother }

const sheetIn = (store: ProjectStore, id: string) =>
  store.resource?.spriteSets.get(id)?.data as SpriteSetData | undefined

/** That game with a second large picture, and what it says of one of its sheets. */
export async function gameToDeleteIn() {
  const { store } = await gameWithDrawings()
  const large = { tiles: [{ picture: grey(200), like: { solid: true } }, { picture: grey(220) }], columns: 2 }
  await keepPiece(store, large, sheetIn(store, 'own-pieces'))
  return {
    store,
    take: (spriteSetId: string, spriteId: number) => deleteDrawing(store, { spriteSetId, spriteId }),
    /** The pictures and the large ones of a sheet as they are stored; `null` without the sheet. */
    stored: (id: string) => {
      const sheet = sheetIn(store, id)
      return sheet ? structuredClone({ sprites: sheet.sprites, pieces: sheet.pieces ?? [] }) : null
    },
    /** What a picture looks like: the red of its first point. */
    red: (spriteSetId: string, spriteId: number) =>
      store.pictures.readAll([{ spriteSetId, spriteId }])?.[0].data[0] ?? null,
    /** Somebody paints a map with a picture. */
    paint: (spriteSetId: string, spriteId: number) => {
      const map = store.mapDatas()[0]
      const layer = map.layers[0]
      if (!layer) return
      Object.assign(layer, { sprites: [{ x: 0, y: 0, spriteSetId, spriteId }] })
    },
    /** They make a ground brush of it. */
    brushOf: (spriteSetId: string, spriteId: number) =>
      Object.assign(sheetIn(store, spriteSetId) ?? {}, {
        terrains: [{ id: 'mud', name: 'Mud', type: 'corner', tiles: { 255: spriteId } }],
      }),
  }
}

/** What the question says for `count` pictures, and whether "Delete" means yes. */
export async function ask(count: number) {
  Adw.init()
  const window = new Adw.Window({ content: new Gtk.Box(), defaultWidth: 360, defaultHeight: 640 })
  window.present()
  const answer = confirmDrawingsDelete(window, count)
  await until(() => window.get_visible_dialog() !== null)
  const dialog = window.get_visible_dialog() as Adw.AlertDialog
  const { heading } = dialog
  dialog.emit('response', 'confirm')
  const isYes = await answer
  window.destroy()
  return { heading, isYes }
}
