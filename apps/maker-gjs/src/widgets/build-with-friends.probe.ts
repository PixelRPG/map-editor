/** The widget half of `build-with-friends.gl.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import type Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { until } from '@pixelrpg/engine/until'
import { type Engine, LayerRow } from '@pixelrpg/gjs'

import { openGame, pause, settle } from './every-page.probe.ts'

export { hasGl } from './stop-keeps-the-place.probe.ts'

interface Parts {
  readonly _engineCtl: { readonly engine: Engine | null }
  readonly _friendsInRun: { readonly door: object }
  readonly _ownRun: { readonly building: { readonly isOn: boolean } }
  readonly _scene_editor_view: {
    readonly _pages: { readonly layers: Gtk.Widget }
    readonly activeLayerId: string | null
  }
  readonly _toasts: { addToast(toast: Adw.Toast): void }
}

export interface RefusedEdit {
  /** All the window said of it, and what of it one can read on the screen. */
  readonly said: readonly string[]
  readonly isOnScreen: boolean
  /** Whether the layers are the same, and the same one is in hand. */
  readonly isAsBefore: boolean
}

export interface WithFriendsReport {
  readonly deleted: RefusedEdit
  readonly locked: RefusedEdit
  readonly added: RefusedEdit
}

const all = (widget: Gtk.Widget): Gtk.Widget[] => {
  const found = [widget]
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) found.push(...all(child))
  return found
}

/** Play with somebody of another device, take the tools, and try what has to wait for the end of the run. */
export async function buildWithFriends(): Promise<WithFriendsReport> {
  const { window, parts: all_, act, close } = await openGame()
  const parts = all_ as unknown as Parts
  const view = parts._scene_editor_view
  const engine = () => parts._engineCtl.engine
  const rows = () => all(view._pages.layers).filter((widget) => widget instanceof LayerRow)
  /** What the page says of every layer, and the one in hand. */
  const layers = () =>
    JSON.stringify([rows().map((row) => [row.layerName, row.visible, row.locked]), view.activeLayerId])
  const said: string[] = []
  const { addToast } = parts._toasts
  parts._toasts.addToast = function (toast) {
    said.push(toast.title)
    addToast.call(this, toast)
  }
  const isOnScreen = () =>
    all(window).some((label) => label instanceof Gtk.Label && label.get_mapped() && label.label === said[0])
  const refused = async (edit: () => void): Promise<RefusedEdit> => {
    const before = layers()
    said.length = 0
    edit()
    await until(() => said.length > 0)
    // All of it is said in the turn of the tap; a second message would be here by now.
    await pause(300)
    settle()
    // On a busy machine the window draws it later than that.
    await until(isOnScreen)
    return { said: [...said], isOnScreen: isOnScreen(), isAsBefore: layers() === before }
  }
  try {
    act('open-scene-by-id', 'village')
    await until(() => engine()?.currentMapId === 'village')
    act('play')
    await until(() => engine()?.isPlayedHere() === true)
    const me = engine()?.excalibur?.localPlayerId ?? ''
    engine()?.excalibur?.setSeats([
      { playerId: me, source: { kind: 'keyboard', part: 'whole' } },
      { playerId: 'player-2', source: { kind: 'line', name: 'Mia' } },
    ])
    Object.defineProperty(parts._friendsInRun.door, 'hasFriendsIn', { configurable: true, value: true })
    act('play')
    await until(() => parts._ownRun.building.isOn)
    const row = () => {
      // The layer in hand: with it gone, another one would be.
      const found = rows().find(({ layerName }) => layerName === 'Ground')
      if (!found) throw new Error(`No such layer: ${layers()}`)
      return found
    }
    const deleted = await refused(() => void row().activate_action('layer.delete', null))
    const locked = await refused(() => row().set_property('locked', true))
    const added = await refused(() => act('new-layer', 'ground'))
    return { deleted, locked, added }
  } finally {
    delete (parts._friendsInRun.door as { hasFriendsIn?: boolean }).hasFriendsIn
    close()
  }
}
