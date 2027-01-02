/** The widget half of `pull-larger.gl.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import type Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import Gtk from '@girs/gtk-4.0'
import { tilesOfPicture } from '@pixelrpg/drawing'
import { type Hut, hut } from '@pixelrpg/drawing/huts'
import type { Engine } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'
import { DoorPicture, LooksRow, PicturePage, PulledView, PullPage, SheetThumbnail } from '@pixelrpg/gjs'

import { pictureAt } from '../services/keep-pull.ts'
import { keepPiece } from '../services/own-pieces.ts'
import type { PiecePlace } from '../services/picture-edits.ts'
import { MAP, mapIsUp, openGame, pause, settle } from './every-page.probe.ts'
import { choiceOfSheet } from './world/tileset-choice.ts'

export { hasGl } from './stop-keeps-the-place.probe.ts'

function all<T extends Gtk.Widget>(root: Gtk.Widget | null, isMeant: (widget: Gtk.Widget) => widget is T): T[] {
  const found = root && isMeant(root) ? [root] : []
  for (let child = root?.get_first_child(); child; child = child.get_next_sibling()) {
    found.push(...all(child, isMeant))
  }
  return found
}

function press(widget: Gtk.Widget, key: number): void {
  const controllers = widget.observe_controllers()
  for (let i = 0; i < controllers.get_n_items(); i++) {
    const keys = controllers.get_item(i)
    if (!(keys instanceof Gtk.EventControllerKey)) continue
    if (keys.emit('key-pressed', key, 0, 0 as Gdk.ModifierType) as unknown as boolean) return
  }
  throw new Error(`Nothing takes the key ${Gdk.keyval_name(key)}`)
}

interface Hands {
  readonly _engineCtl: { readonly engine: { readonly excalibur: Engine | null } | null }
  _mapPictures: { _hold(place: PiecePlace): Promise<void> }
  _scene_editor_view: {
    _engine: object | null
    _pages: { brush: { _tileset_chips: Adw.ToggleGroup }; selected: { _empty_page: Adw.StatusPage } }
    setHouseMarked(isMarked: boolean): void
    brushes: { pictureToPull: PiecePlace | null; colourInHand: number }
  }
}

/** The game with a map open and a hut somebody drew in the hand. */
async function openWithHut(drawn: Hut, size?: { width: number; height: number }) {
  const game = await openGame(size)
  const { window, parts, act } = game
  act('open-scene-by-id', MAP)
  await mapIsUp(parts)
  const store = parts._projectStore
  const keep = async (one: Hut): Promise<PiecePlace> => {
    const tiles = tilesOfPicture(hut(one), { width: 16, height: 16 }).map((picture) => ({
      picture,
      like: { solid: true },
    }))
    const place = await keepPiece(store, { tiles, columns: one.columns, above: 1 })
    if (!place) throw new Error('The hut was not kept')
    return place
  }
  const place = await keep(drawn)
  const hands = parts as unknown as Hands
  // The brush is the engine's.
  await until(() => !!hands._scene_editor_view._engine)
  await hands._mapPictures._hold(place)
  act('sheet-page', 'brush')
  settle()
  const labelled = (root: Gtk.Widget | null, label: string) =>
    all(root, (one) => one instanceof Gtk.Label)
      .find((one) => one.label === label && one.get_mapped())
      ?.get_ancestor(Gtk.Button.$gtype) as Gtk.Button | undefined
  const dialog = () => window.get_visible_dialog() as Adw.Dialog | null
  return {
    ...game,
    store,
    place,
    dialog,
    inHand: () => hands._scene_editor_view.brushes.pictureToPull,
    mapView: hands._scene_editor_view,
    colourInHand: () => hands._scene_editor_view.brushes.colourInHand,
    building: () => pictureAt(store, place)?.building ?? null,
    keep,
    hold: (one: PiecePlace) => hands._mapPictures._hold(one),
    get engine() {
      return hands._engineCtl.engine?.excalibur as Engine
    },
    /** The button of the message. */
    offer: () => {
      const toasts = all(
        window,
        (one): one is Gtk.Widget => (one.constructor as typeof Gtk.Widget).$gtype.name === 'AdwToastWidget',
      )
      return toasts.map((toast) => labelled(toast, 'Size and colours…')).find((one) => one !== undefined)
    },
    button: () => labelled(window, 'Size and colours…'),
    async open() {
      act('pull-larger')
      await until(() => (this.view()?.get_width() ?? 0) > 0)
      await pause(400)
      settle()
    },
    view: () => all(dialog(), (one) => one instanceof PulledView)[0],
    door: () => all(dialog(), (one) => one instanceof DoorPicture)[0],
    handles: () =>
      all(dialog(), (one) => one instanceof Gtk.ToggleButton).filter((one) => one.has_css_class('pull-handle')),
    async done() {
      const button = labelled(dialog(), 'Done')
      button?.emit('clicked')
      await until(() => dialog() === null)
      settle()
    },
    labelled,
    leave() {
      dialog()?.force_close()
      game.close()
    },
  }
}

const blue = (handles: readonly Gtk.ToggleButton[]) =>
  handles.flatMap((one) => (one.active ? [one.get_tooltip_text()] : []))

