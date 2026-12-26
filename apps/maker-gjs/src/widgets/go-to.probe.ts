/** The widget half of `go-to.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { isCharacterEntity } from '@pixelrpg/engine'

import { GameIndex, linkOf } from '../services/find-in-game.model.ts'
import type { CheckupLink } from '../services/game-checkup.model.ts'
import { linkNaming } from '../services/link-row.ts'
import type { LoadedProject } from '../services/project-loader.ts'
import type { ProjectStore } from '../services/project-store.ts'
import type { StatefulWindowActions } from '../actions/stateful-actions.ts'
import { openGame } from './names.probe.ts'

export { hasDisplay } from './display.probe.ts'

interface Parts {
  readonly _projectStore: ProjectStore
  readonly _actions: StatefulWindowActions
  readonly _engineCtl: { ensureForMap(): Promise<void> }
  readonly _router: { readonly currentView: string | null }
  readonly _loadedProject: LoadedProject | null
  readonly _scene_editor_view: {
    showInspector: boolean
    _shownPage: string
    _selectedPlacementId: () => string | null
    readonly _pages: { readonly selected: { readonly _kind_row: Adw.ActionRow } }
    populateFromProject(project: LoadedProject, sceneId: string): Promise<void>
  }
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

/** The words a person reads under the title of `row`: a name with `&` or `<` is not markup. */
function drawnSubtitle(row: Adw.ActionRow): string | null {
  const label = (widget: Gtk.Widget): string | null => {
    if (widget instanceof Gtk.Label && widget.has_css_class('subtitle')) return widget.get_text()
    for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
      const found = label(child)
      if (found !== null) return found
    }
    return null
  }
  return label(row)
}

/** What the page of a sign calls its kind, before and after that got another name in the Library. */
export async function kindAfterRename(name: string) {
  const { parts, close } = await openAtMap()
  const view = parts._scene_editor_view
  const { _projectStore: store } = parts
  const map = store.mapDatas().find(({ id }) => id === 'kokiri-forest')
  if (!parts._loadedProject || !map) throw new Error('No game is open')
  // No engine here to hold a selection.
  view._selectedPlacementId = () => 'p-sign-welcome'
  await view.populateFromProject(parts._loadedProject, map.id)
  const kind = () => view._pages.selected._kind_row.subtitle
  const before = kind()
  const sign = store.findEntity('sign-welcome')
  if (sign) store.upsertEntity({ ...sign, name }, 'game')
  await pause(300)
  const answer = { names: [before, kind()], shown: drawnSubtitle(view._pages.selected._kind_row) }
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
