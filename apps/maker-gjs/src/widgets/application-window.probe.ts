/**
 * The widget half of `application-window.probe.spec.ts`, loaded lazily so no
 * other bundle sees `gi://`.
 */

import '@gjsify/dom-elements/register'
import '@gjsify/webrtc/register'

import Adw from '@girs/adw-1'
import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import Pango from '@girs/pango-1.0'
import { AddAnimationDialog, Engine, MapPreview, type MapSelectionBar, type SceneEditor } from '@pixelrpg/gjs'

import { KeptPlaceFile } from '../services/kept-place.ts'
import { loadProjectAsAtlas } from '../services/project-loader.ts'
import { scaffoldProjectFrom } from '../services/project-scaffold.ts'
import applicationStyle from '../application.css'
import { TEMPLATES_ROOT } from '../services/templates.ts'
import type Gdk from '@girs/gdk-4.0'
import { type EntityDefinition, RETURN_MS, type TileStamp } from '@pixelrpg/engine'
import { DoorsOfGame } from '../services/doors-of-game.ts'
import type { RunGuest } from '../services/run-guest.ts'
import type { SessionCoordinatorContext } from '../services/session-coordinator.ts'
import type { MapBrushes } from './scene-editor/map-brushes.ts'
import { PlayerOptionsService } from '../services/player-options.service.ts'
import { CoachMarksService } from '../services/coach-marks.service.ts'
import { CollabIdentityService } from '../services/collab-identity.service.ts'
import { EditorDefaultsService } from '../services/editor-defaults.service.ts'
import { UiTierService } from '../services/ui-tier.service.ts'
import type { GameView } from './game-view.ts'
import type { GuestView } from './guest-view.ts'
import type { WelcomeView } from './welcome-view.ts'
import type { LibraryView } from './library-view.ts'
import type { RecentProjectsDialog } from './recent-projects-dialog.ts'
// The barrel: it registers every type the window's template names.
import { ApplicationWindow } from './index.ts'
import { shortcut } from './window-shortcuts.probe.ts'
import { threeWindowButtons } from './desktop.probe.ts'
import { presentStartMapDialog } from './game/game-dialogs.ts'
import { presentDoorTargetDialog } from './scene-editor/door-target-dialog.ts'
import { type NewMapRequest, presentNewMapDialog, selectOnFirstTap } from './world/map-dialogs.ts'

export { hasDisplay } from './display.probe.ts'
export { mapDeleteBody } from './world/map-dialogs.ts'

function settle(): void {
  const context = GLib.MainContext.default()
  for (let i = 0; i < 200 && context.iteration(false); i++);
}

// Every window starts the welcome page's live maps. Nothing here looks at them or waits for them, so
// they pile up, and the first spec that waits for a load of its own pays for all of them (5 s and more).
MapPreview.prototype.loadProject = async () => {}

/** The window's private parts the callbacks under test hang on. */
interface Internals {
  _scene_editor_view: { emit(signal: 'layer-deleted' | 'zone-deleted', name: string): void }
  _toasts: { _liveToasts: Set<Adw.Toast>; _undoToasts: { refresh(): void } }
  _winActions: Gio.SimpleActionGroup
  _scenes: object
  _projectStore: object
  _engineCtl: object
  _mapPersistCtl: { markEdited(mapId: string): void }
  _uiTier: UiTierService
  _session: { ctx: { showNotice(message: string): void }; goodbye(): Promise<void> }
  _revealFullView(): void
  _mapLists: {
    _timer: number
    ready: Promise<void>
    mapEdited(): void
    _drop(mapId: string, friend: string | null): void
  }
  _router: { currentView: string | null; setView(name: string): void }
  _closeQuestion: Adw.AlertDialog | null
}

/** The one thing the window needs of the app beyond `Adw.Application`, without the real one's startup. */
const ProbeApplication = GObject.registerClass(
  {
    GTypeName: 'PixelRpgProbeApplication',
    Signals: { 'pixelrpg-intent': { param_types: [GObject.TYPE_STRING, GObject.TYPE_STRING] } },
  },
  class extends Adw.Application {},
)

let application: Adw.Application | null = null

export function openWindow() {
  if (!application) {
    application = new ProbeApplication({
      applicationId: 'org.pixelrpg.maker.Probe',
      flags: Gio.ApplicationFlags.NON_UNIQUE,
    })
    application.register(null)
  }
  const window = new ApplicationWindow(
    application,
    new UiTierService(),
    new EditorDefaultsService(),
    new CollabIdentityService(),
    new CoachMarksService(),
    undefined,
    new PlayerOptionsService(),
  )
  const internals = window as unknown as Internals
  const ran: string[] = []
  const record = (name: string) => {
    const action = internals._winActions.lookup_action(name) as Gio.SimpleAction
    action.connect('activate', (_action, parameter) =>
      ran.push(parameter ? `${name} ${parameter.get_string()[0]}` : name),
    )
    return action
  }
  return { window, internals, ran, record }
}

/** An open map with an undo stack of which only the newest step matters. */
function standInMap(internals: Internals, newest: { step: object }): void {
  const excalibur = {
    nextStep: () => newest.step,
    finishStroke: () => {},
    getPendingWay: () => null,
    canUndo: () => true,
    canRedo: () => false,
  }
  Object.defineProperty(internals._engineCtl, 'engine', { configurable: true, get: () => ({ excalibur }) })
  // Only the map one sees has something to undo.
  Object.defineProperty(internals._router, 'currentView', { configurable: true, value: 'map' })
}

/** What "Goes to" says about the map of a new door, before and after that door leads somewhere. */
export async function doorCounts(): Promise<(string | undefined)[]> {
  const project = await loadProjectAsAtlas(`${TEMPLATES_ROOT}/blank-starter/game-project.json`)
  const doors = new DoorsOfGame(() => project.resource)
  const said = () => doors.targets(false)[0].subtitle
  const [map] = [...project.resource.maps.values()].map(({ mapData }) => mapData)
  const door = { type: 'teleport', targetMapId: '', targetTileX: 1, targetTileY: 1 }
  project.resource.data?.entityLibrary?.push({ id: 'way', name: 'Way', components: [door] })
  map?.objectPlacements?.push({ id: 'p', defId: 'way', layerId: map.layers[0].id, tileX: 1, tileY: 1 })
  const before = said()
  door.targetMapId = map?.id ?? ''
  return [before, said()]
}

/** What the window has said by the time a step in an open dialog switched a part of the game on. */
export function saidInDialog(): string[] {
  const { window, internals } = openWindow()
  const parts = internals as unknown as {
    _projectStore: { setGameSystemEnabled(id: string, on: boolean): void }
    _systems: { use(id: string): void }
  }
  Object.defineProperty(parts._projectStore, 'data', { value: { gameSystems: {} } })
  parts._projectStore.setGameSystemEnabled = () => {}
  window.present()
  settle()
  const dialog = new Adw.Dialog({ child: new Gtk.Label({ label: 'A scene' }) })
  dialog.present(window)
  settle()
  parts._systems.use('atmosphere')
  const said = [...internals._toasts._liveToasts].map((toast) => (toast.get_custom_title() as Gtk.Label).get_label())
  dialog.force_close()
  window.destroy()
  return said
}

/** Take a thing in the hand, rub over another, and leave the map; the messages before and after. */
export function messagesOfLeftMap(): [number, number] {
  const { window, internals } = openWindow()
  const parts = internals as unknown as {
    _scene_editor_view: { things: { nameOf(id: string): string | null } }
    _offerToDelete(id: string): void
    _hand: { sayTapTheMap(): void }
  }
  parts._scene_editor_view.things.nameOf = () => 'Tree'
  internals._router.setView('map')
  parts._offerToDelete('tree')
  parts._hand.sayTapTheMap()
  const live = internals._toasts._liveToasts
  const before = live.size
  internals._router.setView('world')
  const after = live.size
  window.destroy()
  return [before, after]
}

/** Delete the map the person is on, or another one; report the page they land on and what they read. */
export function deletedMap(which: 'here' | 'elsewhere', byPeer: boolean): { page: string | null; text: string | null } {
  const { window, internals } = openWindow()
  const scenes = internals._scenes as { setScenes(scenes: object[]): void; _currentSceneId: string }
  scenes.setScenes([
    { id: 'cave', name: 'Cave 100 %s' },
    { id: 'room', name: 'Room' },
  ])
  internals._router.setView('map')
  scenes._currentSceneId = 'cave'
  internals._mapLists._drop(which === 'here' ? 'cave' : 'room', byPeer ? 'Somebody' : null)
  const label = [...internals._toasts._liveToasts].at(-1)?.get_custom_title() as Gtk.Label | null | undefined
  const answer = { page: internals._router.currentView, text: label?.get_label() ?? null }
  window.destroy()
  return answer
}

/** Close the window when something is unsaved, then choose "Close anyway"; report the goodbyes after each. */
export async function refusedClose(): Promise<{ refused: number; closed: number }> {
  const { window, internals } = openWindow()
  let goodbyes = 0
  internals._session.goodbye = async () => void goodbyes++
  Object.defineProperty(internals._projectStore, 'unsaved', { value: { kind: 'project-save-failed' } })
  window.present()
  settle()
  window.close()
  settle()
  const refused = goodbyes
  internals._closeQuestion?.emit('response', 'leave')
  await until(() => goodbyes > refused)
  return { refused, closed: goodbyes }
}

/** What a window hears of links and of the person's name before and after it closed; `way`: by the person, or by the app. */
export function heardAfterClosing(way: 'close' | 'destroy'): string[] {
  const { window, internals } = openWindow()
  window.present()
  settle()
  const heard: string[] = []
  const session = internals._session as unknown as { presentJoin(room: string): void; refreshLocalIdentity(): void }
  session.presentJoin = (room) => void heard.push(room)
  session.refreshLocalIdentity = () => void heard.push('name')
  const { _collabIdentity: person } = internals as unknown as { _collabIdentity: CollabIdentityService }
  const link = (room: string) =>
    GObject.signal_emit_by_name(application as Adw.Application, 'pixelrpg-intent', 'join', room)
  link('before')
  person.notify('display-name')
  window[way]()
  link('after')
  person.notify('display-name')
  return heard
}

/** Close the window while the World page waits for its refresh; report the timer before and after. */
export function atlasTimerAfterClosing(): { waiting: boolean; left: number } {
  const { window, internals } = openWindow()
  window.present()
  settle()
  internals._router.setView('world')
  internals._mapLists.mapEdited()
  const waiting = internals._mapLists._timer !== 0
  window.destroy()
  return { waiting, left: internals._mapLists._timer }
}

/** How often what had the focus when the window became narrow is disposed while the window closes. */
export async function focusDisposedOnClosing(way: 'close' | 'destroy'): Promise<number> {
  const { window } = openWindow()
  await showWide(window, 1000)
  window.child_focus(Gtk.DirectionType.TAB_FORWARD)
  const focus = window.get_focus()
  await showWide(window, 500)
  let disposed = 0
  focus?.connect('destroy', () => disposed++)
  window[way]()
  return disposed
}

