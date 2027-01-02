/** The widget half of `drawn-together.probe.spec.ts`, loaded lazily so the node test bundle never sees `gi://`. */

import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import { emptyPicture, type Picture } from '@pixelrpg/drawing'
import { until } from '@pixelrpg/engine/until'
import { type CardGallery, type GalleryCard, TileSheet } from '@pixelrpg/gjs'

import { MapPictures, type MapPicturesHost } from '../services/map-pictures.ts'
import { keepDrawing } from '../services/own-drawings.ts'
import { keepPiece } from '../services/own-pieces.ts'
import { loadProjectAsAtlas } from '../services/project-loader.ts'
import { scaffoldProjectFrom } from '../services/project-scaffold.ts'
import { ProjectStore } from '../services/project-store.ts'
import { TEMPLATES_ROOT } from '../services/templates.ts'
import { type TileReports, TilesController } from '../services/tiles-controller.ts'
import type { UndoOffer } from '../services/undo-toasts.ts'
import { TilesDetailPane } from './tiles/tiles-detail-pane.ts'
import { TilesView } from './tiles-view.ts'
import { choiceOfSheet, sheetToBeginWith, withDrawnAsOne } from './world/tileset-choice.ts'

export { hasDisplay } from '@pixelrpg/gjs'
export { sheetToBeginWith }

const PX = 16
/** A picture of one tile, all of one grey. */
export const grey = (shade: number): Picture => {
  const picture = emptyPicture({ width: PX, height: PX })
  picture.data.fill(255)
  for (let at = 0; at < picture.data.length; at += 4) picture.data.fill(shade, at, at + 3)
  return picture
}

/** A new game on the disk in which somebody drew two small pictures and a large one of two tiles. */
export async function gameWithDrawings() {
  const dir = `${GLib.dir_make_tmp('pixelrpg-drawn-XXXXXX')}/game`
  scaffoldProjectFrom(`${TEMPLATES_ROOT}/blank-starter`, dir)
  const project = await loadProjectAsAtlas(`${dir}/game-project.json`)
  const store = new ProjectStore()
  store.setProject(project)
  for (const shade of [40, 80]) await keepDrawing(store, grey(shade))
  await keepPiece(store, { tiles: [{ picture: grey(120) }, { picture: grey(160) }], columns: 1, above: 1 })
  return { project, store }
}

/** What "New map" offers of that game. */
export async function choices() {
  const { project, store } = await gameWithDrawings()
  const found = await Promise.all((store.data?.spriteSets ?? []).map(({ id }) => choiceOfSheet(project.resource, id)))
  return withDrawnAsOne(found.filter((one) => one !== null))
}

/** Somebody takes one of the drawn sheets for a map without any: what the map has then, what was said, and after Undo. */
export async function putOnMap(spriteSetId: string) {
  const { project, store } = await gameWithDrawings()
  const [{ id: mapId, spriteSets = [] }] = store.mapDatas()
  const drawnOn = () =>
    store.mapSheets
      .of(mapId)
      .map(({ id }) => id)
      .filter((id) => !spriteSets.some((ref) => ref.id === id))
  const said: string[] = []
  const offers: UndoOffer[] = []
  const shown: string[] = []
  const pictures = new MapPictures({
    store,
    scenes: { currentSceneId: mapId },
    toasts: {
      showToast: (words: string) => void said.push(words),
      showUndoToast: (words: string, offer: UndoOffer) => {
        said.push(words)
        offers.push(offer)
      },
    },
    sheetsAreRead: async () => {},
    project: () => project,
    mapView: () => ({ showAddedTileset: async (_project: unknown, _map: string, id: string) => void shown.push(id) }),
  } as unknown as MapPicturesHost)
  await pictures.paintWith(spriteSetId)
  const onMap = drawnOn()
  offers[0]?.undo()
  return { onMap, said, shown, undos: offers.length, after: drawnOn() }
}

function labelsIn(widget: Gtk.Widget): string[] {
  if (widget instanceof Gtk.Label) return [widget.label]
  const found: string[] = []
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) found.push(...labelsIn(child))
  return found
}

interface Pane {
  _brush_group: { set_active_name(name: string): void }
  _sheet: TileSheet
  _sheets_box: Gtk.Box
  _tile_sheet: Gtk.Revealer
  _inspector: { _delete_button: Gtk.Button }
}