/** From the picture in the hand to a house in the hand, with the keys alone, and back with Undo. */
export async function pullByKeys() {
  const app = await openWithHut({ columns: 5, rows: 4, door: 2 })
  try {
    const isOffered = app.button()?.get_sensitive() ?? false
    await app.open()
    const view = app.view()
    const guess = blue(app.handles())
    const before = { ...view.steps }
    press(view, Gdk.KEY_Right)
    const after = { ...view.steps }
    press(view, Gdk.KEY_Left)
    press(view, Gdk.KEY_Left)
    const smallest = { ...view.steps }

    press(app.door(), Gdk.KEY_Right)
    press(app.door(), Gdk.KEY_Return)
    const movedDoor = app.handles().findIndex((one) => !one.sensitive)
    press(app.door(), Gdk.KEY_Left)
    press(app.door(), Gdk.KEY_Return)

    const [first] = app.handles()
    first.grab_focus()
    first.activate()
    await pause(300)
    const hasKeys = app.window.get_focus() === first
    await app.done()
    await until(() => app.building() !== null)
    const kept = app.building()
    await until(() => app.inHand() !== null)
    const isInHand = app.inHand() !== null
    return {
      ...{ isOffered, guess, before, after, smallest, hasKeys, movedDoor, isInHand },
      kept: kept && { wider: kept.wider, door: kept.door, name: kept.name },
    }
  } finally {
    app.leave()
  }
}

/** On a small phone with letters twice as large: nothing is wider than the page, and its verbs are all there. */
export async function pullWithLargeLetters() {
  const settings = Gtk.Settings.get_default() as Gtk.Settings
  const before = settings.gtk_xft_dpi
  settings.gtk_xft_dpi = 2 * 96 * 1024
  const app = await openWithHut({ columns: 3, rows: 3, door: 1, hasPlanks: true }, { width: 360, height: 640 })
  try {
    await app.open()
    const page = all(app.dialog(), (one) => one instanceof PullPage)[0]
    const reach = (widget: Gtk.Widget | undefined) => {
      const [isThere, rect] = widget?.compute_bounds(page) ?? [false]
      return isThere && rect ? rect.get_x() + rect.get_width() : Number.NaN
    }
    const width = page.get_width()
    const verbs = ['Cancel', 'Done', 'Paint the pieces yourself'].map((name) => app.labelled(page, name))
    const looked = [...verbs, ...app.handles()]
    const cutOff = looked.flatMap((one) =>
      reach(one) <= width ? [] : [`${one?.tooltip_text ?? one?.label}: ${reach(one)}`],
    )
    const words = all(page, (one) => one instanceof Gtk.Label)
    const shortened = words.flatMap((one) => (one.get_mapped() && one.get_layout().is_ellipsized() ? [one.label] : []))
    return { width, shortened, cutOff, count: looked.length }
  } finally {
    app.leave()
    settings.gtk_xft_dpi = before
  }
}

/** What a hut can look like is chosen by keys alone, and what is chosen is told without its colour. */
export async function chooseLooks() {
  const app = await openWithHut({ columns: 5, rows: 4, door: 2, windows: [1] }, { width: 360, height: 640 })
  const cards = () =>
    all(app.dialog(), (one) => one instanceof LooksRow)
      .flatMap((row) => all(row, (one) => one instanceof Gtk.Button))
      .filter((one) => one.has_css_class('look-card'))
  const ticked = () =>
    cards().flatMap((one) =>
      all(one, (child) => child instanceof Gtk.Image).some(
        (tick) => tick.has_css_class('look-tick') && tick.get_mapped(),
      )
        ? [one.tooltip_text]
        : [],
    )
  try {
    await app.open()
    const isHandleInSight = (() => {
      const [page, [handle]] = [all(app.dialog(), (one) => one instanceof PullPage)[0], app.handles()]
      const [isThere, rect] = handle.compute_bounds(page)
      return isThere && rect.get_y() + rect.get_height() < page.get_height()
    })()
    const sizes = cards().map((one) => Math.min(one.get_width(), one.get_height()))
    const names = cards().flatMap((one) => one.tooltip_text ?? [])
    const before = ticked()
    for (const at of [0, 2]) {
      const card = cards()[at]
      card.grab_focus()
      card.activate()
      await pause(300)
    }
    const hasKeys = app.window.get_focus() === cards()[2]
    const after = ticked()
    cards()[6].activate()
    await pause(300)
    const words = all(app.dialog(), (one) => one instanceof Gtk.Label).filter((one) => one.get_mapped())
    const parts = ['Roof', 'Wall', 'Door'].filter((part) => words.some((one) => one.label === part))
    await app.done()
    await until(() => app.building() !== null)
    const kept = app.building()?.colours?.[0].names
    await until(() => app.colourInHand() === 2)
    const inHand = [app.colourInHand()]
    // Nothing is tapped, and then the other one.
    for (const at of [null, 0]) {
      // Waiting for the next one would take longer than the test may.
      if (inHand.at(-1) !== 2) break
      await app.open()
      const [look] = cards().filter((_one, i) => i === at)
      look?.activate()
      await pause(300)
      await app.done()
      // The house is taken once the map has read its sheet.
      await until(() => app.colourInHand() === (at === null ? 2 : 1))
      await pause(300)
      inHand.push(app.colourInHand())
    }
    return {
      ...{ isHandleInSight, names, before, after, hasKeys, parts, kept, inHand },
      smallest: Math.min(...sizes),
    }
  } finally {
    app.leave()
  }
}