/** `window` on the screen, `width` wide. */
async function showWide(window: ApplicationWindow, width: number): Promise<void> {
  window.set_default_size(width, 800)
  window.present()
  // A screen that is still opening the window does not hear it. Another height asks once more.
  let asked = 0
  const isWide = () => {
    if (window.get_width() === width) return true
    window.set_default_size(width, 800 + (++asked % 2))
    return false
  }
  if (!(await until(isWide))) throw new Error(`The window is not ${width} px wide`)
  settle()
}

/** The least width the header of a phone's World page can have. */
export function phoneWorldHeader(): number {
  // Window buttons take their width from the session: a phone has the one, a bare container three.
  Gtk.Settings.get_default()?.set_property('gtk-decoration-layout', ':close')
  const { window } = openWindow()
  const world = (window as unknown as { _atlas_view: { compact: boolean; _content_header: Adw.HeaderBar } })._atlas_view
  world.compact = true
  const [least] = world._content_header.measure(Gtk.Orientation.HORIZONTAL, -1)
  window.destroy()
  Gtk.Settings.get_default()?.reset_property('gtk-decoration-layout')
  return least
}

/** Delete a layer and press Undo in the toast that answers; report what ran. */
export function undoFromToast({ later }: { later: boolean }): string[] {
  const { window, internals, ran, record } = openWindow()
  // The window hears its views only while it is mapped.
  window.present()
  settle()
  // No map is open, so there is no history to enable it.
  record('undo').set_enabled(true)
  const newest = { step: {} }
  standInMap(internals, newest)
  internals._scene_editor_view.emit('layer-deleted', 'Ground')
  const [toast] = internals._toasts._liveToasts
  if (later) newest.step = {}
  toast?.emit('button-clicked')
  Object.defineProperty(internals._engineCtl, 'engine', { value: null })
  window.destroy()
  return ran
}

/** What the buttons and keys for Undo and Redo ask of the map: their own way, not that of the assistant. */
export function stepsByHand(): string[] {
  const { window, internals } = openWindow()
  const asked: string[] = []
  const excalibur = {
    nextStep: () => ({}),
    finishStroke: () => {},
    getPendingWay: () => null,
    stepByHand: (direction: string) => {
      asked.push(direction)
      return null
    },
  }
  const { undo, redo } = Engine.prototype
  const engine = { excalibur, _excalibur: excalibur, undo, redo }
  Object.defineProperty(internals._engineCtl, 'engine', { configurable: true, value: engine })
  for (const name of ['undo', 'redo']) {
    // No map is open, so there is no history to enable it.
    ;(internals._winActions.lookup_action(name) as Gio.SimpleAction).set_enabled(true)
    window.activateAction('win', name)
  }
  Object.defineProperty(internals._engineCtl, 'engine', { value: null })
  window.destroy()
  return asked
}

/** Resize the open map and take the step back; which messages are still there after each. */
export function sizeToastAfterUndo(): number[] {
  const { window, internals } = openWindow()
  window.present()
  settle()
  const parts = internals as unknown as {
    _offerStepBack(message: string): void
    _engineCtl: { _events: { emit(event: 'undo-changed', state: { canUndo: boolean; canRedo: boolean }): void } }
  }
  const newest = { step: {} }
  standInMap(internals, newest)
  parts._offerStepBack('The map now has 22 × 14 tiles')
  const offered = internals._toasts._liveToasts.size
  newest.step = {}
  parts._engineCtl._events.emit('undo-changed', { canUndo: true, canRedo: false })
  const left = internals._toasts._liveToasts.size
  Object.defineProperty(internals._engineCtl, 'engine', { value: null })
  window.destroy()
  return [offered, left]
}

/** Delete the selected thing and press Undo in the toast that answers; report its words and what ran. */
export function deletedThing(): { title: string | null; ran: string[] } {
  const { window, internals, ran, record } = openWindow()
  window.present()
  settle()
  record('undo').set_enabled(true)
  const newest = { step: {} }
  standInMap(internals, newest)
  const view = internals._scene_editor_view as unknown as { deleteSelectedPlacement(): void; things: object }
  const excalibur = { getSelectedPlacements: () => ['p1'], removeObject: () => true }
  Object.defineProperty(view, '_engine', { configurable: true, value: { excalibur } })
  Object.defineProperty(view.things, 'definition', { value: () => ({ name: 'Chest' }) })
  view.deleteSelectedPlacement()
  const [toast] = internals._toasts._liveToasts
  const title = toast?.get_title() ?? null
  toast?.emit('button-clicked')
  Object.defineProperty(view, '_engine', { value: null })
  Object.defineProperty(internals._engineCtl, 'engine', { value: null })
  window.destroy()
  return { title, ran }
}

/** What the panel shows after the app itself selected a thing, as it does when a run ends. */
export function shownWithoutTap(): string | null {
  const { window, internals } = openWindow()
  const view = internals._scene_editor_view as unknown as {
    _mapData: object
    _pages: { selected: { placement: { definition: { name: string } } | null } }
    followSelection(): void
  }
  const chest = { id: 'p1', layerId: 'ground', tileX: 1, tileY: 1, inline: { id: 'c', name: 'Chest', components: [] } }
  view._mapData = { objectPlacements: [chest] }
  Object.defineProperty(view, '_engine', {
    configurable: true,
    value: { excalibur: { getSelectedPlacements: () => ['p1'], previewWalk: () => {} } },
  })
  view.followSelection()
  const shown = view._pages.selected.placement?.definition.name ?? null
  Object.defineProperty(view, '_engine', { value: null })
  window.destroy()
  return shown
}

/** Undo the delete of a person, or of two, while `view` is open: who is shown then, or what is said. */
export function backAgain(view: 'library' | 'world', count = 1): { shown: string[]; said: string[] } {
  const { window, internals } = openWindow()
  window.present()
  settle()
  const shown: string[] = []
  const parts = window as unknown as {
    things: { reportEntitiesDeleted(gone: readonly object[], offer: { undo(): void; left(): unknown }): void }
    ways: { toEntity(id: string): void }
  }
  parts.ways.toEntity = (id) => void shown.push(id)
  internals._router.setView(view)
  const gone = ['person', 'other'].slice(0, count).map((id) => ({ entity: { id, name: 'Mia' }, wasPlayer: false }))
  parts.things.reportEntitiesDeleted(gone, { undo: () => {}, left: () => 1 })
  const [toast] = internals._toasts._liveToasts
  toast?.emit('button-clicked')
  const said = [...internals._toasts._liveToasts].filter((one) => one !== toast).map((one) => one.get_title() ?? '')
  window.destroy()
  return { shown, said }
}

/** Pick a tile on the Brush page and a swatch in the phone strip with `tool` armed; report the tool afterwards. */
export function toolAfterTilePick(tool: string, from: 'sheet' | 'strip'): string {
  const { window, internals } = openWindow()
  // Not `record`: a listener on 'activate' keeps a stateful action from changing.
  const action = internals._winActions.lookup_action('set-tool') as Gio.SimpleAction
  action.set_enabled(true)
  action.change_state(GLib.Variant.new_string(tool))
  const view = (window as unknown as { _scene_editor_view: unknown })._scene_editor_view as {
    _pages: { brush: { emit(signal: 'tile-selected', id: number): void } }
    _editor: { recentTiles: { emit(signal: 'brush-selected', key: string): void } }
  }
  if (from === 'sheet') view._pages.brush.emit('tile-selected', 3)
  else view._editor.recentTiles.emit('brush-selected', 'tile:3')
  const after = action.get_state()?.get_string()[0] ?? ''
  window.destroy()
  return after
}

/** A toast on a phone's World page: the height it takes, and the tabs it has to stay above. */
export function toastOverTabs(): {
  toast: number
  tabs: number
  onDetail: boolean[]
  onGame: boolean
  onTheMap: boolean
} {
  const { window, internals } = openWindow()
  const parts = window as unknown as {
    _view_switcher_bar: Adw.ViewSwitcherBar
    _root_stack: Gtk.Stack
    _toast_overlay: Adw.ToastOverlay
    _toasts: { showToast(message: string): Adw.Toast }
    _shell_stack: Adw.ViewStack
    _library_view: { navigation: Adw.NavigationSplitView }
  }
  window.set_default_size(360, 640)
  window.present()
  settle()
  parts._root_stack.set_visible_child_name('shell')
  parts._view_switcher_bar.reveal = true
  parts._toasts.showToast('Saved')
  settle()
  const find = (widget: Gtk.Widget): Gtk.Widget | null => {
    if (widget.get_css_name() === 'toast') return widget
    for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
      const hit = find(child)
      if (hit) return hit
    }
    return null
  }
  const height = (widget: Gtk.Widget | null) => widget?.measure(Gtk.Orientation.VERTICAL, -1)[1] ?? 0
  const toast = height(find(parts._toast_overlay))
  const tabs = height(parts._view_switcher_bar)
  parts._shell_stack.set_visible_child_name('library')
  const onDetail = [true, false].map((isPushed) => {
    parts._library_view.navigation.collapsed = true
    parts._library_view.navigation.set_show_content(isPushed)
    return parts._toast_overlay.has_css_class('at-page-end')
  })
  parts._shell_stack.set_visible_child_name('game')
  const onGame = parts._toast_overlay.has_css_class('at-page-end')
  parts._root_stack.set_visible_child_name('map')
  const onTheMap = parts._toast_overlay.has_css_class('above-tabs')
  for (const live of [...internals._toasts._liveToasts]) live.dismiss()
  window.destroy()
  return { toast, tabs, onDetail, onGame, onTheMap }
}

/** Whether the menu of the game is on the World page itself when a phone has the maps in a closed drawer. */
export function worldMenuInSight(): boolean {
  const { window } = openWindow()
  const { _atlas_view: world } = window as unknown as {
    _atlas_view: {
      compact: boolean
      inspectorCollapsed: boolean
      _shell_header: { projectMenu: Gtk.Widget }
      _split: Adw.OverlaySplitView
    }
  }
  world.compact = true
  world.inspectorCollapsed = true
  const inSight = world._shell_header.projectMenu.is_ancestor(world._split.get_content() as Gtk.Widget)
  window.destroy()
  return inSight
}

