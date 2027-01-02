/** The widget half of `drawn-in-hand.gl.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import type Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { isPieceStamp } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'
import { type Engine, PicturePage, type SceneEditor } from '@pixelrpg/gjs'

import type { ProjectStore } from '../services/project-store.ts'
import { draw } from './draw-picture.probe.ts'
import { openGame, settle } from './every-page.probe.ts'
import type { SceneEditorView } from './scene-editor-view.ts'

export { hasGl } from './stop-keeps-the-place.probe.ts'

const MAP = 'village'
const PHONE = { width: 360, height: 640 }
/** Where they stand among the sizes: two tiles by two, and three by three. */
const FOUR_TILES = 3
const LIKE_A_HOUSE = 4

interface Parts {
  readonly _engineCtl: { readonly engine: Engine | null }
  readonly _projectStore: ProjectStore
  readonly _scene_editor_view: SceneEditorView
  readonly _toasts: { readonly _liveToasts: ReadonlySet<Adw.Toast> }
}

function find<T extends Gtk.Widget>(root: Gtk.Widget, kind: new (...args: never[]) => T): T | null {
  if (root instanceof kind) return root
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) {
    const found = find(child, kind)
    if (found) return found
  }
  return null
}

const wordsOf = (toast: Adw.Toast) => (toast.get_custom_title() as Gtk.Label | null)?.get_label() ?? toast.get_title()

/** On a phone with the sheet up and another tool in the hand: draw a picture of four tiles, or a ground, and lay it. */
export async function drawAndLay(what: 'draw-tiles' | 'draw-ground', isLikeHouse = false) {
  const { window, parts: all, act, close } = await openGame(PHONE)
  const { _engineCtl, _projectStore: store, _scene_editor_view: view, _toasts: toasts } = all as unknown as Parts
  const engine = () => _engineCtl.engine?.excalibur
  const inside = view as unknown as { readonly _editor: SceneEditor; readonly _activeTool: string }
  const said = () => [...toasts._liveToasts].map(wordsOf)
  const dialog = () => window.get_visible_dialog()
  const inHand = () => {
    const stamp = engine()?.getActiveStamp()
    if (stamp && !isPieceStamp(stamp)) return `${stamp.columns} tiles across`
    return engine()?.getActiveTerrain()?.spriteSetId ?? null
  }
  try {
    act('open-scene-by-id', MAP)
    await until(() => _engineCtl.engine?.currentMapId === MAP && _engineCtl.engine.areToolsHere() === true)
    act('set-tool', 'select')
    act('sheet-page', 'brush')
    const wasOpen = inside._editor.sheetOpen
    act(what)
    await until(() => !!dialog() && !!find(dialog() as Adw.Dialog, PicturePage))
    settle()
    const page = find(dialog() as Adw.Dialog, PicturePage) as PicturePage
    if (what === 'draw-tiles') page.goTo(isLikeHouse ? LIKE_A_HOUSE : FOUR_TILES)
    for (let row = 0; row < 16; row++) draw(page, [0, row], [15, row])
    page.activate_action('picture.done', null)
    if (what === 'draw-ground') {
      await until(() => !!dialog() && !find(dialog() as Adw.Dialog, PicturePage))
      settle()
      const buttons: Gtk.Button[] = []
      const collect = (at: Gtk.Widget) => {
        if (at instanceof Gtk.Button && at.has_css_class('pill')) buttons.push(at)
        for (let child = at.get_first_child(); child; child = child.get_next_sibling()) collect(child)
      }
      collect(dialog() as Adw.Dialog)
      buttons[0]?.emit('clicked')
    }
    await until(() => dialog() === null && inHand() !== null && !inside._editor.sheetOpen && said().length > 0)
    const drawn = {
      wasOpen,
      isOpen: inside._editor.sheetOpen,
      tool: inside._activeTool,
      hand: inHand(),
      said: said(),
    }
    // The question is left without an answer.
    if (isLikeHouse) for (const toast of [...toasts._liveToasts]) toast.dismiss()
    const saidNext = said()
    engine()?.paintTileAt('layer_ground', 3, 20, 1)
    // At once: it goes by itself after a while, and that is not what is asked.
    const saidOnceLaid = said()
    const thing = store.data?.entityLibrary?.[0]?.id ?? ''
    act('set-object-brush', thing)
    const saidOfThing = said()
    engine()?.placeObjectAt(thing, null, 4, 20)
    const saidOncePlaced = said()
    const sheet = what === 'draw-tiles' ? view.brushes.hand.sheetId : 'own-grounds'
    const isOnMap = store.mapSheets.of(MAP).some(({ id }) => id === sheet)
    return {
      ...drawn,
      saidNext,
      saidOnceLaid,
      things: [saidOfThing, saidOncePlaced],
      isOnMap,
      canGoAgain: !!sheet && store.mapSheets.takeOff(MAP, sheet) !== null,
    }
  } finally {
    close()
  }
}
