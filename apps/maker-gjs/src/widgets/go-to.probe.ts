/** The widget half of `go-to.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { type EntityDefinition, isCharacterEntity } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'
import type { SelectedPage } from '@pixelrpg/gjs'

import { GameIndex, linkOf } from '../services/find-in-game.model.ts'
import type { CheckupLink } from '../services/game-checkup.model.ts'
import { linkNaming } from '../services/link-row.ts'
import type { LoadedProject } from '../services/project-loader.ts'
import type { ProjectStore } from '../services/project-store.ts'
import type { StatefulWindowActions } from '../actions/stateful-actions.ts'
import { openGame } from './every-page.probe.ts'

export { hasDisplay } from './display.probe.ts'

interface Parts {
  readonly _projectStore: ProjectStore
  readonly _actions: StatefulWindowActions
  readonly _engineCtl: { ensureForMap(): Promise<void> }
  readonly _router: { readonly currentView: string | null }
  readonly _loadedProject: LoadedProject | null
  readonly _library_view: { inspectorCollapsed: boolean; readonly _detail_header: Adw.HeaderBar }
  readonly _game_view: Gtk.Widget & { inspectorCollapsed: boolean; readonly _content_header: Adw.HeaderBar }
  readonly _find: { _go(link: CheckupLink): void }
  readonly _scene_editor_view: {
    showInspector: boolean
    _shownPage: string
    readonly _mapData: { readonly id: string } | null
    _selectedPlacementId: () => string | null
    readonly _pages: { readonly selected: SelectedPage & { readonly _kind_row: Adw.ActionRow } }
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
  act('open-scene-by-id', 'kitchen')
  act('tool', 'pencil')
  await until(() => parts._scene_editor_view._mapData?.id === 'kitchen')
  const goTo = (link: CheckupLink) => (window as unknown as { goTo(link: CheckupLink): void }).goTo(link)
  return { window, parts, act, goTo, close }
}

/** The maps behind the name of the open map on one map after the other, and what the project has. */
export async function mapsBehindTheName() {
  const { parts, act, close } = await openAtMap()
  const view = parts._scene_editor_view as unknown as {
    readonly _editor: {
      readonly _mapSwitcher: { readonly maps: readonly { id: string }[]; readonly _currentId: string }
    }
  }
  const project = parts._projectStore.data?.maps?.map(({ id }) => id) ?? []
  const seen: { open: string; maps: string[] }[] = []
  for (const id of project.toReversed()) {
    act('open-scene-by-id', id)
    await until(() => view._editor._mapSwitcher._currentId === id)
    const { maps, _currentId: open } = view._editor._mapSwitcher
    seen.push({ open, maps: maps.map((map) => map.id) })
  }
  close()
  return { project, seen }
}

/** Go to the step of the thing `thingId` that names `id`: the title of the card with the focus, and whether one sees it. */
export async function goToStepNaming(thingId: string, id: string) {
  const { window, parts, act, goTo, close } = await openAtMap()
  // As from "Used in", and so low that the card is below what one sees at first.
  window.set_default_size(1280, 420)
  act('mode', 'game')
  act('game-section', 'flags')
  await until(() => parts._game_view.get_mapped())
  goTo(linkNaming({ action: 'win.open-object', target: thingId }, id))
  const card = () => window.get_focus()?.get_ancestor(Adw.ExpanderRow.$gtype) as Adw.ExpanderRow | null | undefined
  const isInSight = () => {
    const viewport = card()?.get_ancestor(Gtk.Viewport.$gtype) as Gtk.Viewport | null | undefined
    const [ok, bounds] = viewport && card() ? (card() as Gtk.Widget).compute_bounds(viewport) : [false, null]
    return !!(ok && viewport && bounds && bounds.get_y() >= 0 && bounds.get_y() < viewport.get_height())
  }
  await until(isInSight)
  // It has to stay so: a page that opens settles for a while.
  await pause(400)
  const answer = { title: card()?.title ?? null, isInSight: isInSight(), isOpen: card()?.expanded ?? false }
  close()
  return answer
}

/** Go to what the game remembers as `id`: the title of the row with the focus, and whether it is open. */
export async function goToRemembered(id: string) {
  const { window, goTo, close } = await openAtMap()
  goTo({ action: 'win.game-section', target: 'flags', row: { kind: 'listed', id } })
  const row = () => window.get_focus()?.get_ancestor(Adw.ExpanderRow.$gtype) as Adw.ExpanderRow | null | undefined
  await until(() => row()?.expanded === true)
  const answer = row()?.title
  close()
  return answer
}

/** The button below `root` that runs `action`, on no hidden page. */
function buttonOf(root: Gtk.Widget, action: string): Gtk.Button | null {
  if (root instanceof Gtk.Button && root.get_action_name() === action) return root
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) {
    const found = child.get_visible() ? buttonOf(child, action) : null
    if (found) return found
  }
  return null
}