/** The buttons of the World page a message lies on, in a window this wide, with a map picked. */
export function coveredInWorld(width: number, height: number): string[] {
  const { window } = openWindow()
  const parts = window as unknown as {
    _view_switcher_bar: Adw.ViewSwitcherBar
    _root_stack: Gtk.Stack
    _toast_overlay: Adw.ToastOverlay
    _atlas_view: { compact: boolean; _preview_zoom: Gtk.Widget; mapBar: MapSelectionBar }
  }
  const display = window.get_display()
  const style = new Gtk.CssProvider()
  style.load_from_string(applicationStyle)
  Gtk.StyleContext.add_provider_for_display(display, style, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION)
  const settings = Gtk.Settings.get_default()
  const animated = settings?.gtk_enable_animations ?? true
  if (settings) settings.gtk_enable_animations = false
  window.set_default_size(width, height)
  parts._root_stack.set_visible_child_name('shell')
  const isPhone = width < 500
  parts._view_switcher_bar.reveal = isPhone
  parts._atlas_view.compact = isPhone
  parts._atlas_view.mapBar.setMap('Willow village', { cols: 20, rows: 14, doors: 1, doorsNowhere: 0, things: 3 })
  window.present()
  // Straight to the overlay: the window's own way waits for a second frame.
  parts._toast_overlay.add_toast(new Adw.Toast({ title: 'A message with a button', buttonLabel: 'Undo', timeout: 0 }))
  parts._view_switcher_bar.reveal = isPhone
  parts._atlas_view.compact = isPhone
  const find = (widget: Gtk.Widget, wanted: (widget: Gtk.Widget) => boolean): Gtk.Widget | null => {
    if (wanted(widget)) return widget
    for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
      const hit = find(child, wanted)
      if (hit) return hit
    }
    return null
  }
  const box = (widget: Gtk.Widget) => {
    const [, rect] = widget.compute_bounds(parts._toast_overlay)
    const [x, y] = [rect.get_x(), rect.get_y()]
    return { x, y, right: x + rect.get_width(), bottom: y + rect.get_height() }
  }
  const message = () => find(parts._toast_overlay, (widget) => widget.get_css_name() === 'toast')
  const until = Date.now() + 5000
  while (!message()?.get_height() && Date.now() < until) {
    settle()
    GLib.usleep(5000)
  }
  const shown = message()
  const doing = (action: string) =>
    find(
      parts._toast_overlay,
      (widget) => widget instanceof Gtk.Button && widget.get_mapped() && widget.get_action_name() === action,
    )
  const [newMap, play] = [doing('win.new-map'), doing('win.play-from-start')]
  if (!shown || !newMap || !play || shown.get_height() === 0) throw new Error('no message on screen')
  const toast = box(shown)
  const { _preview_zoom: zoom, mapBar } = parts._atlas_view
  const covered = Object.entries({ zoom, newMap, play, mapBar, tabs: parts._view_switcher_bar })
    .filter(([, widget]) => {
      if (!widget.get_mapped() || widget.get_height() === 0) return false
      const other = box(widget)
      return toast.x < other.right && other.x < toast.right && toast.y < other.bottom && other.y < toast.bottom
    })
    .map(([name]) => name)
  window.destroy()
  Gtk.StyleContext.remove_provider_for_display(display, style)
  if (settings) settings.gtk_enable_animations = animated
  return covered
}

/** On a phone: what the World page keeps free above the bar of the picked map, and altogether without one. */
export function freeAboveMapBar(): [number, number] {
  const { window } = openWindow()
  const { _atlas_view: world, _root_stack: root } = window as unknown as {
    _root_stack: Gtk.Stack
    _atlas_view: {
      compact: boolean
      mapBar: MapSelectionBar
      _scenes: { id: string }[]
      _atlas: { _bottomReserve: number; _deselect(): void }
      focusScene(id: string): void
    }
  }
  window.set_default_size(360, 640)
  root.set_visible_child_name('shell')
  window.present()
  world.compact = true
  world.focusScene(world._scenes[0].id)
  const { mapBar, _atlas: atlas } = world
  const until = Date.now() + 5000
  while (!mapBar.get_height() && Date.now() < until) {
    settle()
    GLib.usleep(5000)
  }
  const above = atlas._bottomReserve - mapBar.get_height() - mapBar.get_margin_bottom()
  atlas._deselect()
  const without = atlas._bottomReserve
  window.destroy()
  return [above, without]
}

/** Open the sheet over the map while the tips run; report what they are told. */
export function tipsUnderSheet(): boolean[] {
  const { window } = openWindow()
  const view = (window as unknown as { _scene_editor_view: unknown })._scene_editor_view as {
    tips: { _marks: { hold(held: boolean): void; visibleId: null } }
    _editor: SceneEditor
  }
  const told: boolean[] = []
  view.tips._marks = { hold: (held) => told.push(held), visibleId: null }
  let open = true
  Object.defineProperty(view._editor, 'sheetOpen', { configurable: true, get: () => open })
  view._editor.emit('detent-changed', 'half')
  open = false
  view._editor.emit('detent-changed', 'peek')
  window.destroy()
  return told
}

/** Begin a run while the tips are up, and end it; report what they are told. */
export function tipsInRun(): boolean[] {
  const { window } = openWindow()
  const view = (window as unknown as { _scene_editor_view: unknown })._scene_editor_view as {
    tips: { _marks: object }
    setPlaying(playing: boolean): void
  }
  const told: boolean[] = []
  view.tips._marks = { hold: (held: boolean) => told.push(held), visibleId: null }
  view.setPlaying(true)
  view.setPlaying(false)
  window.destroy()
  return told.filter((held, i) => held !== told[i - 1])
}

/** What the chrome of the map shows of a run, and of the tools. */
interface RunChrome {
  tools: boolean
  thingTool: boolean
  frame: boolean
  stop: boolean
  stopForAll: boolean
  /** The "⋯" menu has "Stop the game for everyone". */
  menuStopsForAll: boolean
  restart: boolean
  fabPlays: boolean
  hold: boolean
}

/** Every action the entries of a menu are bound to, those of its sections too. */
function actionsOf(model: Gio.MenuModel | null, found: string[] = []): string[] {
  for (let i = 0; model && i < model.get_n_items(); i++) {
    const action = model.get_item_attribute_value(i, 'action', null)?.get_string()[0]
    if (action) found.push(action)
    actionsOf(model.get_item_link(i, 'section'), found)
  }
  return found
}

/**
 * A run is on, the person here takes the tools into it while friends play on, plays
 * again, builds once more, the friends leave, and the run ends. Reports the chrome after each.
 */
export function chromeWhileBuildingInARun(layout: 'wide' | 'phone'): Record<string, RunChrome> {
  const { window } = openWindow()
  const view = (window as unknown as { _scene_editor_view: unknown })._scene_editor_view as {
    setPlaying(playing: boolean): void
    setBuilding(who: 'alone' | 'with-friends' | null, isRunOn: boolean): void
    _editor: SceneEditor
  }
  const editor = view._editor as unknown as {
    setLayout(layout: 'wide' | 'phone'): void
    _editing_handle: Gtk.Widget
    _run_frame: Gtk.Widget
    _stop_button: Gtk.Widget
    _stop_for_all_button: Gtk.Button
    _overflow_button: Gtk.MenuButton
    _restart_button: Gtk.Widget
    _floating_play: { playing: boolean; _hold_bar: Gtk.Widget }
    _toolGroup: { _group: Adw.ToggleGroup; phone: boolean }
  }
  editor.setLayout(layout)
  // The four tools of a phone have none for things; the six of a wide bar do.
  editor._toolGroup.phone = false
  const look = (): RunChrome => ({
    tools: editor._editing_handle.get_visible(),
    thingTool: editor._toolGroup._group.get_toggle_by_name('object')?.get_enabled() ?? false,
    frame: editor._run_frame.get_visible(),
    stop: editor._stop_button.get_visible(),
    stopForAll:
      editor._stop_for_all_button.get_visible() && editor._stop_for_all_button.get_action_name() === 'win.stop-for-all',
    menuStopsForAll: actionsOf(editor._overflow_button.get_menu_model()).includes('win.stop-for-all'),
    restart: editor._restart_button.get_visible(),
    fabPlays: editor._floating_play.playing,
    hold: editor._floating_play._hold_bar.get_visible(),
  })
  view.setPlaying(true)
  const played = look()
  view.setBuilding('with-friends', true)
  const built = look()
  view.setBuilding(null, true)
  const playedAgain = look()
  view.setBuilding('with-friends', true)
  view.setBuilding('alone', true)
  const builtAlone = look()
  // The run ends while they build: the tools stay, what said that a run is on goes.
  view.setBuilding(null, false)
  view.setPlaying(false)
  const ended = look()
  window.destroy()
  return { played, built, playedAgain, builtAlone, ended }
}

/** Open a dialog over the map while the tips run, and close it; report what they are told. */
export function tipsUnderDialog(): boolean[] {
  const { window } = openWindow()
  const view = (window as unknown as { _scene_editor_view: { tips: { _marks: object } } })._scene_editor_view
  window.present()
  settle()
  const told: boolean[] = []
  view.tips._marks = { hold: (held: boolean) => told.push(held), visibleId: null }
  const dialog = new Adw.Dialog({ child: new Gtk.Label({ label: 'Together' }) })
  dialog.present(window)
  settle()
  dialog.force_close()
  settle()
  window.destroy()
  return [...new Set(told)]
}

/** On which side of its target each first tip stands, on a phone and on a desktop. */
export function tipSides(): Record<'phone' | 'wide', Gtk.PositionType[]> {
  const { window, internals } = openWindow()
  const view = internals._scene_editor_view as unknown as {
    _editor: object
    tips: { _marksFor(store: object): { _steps: { position(): Gtk.PositionType }[] } }
  }
  const { _steps } = view.tips._marksFor({ isSeen: () => true, markSeen: () => {}, markUnseen: () => {} })
  const sides = (layout: string) => {
    Object.defineProperty(view._editor, 'layout', { configurable: true, get: () => layout })
    return _steps.map((step) => step.position())
  }
  const result = { phone: sides('phone'), wide: sides('wide') }
  window.destroy()
  return result
}

/** The parts of the scene view that hold the brush, over an engine that only remembers it. */
interface BrushParts {
  _engine: object | null
  brushes: MapBrushes
  _activeTool: string
  _editor: { brushLabel: string; brushBadge: { tilePaintable: object | null } }
  populateFromProject(project: object, sceneId: string): Promise<void>
  loadTileset(project: object, id: string, references?: readonly object[]): Promise<void>
}

/** Take a piece of the map, open another map, tap the tileset, pick the piece from the strip again. */
export async function pieceInHand() {
  const { window, internals } = openWindow()
  const view = internals._scene_editor_view as unknown as BrushParts
  let hand: TileStamp | null = null
  Object.defineProperty(view, '_engine', {
    configurable: true,
    value: {
      excalibur: {
        getActiveTile: () => hand?.spriteIds[0] ?? null,
        getActiveStamp: () => hand,
        getBrushStops: () => null,
        getActiveTerrain: () => null,
        getActiveLayer: () => null,
        getSelectedPlacements: () => [],
      },
      getActiveZone: () => null,
      setActiveTile: (tile: number) => (hand = { columns: 1, rows: 1, spriteIds: [tile] }),
      // The engine reads the ids of a piece anew for every map.
      setActiveStamp: (stamp: TileStamp) => (hand = { ...stamp, spriteIds: [...stamp.spriteIds] }),
      setActiveTerrain: () => {},
      setActiveLayer: () => {},
    },
  })
  const saved: string[][] = []
  view.brushes.hand.memory = { load: () => [], save: (_path, _set, keys) => void saved.push([...keys]) }
  const project = await loadProjectAsAtlas(`${TEMPLATES_ROOT}/blank-starter/game-project.json`)
  await view.populateFromProject(project, 'blank-scene')
  const tile = { spriteSetId: 'roguelike', spriteId: 5 }
  const piece = {
    mapId: 'blank-scene',
    layers: [{ layerId: 'l', plane: 'ground' as const, level: 0, cells: [[tile]] }],
  }
  view._activeTool = 'pencil'
  view.brushes.adoptPiece({ columns: 1, rows: 1, spriteIds: [6], piece })
  const deadline = Date.now() + 5000
  while (!view._editor.brushBadge.tilePaintable && Date.now() < deadline) await new Promise((r) => setTimeout(r, 20))
  const strip = () => ({ hand: view.brushes.brushKey, strip: view.brushes.hand.recent.slice(0, 2) })
  const taken = {
    ...strip(),
    label: view._editor.brushLabel,
    picture: (view._editor.brushBadge.tilePaintable as Gdk.Paintable).get_intrinsic_height(),
  }
  hand = null
  await view.populateFromProject(project, 'blank-scene')
  const otherMap = strip()
  await view.loadTileset(project, 'roguelike')
  const tileset = strip()
  const phone = internals._scene_editor_view as unknown as {
    _editor: { recentTiles: { emit(signal: 'brush-selected', key: string): void } }
  }
  phone._editor.recentTiles.emit('brush-selected', 'piece:1')
  const again = strip()
  Object.defineProperty(view, '_engine', { value: null })
  window.destroy()
  return { taken, otherMap, tileset, again, saved: saved.flat().some((key) => key.startsWith('piece:')) }
}