/** What stands for the sheet of a hut: on its chip and in "New map"; and what the Selected page says while one has a frame. */
export async function showHut() {
  const app = await openWithHut({ columns: 5, rows: 4, door: 2 })
  try {
    const { _pages: pages } = app.mapView
    const chip = () => pages.brush._tileset_chips.get_toggle_by_name(app.place.spriteSetId)?.child ?? null
    await until(() => chip() !== null)
    const [thumb] = all(chip(), (one) => one instanceof SheetThumbnail)
    const onChip = (thumb as unknown as { _part: { width: number; height: number } | null })._part
    const choice = await choiceOfSheet(app.store.resource, app.place.spriteSetId)
    const title = () => pages.selected._empty_page.title
    const said = [title()]
    for (const isMarked of [true, false]) {
      app.mapView.setHouseMarked(isMarked)
      said.push(title())
    }
    const size = (part?: { width: number; height: number } | null) => part && [part.width, part.height]
    return { onChip: size(onChip), forNewMap: size(choice?.cover), said }
  } finally {
    app.leave()
  }
}

/** Whether its windows come again is said by keys, and the large picture does it at once. */
export async function chooseWindows() {
  const app = await openWithHut({ columns: 5, rows: 4, door: 2, windows: [1] }, { width: 1280, height: 720 })
  const answers = () => ['No', 'Yes'].map((one) => app.labelled(app.dialog(), one) as Gtk.ToggleButton)
  const isTicked = () => answers().map((one) => one.active)
  try {
    await app.open()
    const before = { columns: app.handles().length - 4, isTicked: isTicked() }
    const [, yes] = answers()
    yes.grab_focus()
    yes.activate()
    await until(() => app.handles().length - 4 > before.columns)
    const after = { columns: app.handles().length - 4, isTicked: isTicked(), hasKeys: app.window.get_focus() === yes }
    await app.done()
    await until(() => app.building() !== null)
    return { before, after, wider: app.building()?.wider }
  } finally {
    app.leave()
  }
}

/** Another hut comes onto a sheet the map has already, and the map takes its time to read that sheet again. */
export async function holdWhileTheMapReads() {
  const app = await openWithHut({ columns: 5, rows: 4, door: 2 })
  try {
    const { engine } = app
    const sheet = engine.gameProjectResource?.spriteSets.get(app.place.spriteSetId)
    if (!sheet) throw new Error('The map does not have the sheet')
    const read = sheet.takePictures.bind(sheet)
    sheet.takePictures = async (...latest) => {
      await pause(700)
      return read(...latest)
    }
    const before = engine.getBrushStops()
    await app.hold(await app.keep({ columns: 3, rows: 3, door: 1 }))
    return { before, after: engine.getBrushStops(), isInHand: app.inHand() !== null }
  } finally {
    await app.leave()
  }
}

/** Somebody draws on a hut, is asked, says no, draws again; then on a bush of two by two tiles. */
export async function offerAfterDrawing() {
  const app = await openWithHut({ columns: 5, rows: 4, door: 2 })
  let x = 20
  const drawOn = async (place: PiecePlace, isDrawn: boolean) => {
    app.window.drawOn(place)
    await until(() => app.dialog() !== null)
    await pause(300)
    if (isDrawn) app.store.pictures.change(place, { cells: [[x++, 24, '#3584e4']] })
    const page = all(app.dialog(), (one) => one instanceof PicturePage)[0]
    page.activate_action('picture.done', null)
    await until(() => app.dialog() === null)
    await pause(300)
    settle()
    return app.offer()
  }
  try {
    const looked = !!(await drawOn(app.place, false))
    await drawOn(app.place, true)
    // It may stand behind another message first.
    await until(() => app.offer() !== undefined)
    const offer = app.offer()
    offer?.emit('clicked')
    await until(() => app.view() !== undefined)
    const isOpened = app.view() !== undefined
    app.dialog()?.force_close()
    await until(() => app.dialog() === null)
    await pause(300)
    const again = !!(await drawOn(app.place, true))
    const bush = !!(await drawOn(await app.keep({ columns: 2, rows: 2 }), true))
    return { looked, drawn: !!offer, isOpened, again, bush }
  } finally {
    await app.leave()
  }
}

/** Somebody deletes the picture while the page is open. */
export async function pullWhatIsGone() {
  const app = await openWithHut({ columns: 5, rows: 4, door: 2 })
  try {
    await app.open()
    app.store.sheets.takeOutPictures(app.place.spriteSetId, app.place.spriteIds, (data) => {
      data.pieces = []
    })
    await until(() => app.dialog() === null)
    return { isOpen: app.dialog() !== null }
  } finally {
    app.leave()
  }
}
