/** The widget half of `go-to.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { isCharacterEntity } from '@pixelrpg/engine'

import { GameIndex, linkOf } from '../services/find-in-game.model.ts'
import type { CheckupLink } from '../services/game-checkup.model.ts'
import { linkNaming } from '../services/link-row.ts'
import type { ProjectStore } from '../services/project-store.ts'
import type { StatefulWindowActions } from '../actions/stateful-actions.ts'
import { openGame } from './names.probe.ts'

export { hasDisplay } from './display.probe.ts'

interface Parts {
  readonly _projectStore: ProjectStore
  readonly _actions: StatefulWindowActions
  readonly _engineCtl: { ensureForMap(): Promise<void> }
  readonly _router: { readonly currentView: string | null }
  readonly _scene_editor_view: { showInspector: boolean; selectedName: string; _shownPage: string }
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** The game with one of its maps open and the brush in the hand. */
async function openAtMap() {
  const { window, parts: all, act, close } = await openGame()
  const parts = all as unknown as Parts
  // Where there is no graphics card the engine gives up after 20 s; what the window does needs none.
  parts._engineCtl.ensureForMap = async () => {}
  act('open-scene-by-id', 'tree-house')
  act('tool', 'pencil')
  await pause(300)
  const goTo = (link: CheckupLink) => (window as unknown as { goTo(link: CheckupLink): void }).goTo(link)
  return { window, parts, act, goTo, close }
}

/** Go to the step of the thing `thingId` that names `id`: the title of the card with the focus, and whether one sees it. */
export async function goToStepNaming(thingId: string, id: string) {
  const { window, act, goTo, close } = await openAtMap()
  // As from "Used in", and so low that the card is below what one sees at first.
  window.set_default_size(1280, 420)
  act('mode', 'game')
  act('game-section', 'flags')
  await pause(200)
  goTo(linkNaming({ action: 'win.open-object', target: thingId }, id))
  const card = () => window.get_focus()?.get_ancestor(Adw.ExpanderRow.$gtype) as Adw.ExpanderRow | null | undefined
  const isInSight = () => {
    const viewport = card()?.get_ancestor(Gtk.Viewport.$gtype) as Gtk.Viewport | null | undefined
    const [ok, bounds] = viewport && card() ? (card() as Gtk.Widget).compute_bounds(viewport) : [false, null]
    return !!(ok && viewport && bounds && bounds.get_y() >= 0 && bounds.get_y() < viewport.get_height())
  }
  for (let i = 0; i < 40 && !isInSight(); i++) await pause(50)
  // It has to stay so: a page that opens settles for a while.
  await pause(400)
  const answer = { title: card()?.title ?? null, isInSight: isInSight(), isOpen: card()?.expanded ?? false }
  close()
  return answer
}

/** Look for `words` with the brush in the hand and go to the first of what is found. Where that leads. */
export async function goToFound(words: string) {
  const { window, parts, goTo, close } = await openAtMap()
  const { data } = parts._projectStore
  if (!data) throw new Error('No game is open')
  const characterIds = (data.entityLibrary ?? []).filter(isCharacterEntity).map(({ id }) => id)
  const index = new GameIndex({ project: data, maps: parts._projectStore.mapDatas(), characterIds })
  const [found] = index.search(words, 1).entries
  const link = found && linkOf(found)
  if (!link) throw new Error(`Nothing found for ${words}`)
  goTo(link)
  const inField = () => {
    const focus = window.get_focus()
    return focus instanceof Gtk.Text ? focus.get_text() : null
  }
  for (let i = 0; i < 30 && found.kind === 'words' && inField() !== found.title; i++) await pause(50)
  await pause(300)
  const view = parts._scene_editor_view
  const answer = {
    view: parts._router.currentView,
    tool: parts._actions.tool.get_state()?.deepUnpack(),
    page: view.showInspector ? view._shownPage : null,
    inField: inField(),
    inDialog: window.get_visible_dialog() !== null,
  }
  window.get_visible_dialog()?.force_close()
  close()
  return answer
}