const SHEET_COLUMNS = 57

/** Open a map, take a brush, open the map again; report the brush in hand and the strip each time. */
export async function brushAfterReopening() {
  const { window, internals } = openWindow()
  const view = internals._scene_editor_view as unknown as {
    _engine: object | null
    brushes: MapBrushes
    populateFromProject(project: object, sceneId: string): Promise<void>
    _pages: { brush: { emit(signal: string, value: unknown): void; _sheet: { _selectedSpan: object | null } } }
    _editor: { recentTiles: { emit(signal: 'brush-selected', key: string): void } }
  }
  let hand: { tile: number | null; terrain: object | null; stamp?: TileStamp } = { tile: null, terrain: null }
  const excalibur = {
    getActiveTile: () => hand.tile,
    getActiveStamp: () => hand.stamp ?? null,
    getBrushStops: () => null,
    getActiveTerrain: () => hand.terrain,
    getActiveLayer: () => null,
    getSelectedPlacements: () => [],
  }
  Object.defineProperty(view, '_engine', {
    configurable: true,
    value: {
      excalibur,
      getActiveZone: () => null,
      setActiveTile: (tile: number) => (hand = { tile, terrain: null }),
      setActiveStamp: (stamp: TileStamp) => (hand = { tile: stamp.spriteIds[0], terrain: null, stamp }),
      setActiveTerrain: (terrain: object | null) => (hand = { tile: null, terrain }),
      setActiveLayer: () => {},
    },
  })
  const kept = new Map<string, readonly string[]>()
  view.brushes.hand.memory = {
    load: (path, set) => [...(kept.get(`${path} ${set}`) ?? [])],
    save: (path, set, keys) => void kept.set(`${path} ${set}`, keys),
  }
  const project = await loadProjectAsAtlas(`${TEMPLATES_ROOT}/blank-starter/game-project.json`)
  const reopen = async () => {
    // Another map has its own session: nothing is in hand there.
    hand = { tile: null, terrain: null }
    await view.populateFromProject(project, 'blank-scene')
    return { hand: view.brushes.brushKey, strip: view.brushes.hand.recent.slice(0, 3) }
  }
  const first = await reopen()
  view.brushes.setTile(541)
  view.brushes.setTerrain('path')
  const second = await reopen()
  view.brushes.setTile(526)
  const third = await reopen()
  // A tree, dragged out of the sheet: its first tile is told first.
  const tree = { col: 12, row: 9, columns: 1, rows: 2 }
  const at = tree.row * SHEET_COLUMNS + tree.col
  view._pages.brush.emit('tile-selected', at)
  view._pages.brush.emit('stamp-selected', { span: tree, indices: [at, at + SHEET_COLUMNS] })
  const block = await reopen()
  const ring = view._pages.brush._sheet._selectedSpan
  view.brushes.setTile(526)
  view._editor.recentTiles.emit('brush-selected', block.strip[0])
  const again = { hand: view.brushes.brushKey, lays: hand.stamp?.spriteIds.map((id) => id - at) }
  Object.defineProperty(view, '_engine', { value: null })
  window.destroy()
  return { tiles: [first, second, third], block, ring, again }
}

/** Take a sheet for a map that is still opening; report the sheet in hand then, on opening it again, and once it is off the map. */
export async function sheetTakenWhileTheMapOpens(): Promise<(string | null)[]> {
  const { window, internals } = openWindow()
  const view = internals._scene_editor_view as unknown as {
    brushes: MapBrushes
    populateFromProject(project: object, sceneId: string): Promise<void>
    refreshTilesets(project: object, sceneId: string): Promise<void>
    showAddedTileset(project: object, sceneId: string, spriteSetId: string): Promise<void>
  }
  view.brushes.hand.memory = { load: () => [], save: () => {} }
  const project = await loadProjectAsAtlas(`${TEMPLATES_ROOT}/blank-starter/game-project.json`)
  const map = project.resource.maps.get('blank-scene')?.mapData
  if (!map) throw new Error('the blank starter has no map')
  const refs = map.spriteSets ?? []
  map.spriteSets = [...refs, { id: 'plum', path: '', type: 'spriteset', firstGid: 65536 }]
  const seen: (string | null)[] = []
  const opening = view.populateFromProject(project, 'blank-scene')
  await Promise.all([opening, view.showAddedTileset(project, 'blank-scene', 'plum')])
  seen.push(view.brushes.hand.sheetId)
  await view.populateFromProject(project, 'blank-scene')
  seen.push(view.brushes.hand.sheetId)
  map.spriteSets = refs
  await view.refreshTilesets(project, 'blank-scene')
  seen.push(view.brushes.hand.sheetId)
  window.destroy()
  return seen
}

/** The friend deletes a sheet while `tool` is in the hand with it, or with another one; report the tool and what is said. */
export async function sheetDeletedByFriend(tool: string, spriteSetId: string) {
  const { window, internals } = openWindow()
  const view = internals._scene_editor_view as unknown as {
    brushes: MapBrushes
    loadTileset(project: object, spriteSetId: string, references?: readonly object[]): Promise<void>
    refreshTilesets(project: object, sceneId: string): Promise<void>
  }
  const host = window as unknown as {
    _projectStore: { _events: { emit(event: 'notice', notice: object): void } }
    _toasts: { showNotice(message: string): void }
  }
  view.brushes.hand.memory = { load: () => [], save: () => {} }
  const said: string[] = []
  host._toasts.showNotice = (message) => void said.push(message)
  const project = await loadProjectAsAtlas(`${TEMPLATES_ROOT}/blank-starter/game-project.json`)
  internals._router.setView('map')
  const plum = project.resource.data.spriteSets.find(({ id }) => id === 'plum')
  const map = project.resource.maps.get('blank-scene')?.mapData
  if (map && plum) map.spriteSets = [...(map.spriteSets ?? []), plum]
  await view.loadTileset(project, 'plum', map?.spriteSets)
  const action = internals._winActions.lookup_action('set-tool') as Gio.SimpleAction
  action.set_enabled(true)
  action.change_state(GLib.Variant.new_string(tool))
  host._projectStore._events.emit('notice', { kind: 'sheet-deleted', name: 'Berries', spriteSetId })
  project.resource.spriteSets.delete(spriteSetId)
  await view.refreshTilesets(project, 'blank-scene')
  const after = action.get_state()?.get_string()[0]
  window.destroy()
  return { tool: after, said }
}

/** The sheet, or a ground of it, goes from the map while the pencil has it in the hand: the friend's doing, or one's own. */
export async function takenFromHand(what: 'sheet' | 'terrain', friend: string | null) {
  const { window, internals } = openWindow()
  const view = internals._scene_editor_view as unknown as {
    brushes: MapBrushes
    loadTileset(project: object, spriteSetId: string, references?: readonly object[]): Promise<void>
  }
  view.brushes.hand.memory = { load: () => [], save: () => {} }
  const said: string[] = []
  const host = window as unknown as { _toasts: { showNotice(message: string): void }; _emptyHand(): void }
  host._toasts.showNotice = (message) => void said.push(message)
  Object.assign(internals._session, { connectedCollab: () => ({ authorName: friend, peerName: friend }) })
  const project = await loadProjectAsAtlas(`${TEMPLATES_ROOT}/blank-starter/game-project.json`)
  Object.defineProperty(window, '_loadedProject', { value: project })
  Object.assign(internals._scenes, { _currentSceneId: 'blank-scene' })
  internals._router.setView('map')
  await view.loadTileset(project, 'roguelike')
  const tool = internals._winActions.lookup_action('set-tool') as Gio.SimpleAction
  tool.set_enabled(true)
  tool.change_state(GLib.Variant.new_string('pencil'))
  if (what === 'terrain') Object.defineProperty(view.brushes, 'terrainId', { value: 'path' })
  const now = () => tool.get_state()?.get_string()[0]
  host._emptyHand()
  const before = now()
  const map = project.resource.maps.get('blank-scene')?.mapData
  const sheet = project.resource.spriteSets.get('roguelike')?.data
  if (what === 'sheet' && map) map.spriteSets = []
  if (what === 'terrain' && sheet) sheet.terrains = sheet.terrains?.filter(({ id }) => id !== 'path')
  host._emptyHand()
  const after = now()
  window.destroy()
  return { before, after, said }
}

/** The tool in the hand after its letter was pressed on `page`. */
export function toolAfterLetter(page: 'map' | 'library'): string | undefined {
  const { window, internals } = openWindow()
  Object.defineProperty(internals._router, 'currentView', { configurable: true, value: page })
  const tool = internals._winActions.lookup_action('set-tool') as Gio.SimpleAction
  tool.set_enabled(true)
  const bound = shortcut(window, Gtk.PropagationPhase.BUBBLE, 'e')
  bound.get_action()?.activate(Gtk.ShortcutActionFlags.EXCLUSIVE, window, bound.get_arguments())
  const now = tool.get_state()?.get_string()[0]
  window.destroy()
  return now
}

/** A place in a friend's run on the disk: what the start page makes of it, where a press leads, and what is left of it once the window closes. */
export async function placeInARun() {
  const places = new KeptPlaceFile()
  const place = { code: 'k7m2p9qr', who: 'Mia', ticket: 'ticket-1' }
  places.keep({ ...place, heardAt: Date.now() - RETURN_MS + 1500 })
  const { window, internals } = openWindow()
  window.present()
  settle()
  const { _welcome_view: start, _guest_view: guest } = window as unknown as {
    _welcome_view: WelcomeView
    _guest_view: GuestView
  }
  const row = () => (start._kept_run_list.get_visible() ? start._kept_run_row.get_title() : null)
  const kept = row()
  await until(() => start._kept_run_arrow.get_visible() === false)
  const over = [row(), places.get()]
  places.keep({ ...place, heardAt: Date.now() })
  internals._router.setView('world')
  settle()
  internals._router.setView('welcome')
  settle()
  start._kept_run_row.activate()
  await until(() => internals._router.currentView === 'guest')
  const page = guest._status_page.get_title()
  const { _guest: run } = (window as unknown as { _playingAlong: { _guest: RunGuest } })._playingAlong
  const asked: string[] = []
  const [suspend, stop] = [run.suspend.bind(run), run.stop.bind(run)]
  run.suspend = () => {
    asked.push('waits')
    suspend()
  }
  run.stop = () => {
    asked.push('given up')
    return stop()
  }
  window.close()
  settle()
  const left = places.get()?.ticket ?? null
  places.forget()
  return { kept, over, page, asked, left }
}