/** The page "Graphics" of that game, list and detail side by side. */
export async function openGraphics() {
  const { project, store } = await gameWithDrawings()
  const [view, pane] = [new TilesView(), new TilesDetailPane()]
  view.attachDetail(pane)
  const offers: UndoOffer[] = []
  const said: string[] = []
  const reports = {
    reportDeleted: (name: string, offer: UndoOffer) => {
      said.push(name)
      offers.push(offer)
    },
    reportWalls: () => {},
  } as unknown as TileReports
  new TilesController(view, store, { on: () => {} } as never, { reports, drawOn: () => {} })
  const box = new Gtk.Box()
  pane.hexpand = true
  for (const part of [view, pane]) box.append(part)
  const window = new Gtk.Window({ default_width: 1100, default_height: 700, child: box })
  window.present()
  await view.setProject(project.resource, true)
  const gallery = (view as unknown as { _tilesets_gallery: CardGallery })._tilesets_gallery
  const parts = pane as unknown as Pane
  const sheets = () => {
    const found: TileSheet[] = []
    for (let one = parts._sheets_box.get_first_child(); one; one = one.get_next_sibling())
      if (one instanceof TileSheet) found.push(one)
    return found
  }
  const items = () => [...(gallery as unknown as { _cardsById: Map<string, GalleryCard> })._cardsById]
  await until(() => sheets().length === 2 && items().length > 0)
  let title = ''
  view.connect('detail-title', (_view: TilesView, now: string) => {
    title = now
  })
  return {
    said,
    offers,
    sheetsOfGame: () => [...project.resource.spriteSets.keys()].filter((id) => id.startsWith('own-')),
    cards: () => items().map(([id, card]) => [id, ...labelsIn(card)].join(' | ')),
    open: () => view.activeItemId,
    title: () => title,
    choose: (id: string) => view.focusTileset(id),
    brush: (name: string) => parts._brush_group.set_active_name(name),
    /** The rows of each sheet on the page, with a star at the open one. */
    shown: () => sheets().map((one) => `${one.grid?.rows}${one === parts._sheet ? '*' : ''}`),
    tap: (at: number, tile: number) => sheets()[at].emit('tile-selected', tile),
    paint: (at: number, ...tiles: number[]) => sheets()[at].emit('tiles-painted', tiles),
    /** As on a phone, where what belongs to a tile is a sheet over the page; whether that is open. */
    makeNarrow: () => {
      pane.isNarrow = true
    },
    isSheetOpen: () => parts._tile_sheet.reveal_child && parts._inspector._delete_button.get_mapped(),
    onGone: (act: () => void) => view.connect('detail-gone', act),
    /** Whether the page shows the sheets the game has by now. */
    isCalm: () => {
      const left = [...project.resource.spriteSets.keys()].filter((id) => id.startsWith('own-'))
      return left.length === 0 || (sheets().length === left.length && left.includes(view.activeItemId ?? ''))
    },
    /** Somebody paints the first map with a picture. */
    paintMap: (spriteSetId: string, spriteId: number) =>
      Object.assign(store.mapDatas()[0].layers[0], { sprites: [{ x: 0, y: 0, spriteSetId, spriteId }] }),
    /** What is said over the page; `null` while nothing is. */
    question: () => {
      const over = Gtk.Window.list_toplevels().find((one) => (one as Gtk.Window).transientFor === window)
      return over ? labelsIn(over).join(' | ') : null
    },
    /** "Delete this picture": whether it is there, and a press on it. */
    mayDelete: () => parts._inspector._delete_button.visible,
    deletePicked: () => parts._inspector._delete_button.emit('clicked'),
    picked: () => parts._sheet.selectedSpan,
    isSolid: (id: string, tile: number) =>
      !!project.resource.spriteSets.get(id)?.data?.sprites.find((one) => one.id === tile)?.solid,
    /** A friend deletes a sheet. */
    lose: async (id: string) => {
      store.deleteSpriteSet(id)
      await view.setProject(project.resource)
    },
    /** One card is dragged to the place of another; what is written for it. */
    drag(id: string, to: string): string[] {
      let order: string[] = []
      const asked = view.connect('spriteset-reorder-requested', (_view: TilesView, ids: string[]) => {
        order = ids
      })
      gallery.emit('reorder-requested', id, to)
      view.disconnect(asked)
      return order
    },
    delete: (...ids: string[]) => view.emit('spriteset-delete-requested', ids),
    close: () => window.destroy(),
  }
}