/** On a phone, from a map to a thing of the Library with "Find", and back with the button of its header. */
export async function backOnAPhone() {
  const { parts, act, close } = await openAtMap()
  const { _library_view: library, _game_view: game, _find: find } = parts
  library.inspectorCollapsed = true
  game.inspectorCollapsed = true
  act('mode', 'game')
  const view = () => parts._router.currentView
  find._go({ action: 'win.open-object', target: 'garden-sign' })
  await until(() => view() === 'library')
  buttonOf(library._detail_header, 'win.back')?.emit('clicked')
  await until(() => view() !== 'library')
  const canFind = [library._detail_header, game._content_header].map((header) => buttonOf(header, 'win.find') !== null)
  const answer = { back: view(), canFind }
  close()
  return answer
}

/** How far somebody scrolls the page of a thing, in px. */
const DOWN = 120

/** How far down the page of a thing is after somebody scrolled in it and was led to a thing: before and after. */
export async function scrolledAfterGoing(placementId: string) {
  const { window, parts, goTo, close } = await openAtMap()
  window.set_default_size(1280, 420)
  const link: CheckupLink = { action: 'win.focus-placement', target: ['garden', placementId] }
  goTo(link)
  const page = parts._scene_editor_view._pages.selected
  const way = () => (page.get_ancestor(Gtk.Viewport.$gtype) as Gtk.Viewport | null)?.vadjustment
  // Until it is laid out there is nothing to scroll.
  const canScroll = () => (way()?.upper ?? 0) - (way()?.page_size ?? 0) >= DOWN
  await until(() => page.get_mapped() && page.placement?.placementId === placementId && canScroll())
  way()?.set_value(DOWN)
  const before = way()?.value
  goTo(link)
  await until(() => way()?.value === 0)
  const answer = [before, way()?.value]
  close()
  return answer
}

/** Go to `row` of a thing nothing sets off, which has the state "wet": the title of the row around the focus, once it says `words`. */
export async function goToRowOf(row: CheckupLink['row'], words: string) {
  const { window, parts, goTo, close } = await openAtMap()
  const bucket = {
    id: 'bucket',
    name: 'Bucket',
    components: [{ type: 'actions', actions: [{ id: 'splash', type: 'show-text', text: 'Splash!' }] }],
    states: [{ id: 'wet', when: { flag: 'rain' }, components: [] }],
  }
  parts._projectStore.upsertEntity(bucket as unknown as EntityDefinition, 'game')
  goTo({ action: 'win.open-object', target: bucket.id, row })
  const around = () => {
    const focus = window.get_focus()
    return focus instanceof Adw.ActionRow ? focus : focus?.get_ancestor(Adw.ActionRow.$gtype)
  }
  const title = () => (around() as Adw.ActionRow | null | undefined)?.title ?? null
  // A page that opens settles for a while, and may let go of the focus once more.
  await pause(800)
  await until(() => title()?.includes(words) === true)
  const answer = title()
  close()
  return answer
}

/** Go to the words of somebody who has none: the title of the row with the focus, once it is `wanted`. */
export async function goToEmptyWords(wanted: string): Promise<string | null> {
  const { window, parts, goTo, close } = await openAtMap()
  const components = [
    { type: 'dialogue', lines: [''] },
    { type: 'trigger', on: 'action-button' },
  ]
  parts._projectStore.upsertEntity({ id: 'ann', name: 'Ann', components } as unknown as EntityDefinition, 'game')
  goTo({ action: 'win.open-object', target: 'ann', row: { kind: 'words' } })
  // As above.
  await pause(800)
  const title = () =>
    (window.get_focus()?.get_ancestor(Adw.PreferencesRow.$gtype) as Adw.PreferencesRow | null | undefined)?.title ??
    null
  await until(() => title() === wanted)
  const answer = title()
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
  const map = store.mapDatas().find(({ id }) => id === 'garden')
  if (!parts._loadedProject || !map) throw new Error('No game is open')
  // No engine here to hold a selection.
  view._selectedPlacementId = () => 'p-sign'
  await view.populateFromProject(parts._loadedProject, map.id)
  const kind = () => view._pages.selected._kind_row.subtitle
  const before = kind()
  const sign = store.findEntity('garden-sign')
  if (sign) store.upsertEntity({ ...sign, name }, 'game')
  await until(() => kind() === name)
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
  const view = parts._scene_editor_view
  const isThere = () => (found.kind === 'words' ? inField() === found.title : view._pages.selected.get_mapped())
  await until(isThere)
  // It has to stay so, and where no words were looked for the cursor goes into no field: a late one would come by now.
  await pause(300)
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