/** What the window shows a guest who is out of a friend's game, and once they are back in. */
export function friendMissing() {
  const { window, internals } = openWindow()
  const { ctx } = internals._session as unknown as { ctx: SessionCoordinatorContext }
  const line = window as unknown as { _way_back_line: Gtk.Revealer; _way_back_label: Gtk.Label }
  const { rosterChip } = (internals._scene_editor_view as unknown as { _editor: SceneEditor })._editor
  const look = () => ({
    line: line._way_back_line.get_reveal_child() ? line._way_back_label.get_label() : null,
    chipOnMap: rosterChip.get_tooltip_text(),
    discs: rosterChip.rosterSize,
  })
  ctx.showWayBack({ code: 'abc', who: 'Mia', game: 'Meadow', alone: false })
  const out = look()
  ctx.showWayBack(null)
  const back = look()
  window.destroy()
  return { out, back }
}

/** Scroll the pages, show the same map and then another; report where the lists stand each time. */
export function pageScrollAcrossMaps(): number[][] {
  const { window } = openWindow()
  type Scrolled = { _sheet_scroller: Gtk.ScrolledWindow }
  const view = (window as unknown as { _scene_editor_view: unknown })._scene_editor_view as {
    _startPagesAtTop(sceneId: string): void
    _editor: Scrolled
    _pages: { brush: Scrolled }
    _inspector: { _scroller: Gtk.ScrolledWindow }
  }
  const ways = [
    view._editor._sheet_scroller.get_vadjustment(),
    view._pages.brush._sheet_scroller.get_hadjustment(),
    view._inspector._scroller.get_vadjustment(),
  ]
  const offsets = () => ways.map((way) => way.get_value())
  view._startPagesAtTop('first')
  for (const way of ways) way.configure(80, 0, 1000, 1, 1, 100)
  view._startPagesAtTop('first')
  const same = offsets()
  view._startPagesAtTop('second')
  const other = offsets()
  window.destroy()
  return [same, other]
}

/** Open the New map dialog; report whether the keys go to its name, and what is selected there. */
export function newMapDialogFocus(): { inName: boolean; selected: number } {
  const { window } = openWindow()
  window.present()
  settle()
  presentNewMapDialog(
    window,
    {
      suggestedName: 'Map 2',
      fullView: false,
      tilesets: [],
      selectedTilesetId: null,
    },
    () => {},
  )
  settle()
  // The dialog's own word for it: the window's focus follows only with a drawn frame.
  let widget = window.visibleDialog?.get_focus() ?? null
  const text = widget instanceof Gtk.Text ? widget : null
  while (widget && !(widget instanceof Adw.EntryRow)) widget = widget.get_parent()
  const [ok, start, end] = text ? text.get_selection_bounds() : [false, 0, 0]
  const shown = { inName: widget !== null, selected: ok ? end - start : 0 }
  window.visibleDialog?.force_close()
  window.destroy()
  return shown
}

/**
 * What Enter in the name of the New map dialog asks for, after typing `name`; `null` for nothing. Read off
 * the dialog, because the press itself waits for a drawn button.
 */
export function newMapByEnter(name: string): string | null {
  const { window } = openWindow()
  window.present()
  settle()
  presentNewMapDialog(
    window,
    {
      suggestedName: 'Map 2',
      fullView: false,
      tilesets: [],
      selectedTilesetId: null,
    },
    () => {},
  )
  settle()
  const dialog = window.visibleDialog
  const row = dialog?.get_focus()?.get_ancestor(Adw.EntryRow.$gtype)
  if (!(dialog instanceof Adw.AlertDialog) || !(row instanceof Adw.EntryRow)) throw new Error('no name to type in')
  row.set_text(name)
  const response = row.get_activates_default() ? dialog.get_default_response() : null
  const asked = response && dialog.get_response_enabled(response) ? response : null
  dialog.force_close()
  window.destroy()
  return asked
}

/** Delete a zone under a name that looks like markup; report what the toast reads and how. */
export function zoneDeletedToast(name: string): { title: string; useMarkup: boolean } {
  const { window, internals } = openWindow()
  window.present()
  settle()
  standInMap(internals, { step: {} })
  internals._scene_editor_view.emit('zone-deleted', name)
  const [toast] = internals._toasts._liveToasts
  Object.defineProperty(internals._engineCtl, 'engine', { value: null })
  const shown = { title: toast?.get_title() ?? '', useMarkup: toast?.get_use_markup() ?? true }
  window.destroy()
  return shown
}

/** On a phone with the sheet all the way up, pick a thing to place; report how high the sheet is and what is said. */
export function placeFromAFullSheet(): { sheet: string; said: string[] } {
  const { window, internals } = openWindow()
  window.present()
  settle()
  const view = (window as unknown as { _scene_editor_view: { inspectorCollapsed: boolean } })._scene_editor_view
  view.inspectorCollapsed = true
  const detents = (view as unknown as { _editor: { _detents: { detent: string; setDetent(to: string): void } } })
    ._editor._detents
  detents.setDetent('full')
  window.activateAction('win', 'set-object-brush', GLib.Variant.new_string('chest'))
  const shown = {
    sheet: detents.detent,
    said: [...internals._toasts._liveToasts].map((toast) => toast.get_title() ?? ''),
  }
  window.destroy()
  return shown
}

/** Press "New game" in the list of all games; report the actions run, and whether the list is still open. */
export function newGameFromTheList(): { ran: string[]; isOpen: boolean } {
  const { window, ran, record } = openWindow()
  window.present()
  settle()
  record('create-project')
  window.activateAction('win', 'open-recent-projects')
  settle()
  const list = window.get_visible_dialog() as RecentProjectsDialog
  list._new_game_row.emit('activated')
  const isOpen = window.get_visible_dialog() === list
  window.destroy()
  return { ran, isOpen }
}

/** "Place on map" for a character and for a thing; report the brushes armed. */
export function armFromPlace(): string[] {
  const { window, internals, ran, record } = openWindow()
  // Stands in for an open map, which would need a whole project.
  Object.defineProperty(internals._scenes, 'currentSceneId', { value: 'map' })
  Object.defineProperty(internals._scenes, 'scenes', { value: [{ id: 'map' }] })
  Object.defineProperty(internals._scenes, 'open', { value: () => {} })
  record('set-object-brush')
  window.activateAction('win', 'place-character', 'hero')
  window.activateAction('win', 'place-thing', 'chest')
  window.destroy()
  return ran
}

/** Make a gate, open another project that has a thing of the same id on a map; report how many toasts that adds. */
export function gateOfAnotherProject(): number {
  const { window, internals } = openWindow()
  const store = internals._projectStore as { _events: { emit(name: string, project: null): void } }
  window.newThings.reportGateMade(
    'gate',
    { name: 'Key', isNew: true, isSwitch: false, thingId: 'key' },
    { undo: () => {}, left: () => null },
  )
  store._events.emit('project-changed', null)
  Object.defineProperty(store, 'mapDatas', { value: () => [{ objectPlacements: [{ defId: 'gate' }] }] })
  const before = internals._toasts._liveToasts.size
  window.newThings.gateKey.thingsChanged()
  const added = internals._toasts._liveToasts.size - before
  window.destroy()
  return added
}

/** Make a gate, place it, and answer the toast that asks for its key; report what it says and the actions run. */
export function hideTheKey(): string[] {
  const { window, internals, ran, record } = openWindow()
  const placed: { defId: string }[] = []
  Object.defineProperty(internals._projectStore, 'mapDatas', { value: () => [{ objectPlacements: placed }] })
  record('place-thing')
  window.newThings.reportGateMade(
    'gate',
    { name: 'Ticket <1>', isNew: false, isSwitch: false, thingId: 'key' },
    { undo: () => {}, left: () => null },
  )
  placed.push({ defId: 'gate' })
  window.newThings.gateKey.thingsChanged()
  const toast = [...internals._toasts._liveToasts].at(-1)
  const title = toast?.get_title() ?? ''
  toast?.emit('button-clicked')
  window.destroy()
  return [title, ...ran]
}

/** Turn Full view on where a wall was hit, and off again in the menu; report how many toasts offer Undo before and after. */
export function fullViewToast(): number[] {
  const { window, internals } = openWindow()
  internals._uiTier.fullView = false
  const offered = () => (internals._toasts._undoToasts as unknown as { open: Set<unknown> }).open.size
  internals._revealFullView()
  const before = offered()
  internals._uiTier.fullView = false
  const after = offered()
  window.destroy()
  return [before, after]
}

/** Open the starter game, pick its start map, close it and open it again; report what the Music row reads. */
export async function musicOnSecondOpening(): Promise<string> {
  const { window, internals } = openWindow()
  window.present()
  settle()
  const parts = internals as unknown as {
    _projects: { ctx: { adoptProject(p: unknown): void; setProject(p: unknown): void } }
    _atlas_view: Gtk.Widget & { _atlas: { selectedId: string; emit(signal: 'scene-selected', id: string): void } }
  }
  const { ctx } = parts._projects
  const open = async () => {
    const project = await loadProjectAsAtlas(`${TEMPLATES_ROOT}/blank-starter/game-project.json`)
    ctx.adoptProject(project)
    ctx.setProject(project)
    return project
  }
  const project = await open()
  const atlas = parts._atlas_view._atlas
  atlas.selectedId = project.resource.data.startup?.initialMapId ?? ''
  atlas.emit('scene-selected', atlas.selectedId)
  ctx.setProject(null)
  await open()
  const rows: string[] = []
  const walk = (widget: Gtk.Widget): void => {
    if (widget instanceof Adw.ActionRow && widget.title === 'Music') rows.push(widget.subtitle ?? '')
    for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) walk(child)
  }
  walk(parts._atlas_view)
  window.destroy()
  return rows.join()
}

/** Open a game of which a map cannot be read, a whole one, the first again, and none: how many messages are there after each. */
export async function noticesOfGames(): Promise<number[]> {
  const { window, internals } = openWindow()
  const parts = internals as unknown as {
    _projects: { ctx: { setProject(p: unknown): void } }
    _toasts: { showNotice(message: string): Adw.Toast; takeAway(toast: Adw.Toast): void }
  }
  const there = new Set<Adw.Toast>()
  const show = parts._toasts.showNotice.bind(parts._toasts)
  parts._toasts.showNotice = (message) => {
    const toast = show(message)
    there.add(toast)
    return toast
  }
  const takeAway = parts._toasts.takeAway.bind(parts._toasts)
  parts._toasts.takeAway = (toast) => {
    there.delete(toast)
    takeAway(toast)
  }
  const open = async (isWhole: boolean) => {
    const project = await loadProjectAsAtlas(`${TEMPLATES_ROOT}/blank-starter/game-project.json`)
    if (!isWhole) project.resource.missingMaps = () => [{ mapId: 'cave', name: 'Cave', file: 'cave.json' }]
    parts._projects.ctx.setProject(project)
    return there.size
  }
  const seen = [await open(false), await open(true), await open(false)]
  parts._projects.ctx.setProject(null)
  seen.push(there.size)
  window.destroy()
  return seen
}

/**
 * Open a game from the welcome page and close it again; how often the page's
 * list was filled, before and after the way back, and whether the game is in it.
 */
export async function recentGames(): Promise<{ whileOpen: number; afterwards: number; listed: boolean }> {
  const { window, internals } = openWindow()
  window.present()
  settle()
  const parts = internals as unknown as {
    _projects: { load(path: string): Promise<unknown>; close(): Promise<void> }
    _welcome_view: { setRecentProjects(recents: { path: string }[]): void }
  }
  let filled = 0
  let paths: string[] = []
  parts._welcome_view.setRecentProjects = (recents) => {
    filled++
    paths = recents.map(({ path }) => path)
  }
  const game = `${TEMPLATES_ROOT}/blank-starter/game-project.json`
  await parts._projects.load(game)
  const whileOpen = filled
  await parts._projects.close()
  window.destroy()
  return { whileOpen, afterwards: filled, listed: paths.includes(game) }
}

/** Every word a person can read in `widget`, typed or not. */
function textsUnder(widget: Gtk.Widget, found: string[] = []): string[] {
  if (widget instanceof Gtk.Label || widget instanceof Gtk.Text) found.push(widget.get_text())
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) textsUnder(child, found)
  return found
}

/**
 * What the Game page builds while somebody is on the World page, and what each
 * way to one of its forms finds there: an action by name, as a key, "Find" and
 * D-Bus use it, right after the game opened and after a friend's edit.
 */
export async function gamePageUnasked() {
  const { window, internals } = openWindow()
  window.present()
  settle()
  const { _projects, _projectStore, _game_view, _router } = internals as unknown as {
    _projects: { ctx: { adoptProject(p: unknown): void; setProject(p: unknown): void } }
    _projectStore: { _events: { emit(event: 'items-changed' | 'tasks-changed' | 'routines-changed'): void } }
    _game_view: GameView
    _router: { setView(view: 'world' | 'game'): void }
  }
  let filled = 0
  const { setData } = _game_view
  _game_view.setData = (model) => {
    filled++
    setData.call(_game_view, model)
  }
  _router.setView('world')
  const project = await loadProjectAsAtlas(`${TEMPLATES_ROOT}/blank-starter/game-project.json`)
  const { data } = project.resource
  data.items = [{ id: 'cup', name: 'Cup', kind: 'thing' }]
  data.credits = [{ id: 'mia', name: 'Mia', role: 'music' }]
  data.tasks = [{ id: 'swim', title: 'Swim', doneWhen: { flag: 'swim' } }] as unknown as typeof data.tasks
  data.routines = [{ id: 'dance', name: 'Dance', actions: [] }]
  filled = 0
  _projects.ctx.adoptProject(project)
  _projects.ctx.setProject(project)
  settle()
  const whenOpened = filled
  /** What the form the action opens says about `words`; it closes again. */
  const formSays = async (action: string, id: string, words: string) => {
    internals._winActions.activate_action(action, GLib.Variant.new_string(id))
    settle()
    const dialog = window.get_visible_dialog()
    const said = dialog ? textsUnder(dialog).some((text) => text.includes(words)) : false
    dialog?.force_close()
    settle()
    return said
  }
  const before = {
    item: await formSays('edit-item', 'cup', 'Cup'),
    credit: await formSays('edit-credit', 'mia', 'Mia'),
    task: await formSays('edit-task', 'swim', 'Swim'),
    routine: await formSays('edit-routine', 'dance', 'Dance'),
  }
  _router.setView('world')
  await gone(_game_view)
  filled = 0
  data.items = [{ id: 'bell', name: 'Bell', kind: 'thing' }]
  _projectStore._events.emit('items-changed')
  settle()
  const afterFriend = filled
  const friends = await formSays('edit-item', 'bell', 'Bell')
  _router.setView('game')
  const shown = filled
  window.destroy()
  return { whenOpened, before, afterFriend, friends, isFilledWhenShown: shown > 0 }
}

/** Let the main loop run until `isThere`, five seconds at most. */
async function until(isThere: () => boolean): Promise<boolean> {
  const end = GLib.get_monotonic_time() + 5_000_000
  while (!isThere() && GLib.get_monotonic_time() < end) {
    await new Promise((resolve) => setTimeout(resolve, 10))
    settle()
  }
  return isThere()
}

/**
 * Wait until none of `pages` is on screen. The page one leaves fades out, and
 * until it has, it is rightly filled with what changes.
 */
async function gone(...pages: Gtk.Widget[]): Promise<void> {
  await until(() => !pages.some((page) => page.get_mapped()))
}

/**
 * What the Library builds while somebody is on the World page, and what each way
 * into it finds: an action by name, "Find", what a friend changed or took away.
 */
export async function libraryUnasked() {
  const { window, internals } = openWindow()
  window.present()
  settle()
  const { _projects, _projectStore, _library_view, _router } = internals as unknown as {
    _projects: { ctx: { adoptProject(p: unknown): void; setProject(p: unknown): void } }
    _projectStore: { _events: { emit(event: 'entity-library-changed', change: { source: 'remote' }): void } }
    _library_view: LibraryView
    _router: { setView(view: 'world'): void; readonly currentView: string | null }
  }
  const { objectsView, castView, tilesView, _object_detail, _cast_detail, _tiles_detail } = _library_view
  const built: string[] = []
  const watch = (owner: object, ...names: string[]) => {
    const methods = owner as Record<string, (...args: unknown[]) => unknown>
    for (const name of names) {
      const method = methods[name]
      methods[name] = (...args) => {
        built.push(name)
        return method.apply(owner, args)
      }
    }
  }
  watch(objectsView, '_rebuildList', '_fillDetail')
  watch(castView, '_rebuildRoster', '_fillDetail')
  watch(tilesView, '_fillGallery', '_fillAppearances')
  watch(_tiles_detail, 'showTiles')
  const act = (action: string, id: string) => {
    internals._winActions.activate_action(action, GLib.Variant.new_string(id))
    settle()
  }
  const says = (part: Gtk.Widget, words: string) => textsUnder(part).includes(words)
  /** On the World page a friend changes the library; what that builds. */
  const friend = async (change: (library: EntityDefinition[]) => EntityDefinition[]) => {
    _router.setView('world')
    await gone(castView, objectsView)
    built.length = 0
    let heard = false
    const { setCharacters } = castView
    castView.setCharacters = (...args) => {
      setCharacters.apply(castView, args)
      heard = true
    }
    data.entityLibrary = change(data.entityLibrary ?? [])
    _projectStore._events.emit('entity-library-changed', { source: 'remote' })
    await until(() => heard)
    return [...built]
  }

  _router.setView('world')
  built.length = 0
  const project = await loadProjectAsAtlas(`${TEMPLATES_ROOT}/harvest/game-project.json`)
  const { data } = project.resource
  _projects.ctx.adoptProject(project)
  _projects.ctx.setProject(project)
  await until(() => castView.activeItemId !== '' && tilesView.activeItemId === 'garden')
  const whenOpened = [...built]
  act('open-object', 'garden-sign')
  const byAction = { list: says(objectsView, 'Garden sign'), page: says(_object_detail, 'Garden sign') }

  const rename = (id: string, name: string) => (library: EntityDefinition[]) =>
    library.map((one) => (one.id === id ? { ...one, name } : one))
  const afterFriend = await friend(rename('granny', 'Granny Smith'))
  const granny = data.entityLibrary?.find(({ id }) => id === 'granny')
  const list = granny?.components.find(({ type }) => type === 'actions') as unknown as { actions: { id: string }[] }
  let isRevealed = false
  window.ways.toAction({ kind: 'entity', id: 'granny' }, { path: [], action: list.actions[0].id }, () => {
    isRevealed = true
  })
  await until(() => isRevealed)
  const byFind = { isRevealed, list: says(castView, 'Granny Smith'), page: says(_cast_detail, 'Granny Smith') }

  await friend((library) => library.filter(({ id }) => id !== 'garden-sign'))
  const open = objectsView.activeItemId
  act('library-chip', 'things')
  act('mode', 'library')
  const taken = {
    open,
    page: _object_detail._detail_stack.get_visible_child_name(),
    isListed: says(objectsView, 'Garden sign'),
  }

  _router.setView('world')
  settle()
  act('open-tileset', 'village')
  const byLink = _router.currentView
  act('library-chip', 'graphics')
  act('mode', 'library')
  await until(() => built.includes('showTiles'))
  const hasTiles = _tiles_detail._sheet.grid !== null
  internals._uiTier.fullView = false
  window.destroy()
  return { whenOpened, byAction, byLink, afterFriend, byFind, taken, hasTiles, isPage: tilesView.activeItemId }
}

/** Which lists the Library builds on the first way in, for a game with its people under Things. */
export async function libraryFirstSeen() {
  const { window, internals } = openWindow()
  window.present()
  const { _projects, _library_view, _router } = internals as unknown as {
    _projects: { ctx: { adoptProject(p: unknown): void; setProject(p: unknown): void } }
    _library_view: LibraryView
    _router: { setView(view: 'world' | 'library'): void }
  }
  _router.setView('world')
  settle()
  const project = await loadProjectAsAtlas(`${TEMPLATES_ROOT}/blank-starter/game-project.json`)
  const oma = { id: 'oma', name: 'Oma', components: [], editorData: { template: 'npc' } }
  project.resource.data.entityLibrary = [...(project.resource.data.entityLibrary ?? []), oma]
  _projects.ctx.adoptProject(project)
  _projects.ctx.setProject(project)
  const { objectsView, castView } = _library_view
  await until(() => castView.activeItemId !== '' && objectsView.activeItemId !== '')
  _router.setView('library')
  settle()
  const isBuilt = (view: object) => (view as { _rows: Map<string, Gtk.Widget> })._rows.size > 0
  const seen = { page: _library_view.chip, things: isBuilt(objectsView), characters: isBuilt(castView) }
  window.destroy()
  return seen
}

/** Go from the Game page to a map and back; how often the page was filled anew, before and after the way back. */
export function gamePageAfterMap(): number[] {
  const { window, internals } = openWindow()
  window.present()
  settle()
  let filled = 0
  const { _gameCtl } = internals as unknown as { _gameCtl: { refresh(): void } }
  _gameCtl.refresh = () => void filled++
  internals._router.setView('world')
  internals._router.setView('game')
  internals._router.setView('map')
  settle()
  const seen = [filled]
  internals._router.setView('game')
  seen.push(filled)
  window.destroy()
  return seen
}

/** F9 in the map editor, then in the world: what showed or hid, as `[inspector, map list]`. */
export function sidePanelKey(): boolean[][] {
  const { window, internals } = openWindow()
  window.present()
  settle()
  const parts = internals as unknown as {
    _router: { setView(view: 'map' | 'world'): void }
    _atlas_view: { sidebarSplit: { showSidebar: boolean } }
  }
  const shown = () => [
    (window as unknown as { showInspector: boolean }).showInspector,
    parts._atlas_view.sidebarSplit.showSidebar,
  ]
  const seen: boolean[][] = []
  for (const view of ['map', 'world'] as const) {
    parts._router.setView(view)
    settle()
    seen.push(shown())
    window.activateAction('win', 'toggle-sidebar')
    settle()
    seen.push(shown())
  }
  window.destroy()
  return seen
}

/** Close with a thing the file did not take, and press `answer`; report the dialog, what ran and whether the window is gone. */
export async function closeWithUnsaved(answer: 'leave' | 'keep') {
  const { window, internals, ran, record } = openWindow()
  window.present()
  settle()
  const shop = { id: 'shop', name: 'Shop', components: [] }
  Object.defineProperty(internals._projectStore, 'unsaved', {
    get: () => ({ kind: 'entity-save-failed', entityId: shop.id, name: shop.name }),
  })
  Object.defineProperty(internals._projectStore, 'saveAgain', { value: () => {} })
  Object.defineProperty(internals._projectStore, 'entities', { value: () => [shop] })
  record('open-object')
  window.close()
  settle()
  const dialog = window.get_visible_dialog() as Adw.AlertDialog | null
  const asked = { stayed: window.get_visible(), names: dialog?.get_body().includes('Shop') ?? false }
  dialog?.emit('response', answer)
  // The window goes a turn after the answer, and stays where nothing makes it go.
  await new Promise((resolve) => setTimeout(resolve, 50))
  const open = window.get_visible()
  window.destroy()
  return { ...asked, open, ran }
}

/**
 * Close in the middle of a stroke, right after a peer edited a closed map;
 * report whether that asked, and which maps are in their files.
 */
export function closeInAStroke() {
  const { window, internals } = openWindow()
  window.present()
  settle()
  const dir = GLib.dir_make_tmp('pixelrpg-close-XXXXXX')
  const map = (id: string) => ({
    sourcePath: GLib.build_filenamev([dir, `${id}.json`]),
    mapData: {
      ...{ id, name: id, version: '1.0.0', columns: 1, rows: 1, tileWidth: 16, tileHeight: 16, spriteSets: [] },
      layers: [{ id: 'ground', name: 'Ground', visible: true, sprites: [] }],
    },
  })
  const maps = new Map(['open', 'closed'].map((id) => [id, map(id)]))
  const path = GLib.build_filenamev([dir, 'game-project.json'])
  Object.defineProperty(internals, '_loadedProject', { value: { resource: { path, maps } } })
  const store = internals._projectStore as { _events: { emit(name: string, change: { mapId: string }): void } }
  // What the end of a stroke does: its command marks the map.
  const finishStroke = () => internals._mapPersistCtl.markEdited('open')
  const excalibur = { nextStep: () => null, finishStroke, isStroking: () => true }
  Object.defineProperty(internals._engineCtl, 'engine', {
    configurable: true,
    get: () => ({ excalibur, getCameraView: () => null }),
  })
  store._events.emit('closed-map-edited', { mapId: 'closed' })
  const mayClose = window.mayClose()
  const asked = window.get_visible_dialog() !== null
  const saved = [...maps].filter(([, { sourcePath }]) => GLib.file_test(sourcePath, GLib.FileTest.EXISTS))
  Object.defineProperty(internals._engineCtl, 'engine', { value: null })
  for (const [, { sourcePath }] of saved) GLib.unlink(sourcePath)
  GLib.rmdir(dir)
  window.destroy()
  return { mayClose, asked, saved: saved.map(([id]) => id) }
}

/** Close the window over an open animation editor; report what the editor handed out. */
export function closeOverAnimationEditor(): { mayClose: boolean; saved: string[] } {
  const { window } = openWindow()
  window.present()
  settle()
  const dialog = new AddAnimationDialog()
  const hop = { id: 'hop', frames: [{ spriteId: 0, duration: 100 }] }
  dialog.setContext({ id: 'hero', name: 'Hero', kind: 'hero', animations: [hop] } as never, null, hop)
  const saved: string[] = []
  dialog.connect('animation-edited', (_d, _id, { id }) => saved.push(id))
  dialog.present(window)
  dialog._name_row.set_text('Jump')
  const mayClose = window.mayClose()
  settle()
  window.destroy()
  return { mayClose, saved }
}

/** A failed save, then two sentences about a session; report how many of the toasts stay. */
export function noticesInARow(): { saving: boolean; session: number } {
  const { window, internals } = openWindow()
  window.present()
  settle()
  const store = internals._projectStore as { _events: { emit(event: 'notice', notice: object): void } }
  store._events.emit('notice', { kind: 'project-save-failed' })
  const [failed] = internals._toasts._liveToasts
  internals._session.ctx.showNotice('You are in!')
  internals._session.ctx.showNotice('Mia is gone.')
  settle()
  const saving = internals._toasts._liveToasts.has(failed)
  const session = internals._toasts._liveToasts.size - (saving ? 1 : 0)
  window.destroy()
  return { saving, session }
}

/**
 * Go to another game while something could not be saved, and press `answer`.
 * Report what was asked, and whether the open game is still the same, down to
 * the map picked in the world.
 */
export async function openAnotherGame(answer: 'back' | 'leave') {
  const { window, internals } = openWindow()
  window.present()
  settle()
  const parts = internals as unknown as {
    _projects: { load(path: string): Promise<string>; remember: () => void }
    _atlas_view: { _atlas: { selectedId: string | null } }
  }
  // Not into the list of the person who runs this.
  parts._projects.remember = () => {}
  const game = `${TEMPLATES_ROOT}/blank-starter/game-project.json`
  await parts._projects.load(game)
  const store = internals._projectStore as { project: { scenes: { id: string }[] } | null }
  const before = store.project
  const picked = before?.scenes[0]?.id ?? ''
  parts._atlas_view._atlas.selectedId = picked
  let refused = true
  Object.defineProperty(store, 'unsaved', { get: () => (refused ? { kind: 'project-save-failed' } : null) })
  Object.defineProperty(store, 'saveAgain', { value: () => {} })
  const opening = parts._projects.load(game)
  const body = internals._closeQuestion?.get_body() ?? ''
  internals._closeQuestion?.emit('response', answer)
  const outcome = await opening
  refused = false
  const kept = store.project === before && parts._atlas_view._atlas.selectedId === picked
  window.destroy()
  return { outcome, asked: body.includes('another game'), kept }
}

/** Ask twice, the second question taking the place of the first; report what became of the first way out. */
export async function askedTwice(): Promise<string> {
  const { window, internals } = openWindow()
  window.present()
  settle()
  Object.defineProperty(internals._projectStore, 'unsaved', { value: { kind: 'project-save-failed' } })
  const { _projects } = internals as unknown as {
    _projects: { leave(way: string, then: () => Promise<string>): Promise<string> }
  }
  const first = _projects.leave('other-game', async () => 'left')
  window.mayClose()
  const outcome = await first
  window.destroy()
  return outcome
}

/** Join a shared game by its code and stay; report whether anybody connected. */
export async function joinAndStay(): Promise<{ joined: boolean; connected: number }> {
  const { window, internals } = openWindow()
  window.present()
  settle()
  let connected = 0
  Object.defineProperty(internals._projectStore, 'unsaved', { value: { kind: 'project-save-failed' } })
  const session = internals._session as unknown as {
    _svc: { joinByRoomId(id: string): Promise<void> }
    joinByRoomId(id: string): Promise<boolean>
  }
  session._svc.joinByRoomId = async () => void connected++
  // Asked before this, the first time only; its own spec looks at that.
  Object.defineProperty(internals, '_nameAsker', { value: { ask: async () => true } })
  const joining = session.joinByRoomId('room')
  await Promise.resolve()
  await Promise.resolve()
  internals._closeQuestion?.emit('response', 'keep')
  const joined = await joining
  window.destroy()
  return { joined, connected }
}

/** Close a window that has saved everything; report whether it is still there. */
export function closeWithNothingUnsaved(): boolean {
  const { window } = openWindow()
  window.present()
  settle()
  window.close()
  settle()
  const open = window.get_visible()
  window.destroy()
  return open
}

/** A long sentence with and without Undo on a window that is `width` wide; whether each toast may take a second line. */
export function toastsWrap(width: number): boolean[] {
  const { window, internals } = openWindow()
  window.present()
  settle()
  // No frame is drawn everywhere, so the window is told its width.
  Object.defineProperty(window, 'get_width', { value: () => width })
  const parts = internals as unknown as {
    _toasts: { showToast(message: string): Adw.Toast; showUndoToast(message: string, offer: object): Adw.Toast }
  }
  const text = 'This door now leads to “Grandma’s house”'
  const toasts = [
    parts._toasts.showToast(text),
    parts._toasts.showUndoToast(text, { undo: () => {}, left: () => null }),
  ]
  const wraps = toasts.map((toast) => (toast.get_custom_title() as Gtk.Label | null)?.wrap === true)
  window.destroy()
  return wraps
}

/** Two things deleted on a phone and the second one undone: the words of the message about the first, as they are on screen. */
export function wordsOfReturnedMessage(): string | null {
  const { window, internals } = openWindow()
  window.present()
  settle()
  // No frame is drawn everywhere, so the window is told its width.
  Object.defineProperty(window, 'get_width', { value: () => 360 })
  const { _toasts: toasts } = internals as unknown as {
    _toasts: { showDeleted(message: string, offer: object, shown: (toast: Adw.Toast) => void): void }
  }
  const shown: Adw.Toast[] = []
  const until = (isSo: () => boolean) => {
    const end = Date.now() + 3000
    while (!isSo() && Date.now() < end) {
      settle()
      GLib.usleep(5000)
    }
  }
  const isUp = (index: number) => shown[index]?.get_custom_title()?.get_mapped() === true
  const remove = (words: string) => {
    toasts.showDeleted(words, { undo: () => {}, left: () => null }, (toast) => void shown.push(toast))
    until(() => isUp(shown.length - 1))
  }
  remove('Deleted “Key”')
  // What JS has seen of the first widget keeps it alive, as it is in the app until memory is swept.
  const seen: Gtk.Widget[] = []
  for (let at = shown[0].get_custom_title()?.get_parent(); at && !(at instanceof Adw.ToastOverlay); ) {
    seen.push(at)
    at = at.get_parent()
  }
  remove('Deleted “Apple”')
  until(() => !isUp(0))
  shown[1].emit('button-clicked')
  until(() => isUp(0))
  const title = shown[0].get_custom_title() as Gtk.Label
  const words = isUp(0) && !seen.includes(title.get_parent() as Gtk.Widget) ? title.get_label() : null
  window.destroy()
  return words
}

/** A question that waits on a phone and is taken to the top: its words, as they are on screen up there. */
export function wordsOfRaisedQuestion(): string | null {
  const { window, internals } = openWindow()
  window.present()
  settle()
  Object.defineProperty(window, 'get_width', { value: () => 360 })
  const { _toasts: toasts, _top_overlay: top } = internals as unknown as {
    _toasts: { offer(words: string, button: string, press: () => void, s: number): Adw.Toast; _raiseQuestions(): void }
    _top_overlay: Adw.ToastOverlay
  }
  const title = toasts.offer('Where does this door lead?', 'Choose…', () => {}, 0).get_custom_title() as Gtk.Label
  const isAtTop = () => title.get_mapped() && title.get_ancestor(Adw.ToastOverlay.$gtype) === top
  const until = (isSo: () => boolean) => {
    const end = Date.now() + 1500
    while (!isSo() && Date.now() < end) {
      settle()
      GLib.usleep(5000)
    }
  }
  until(() => title.get_mapped())
  toasts._raiseQuestions()
  until(isAtTop)
  const words = isAtTop() ? title.get_label() : null
  window.destroy()
  return words
}

/** Messages of one, two and three lines on a phone, without and with a button: the lines of each, and the room above and below them together. */
export function roomInToasts(): { lines: number; room: number }[] {
  const { window, internals } = openWindow()
  const style = new Gtk.CssProvider()
  style.load_from_string(applicationStyle)
  Gtk.StyleContext.add_provider_for_display(window.get_display(), style, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION)
  window.set_default_size(360, 640)
  window.present()
  settle()
  // No frame is drawn everywhere, so the window is told its width.
  Object.defineProperty(window, 'get_width', { value: () => 360 })
  const { _toasts: toasts } = internals as unknown as {
    _toasts: {
      showNotice(message: string, button?: { label: string; press(): void }): Adw.Toast
      showToast(message: string): Adw.Toast
      offer(message: string, button: string, press: () => void): Adw.Toast
      dismissToasts(): void
    }
  }
  const short = 'Saved'
  const long = 'This door now leads to “Grandma’s house”'
  const longest = 'Something in this game did not open. “Checkup” on the Game page says what it is.'
  const shown = [
    ...[short, long, longest].map((text) => () => toasts.showToast(text)),
    () => toasts.showNotice(longest),
    ...[short, 'This door leads home', long].map((text) => () => toasts.offer(text, 'Undo', () => {})),
  ]
  const seen = shown.map((show) => {
    toasts.dismissToasts()
    settle()
    const label = show().get_custom_title() as Gtk.Label
    settle()
    // Measured, for a toast gets its place only with a frame.
    const [, width] = label.measure(Gtk.Orientation.HORIZONTAL, -1)
    const layout = label.create_pango_layout(label.label)
    layout.set_width(width * Pango.SCALE)
    const [, height] = label.measure(Gtk.Orientation.VERTICAL, width)
    return { lines: layout.get_line_count(), room: height - layout.get_pixel_size()[1] }
  })
  Gtk.StyleContext.remove_provider_for_display(window.get_display(), style)
  window.destroy()
  return seen
}

/** Tap twice into the name of a new map; report how much is selected after each. */
export function nameTaps(): number[] {
  Adw.init()
  const row = new Adw.EntryRow({ title: 'Name', text: 'Map 2' })
  selectOnFirstTap(row)
  const list = new Gtk.ListBox()
  list.append(row)
  const window = new Gtk.Window({ child: list })
  window.present()
  settle()
  const controllers = row.observe_controllers()
  const taps = Array.from({ length: controllers.get_n_items() }, (_, i) => controllers.get_item(i)).filter(
    (controller) =>
      controller instanceof Gtk.GestureClick && controller.get_propagation_phase() === Gtk.PropagationPhase.CAPTURE,
  ) as Gtk.GestureClick[]
  const selected = [0, 1].map(() => {
    for (const tap of taps) tap.emit('pressed', 1, 5, 5)
    row.select_region(5, 5)
    for (const tap of taps) tap.emit('end', null)
    settle()
    const [ok, start, end] = row.get_selection_bounds()
    return ok ? end - start : 0
  })
  window.destroy()
  return selected
}

/** Ask where a door goes, choose "New map" there, and report which map the answer names. */
export function doorToNewMap(): { rows: string[]; answer: unknown } {
  const { window } = openWindow()
  window.present()
  settle()
  let answer: unknown = null
  presentDoorTargetDialog(
    window,
    { maps: [], projectResource: null, currentTargetMapId: null, doorBack: 'offered' },
    (choice) => {
      answer = choice
    },
    (choose) => choose('house'),
  )
  settle()
  const rows: Adw.ButtonRow[] = []
  const walk = (widget: Gtk.Widget): void => {
    if (widget instanceof Adw.ButtonRow) rows.push(widget)
    for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) walk(child)
  }
  if (window.visibleDialog) walk(window.visibleDialog)
  for (const row of rows) row.emit('activated')
  settle()
  window.destroy()
  return { rows: rows.map((row) => row.title), answer }
}

/** A door asks for a new map with the forest of the app, and the pictures of the game cannot be written. */
export async function newMapWithoutItsPack(): Promise<{ maps: number; answered: number; said: number }> {
  const { window, internals } = openWindow()
  const { _projects, _projectStore, _mapVerbs } = internals as unknown as {
    _projects: { ctx: { adoptProject(p: unknown): void; setProject(p: unknown): void } }
    _projectStore: { mapDatas(): unknown[] }
    _mapVerbs: { create(request: NewMapRequest, goOn: (mapId: string) => void): Promise<void> }
  }
  const dir = `${GLib.dir_make_tmp('pixelrpg-no-pack-XXXXXX')}/game`
  scaffoldProjectFrom(`${TEMPLATES_ROOT}/blank-starter`, dir)
  const project = await loadProjectAsAtlas(`${dir}/game-project.json`)
  _projects.ctx.adoptProject(project)
  _projects.ctx.setProject(project)
  settle()
  // A file where the folder was: nobody can write into that, not even root.
  GLib.rename(`${dir}/spritesets`, `${dir}/before`)
  GLib.file_set_contents(`${dir}/spritesets`, '')
  const maps = _projectStore.mapDatas().length
  const toasts = new Set(internals._toasts._liveToasts)
  let answered = 0
  const request = { name: 'Wood', size: { columns: 20, rows: 14 }, ground: { spriteSetId: 'forest', floorSpriteId: 0 } }
  await _mapVerbs.create(request, () => {
    answered++
  })
  await internals._mapLists.ready
  settle()
  const seen = {
    maps: _projectStore.mapDatas().length - maps,
    answered,
    said: [...internals._toasts._liveToasts].filter((toast) => !toasts.has(toast)).length,
  }
  window.destroy()
  return seen
}

/** Ask where a door goes with one map that has a way back and one that has none: what the rows say, and what a tap on each asks for. */
export function doorToMapsWithAWayBack(): { says: string[]; doorsBack: boolean[] } {
  const says: string[] = []
  const doorsBack: boolean[] = []
  for (const index of [0, 1]) {
    const { window } = openWindow()
    window.present()
    settle()
    presentDoorTargetDialog(
      window,
      {
        maps: [
          { id: 'forest', name: 'Forest', subtitle: '20 × 14', wayBack: 'Gate' },
          { id: 'hill', name: 'Hill', subtitle: '8 × 8', wayBack: null },
        ],
        ...{ projectResource: null, currentTargetMapId: null, doorBack: 'offered' },
      },
      ({ addDoorBack }) => void doorsBack.push(addDoorBack),
      null,
    )
    settle()
    const rows: Adw.ActionRow[] = []
    const walk = (widget: Gtk.Widget): void => {
      if (widget instanceof Adw.ActionRow && ['Forest', 'Hill'].includes(widget.title)) rows.push(widget)
      for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) walk(child)
    }
    if (window.visibleDialog) walk(window.visibleDialog)
    says.push(rows[index].subtitle ?? '')
    rows[index].activate()
    settle()
    window.destroy()
  }
  return { says, doorsBack }
}

/** The two lists of 30 maps: which one stands first, and what is left after "map 2" is typed. */
export function longListsOfMaps(): { first: string; hits: number }[] {
  const maps = Array.from({ length: 30 }, (_, i) => ({ id: `m${i}`, name: `Map ${i}`, subtitle: '' }))
  const projectResource = null
  const lists = [
    (over: Gtk.Widget) =>
      presentDoorTargetDialog(
        over,
        { maps, projectResource, currentTargetMapId: 'm17', doorBack: 'none' },
        () => {},
        () => {},
      ),
    (over: Gtk.Widget) => presentStartMapDialog(over, { maps, projectResource, currentMapId: 'm17' }, () => {}),
  ]
  return lists.map((present) => {
    const { window } = openWindow()
    window.present()
    settle()
    present(window)
    settle()
    const rows: Adw.ActionRow[] = []
    const fields: Gtk.SearchEntry[] = []
    const walk = (widget: Gtk.Widget): void => {
      if (widget instanceof Adw.ActionRow && widget.title.startsWith('Map ')) rows.push(widget)
      if (widget instanceof Gtk.SearchEntry) fields.push(widget)
      for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) walk(child)
    }
    if (window.visibleDialog) walk(window.visibleDialog)
    fields[0]?.set_text('map 2')
    fields[0]?.emit('search-changed')
    settle()
    const answer = { first: rows[0].title, hits: rows.filter((row) => row.get_visible()).length }
    window.destroy()
    return answer
  })
}

/** The choice for a door with a room to make: what it offers in order, and what was asked for by a tap on the room. */
export function doorToNewRoom(isFirst: boolean): { rows: string[]; made: number; chosen: number } {
  const { window } = openWindow()
  window.present()
  settle()
  let [made, chosen] = [0, 0]
  presentDoorTargetDialog(
    window,
    {
      maps: [{ id: 'forest', name: 'Forest', subtitle: '' }],
      projectResource: null,
      currentTargetMapId: null,
      doorBack: 'offered',
      room: { about: 'With a bed', picture: null, isFirst, make: () => void made++ },
    },
    () => void chosen++,
    () => {},
  )
  settle()
  const rows: Adw.PreferencesRow[] = []
  const walk = (widget: Gtk.Widget): void => {
    if (widget instanceof Adw.PreferencesRow) rows.push(widget)
    for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) walk(child)
  }
  if (window.visibleDialog) walk(window.visibleDialog)
  const room = rows.find(({ title }) => title === 'Make a room inside')
  if (room instanceof Adw.ActionRow) room.activate()
  settle()
  window.destroy()
  return { rows: rows.map((row) => row.title), made, chosen }
}

/** The window buttons on a desktop with three: the window as wide as a phone, wide again, narrow and then closed. */
export async function windowButtons(): Promise<Record<'phone' | 'wide' | 'closed', string | null>> {
  const settings = Gtk.Settings.get_default()
  if (!settings) throw new Error('No screen')
  const ownButtons = threeWindowButtons(settings)
  const { window } = openWindow()
  const at = async (width: number): Promise<string | null> => {
    await showWide(window, width)
    return settings.gtk_decoration_layout
  }
  try {
    const phone = await at(360)
    const wide = await at(1280)
    await at(360)
    window.destroy()
    return { phone, wide, closed: settings.gtk_decoration_layout }
  } finally {
    ownButtons()
  }
}
