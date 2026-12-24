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
import type Gtk from '@girs/gtk-4.0'

import { loadProjectAsAtlas } from '../services/project-loader.ts'
import { TEMPLATES_ROOT } from '../services/templates.ts'
import { PlayerOptionsService } from '../services/player-options.service.ts'
import { CoachMarksService } from '../services/coach-marks.service.ts'
import { CollabIdentityService } from '../services/collab-identity.service.ts'
import { EditorDefaultsService } from '../services/editor-defaults.service.ts'
import { UiTierService } from '../services/ui-tier.service.ts'
// The barrel: it registers every type the window's template names.
import { ApplicationWindow } from './index.ts'

export { hasDisplay } from './display.probe.ts'

function settle(): void {
  const context = GLib.MainContext.default()
  for (let i = 0; i < 200 && context.iteration(false); i++);
}

/** The window's private parts the callbacks under test hang on. */
interface Internals {
  _scene_editor_view: { emit(signal: 'layer-deleted' | 'zone-deleted', name: string): void }
  _liveToasts: Set<Adw.Toast>
  _winActions: Gio.SimpleActionGroup
  _scenes: object
  _projectStore: object
  _engineCtl: object
  _undoToasts: { refresh(): void }
  _uiTier: UiTierService
  _revealFullView(): void
  _remindOfKey(): void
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

function openWindow() {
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
  const excalibur = { nextStep: () => newest.step, finishStroke: () => {} }
  Object.defineProperty(internals._engineCtl, 'engine', { configurable: true, get: () => ({ excalibur }) })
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
  const [toast] = internals._liveToasts
  if (later) newest.step = {}
  toast?.emit('button-clicked')
  Object.defineProperty(internals._engineCtl, 'engine', { value: null })
  window.destroy()
  return ran
}

/** Delete a zone under a name that looks like markup; report what the toast reads and how. */
export function zoneDeletedToast(name: string): { title: string; useMarkup: boolean } {
  const { window, internals } = openWindow()
  window.present()
  settle()
  standInMap(internals, { step: {} })
  internals._scene_editor_view.emit('zone-deleted', name)
  const [toast] = internals._liveToasts
  Object.defineProperty(internals._engineCtl, 'engine', { value: null })
  const shown = { title: toast?.get_title() ?? '', useMarkup: toast?.get_use_markup() ?? true }
  window.destroy()
  return shown
}

/** "Place on map" for a character and for a thing; report the brushes armed. */
export function armFromPlace(): string[] {
  const { window, internals, ran, record } = openWindow()
  // Stands in for an open map, which would need a whole project.
  Object.defineProperty(internals._scenes, 'currentSceneId', { value: 'map' })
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
  window.reportGateMade('gate', 'key', { undo: () => {}, left: () => null })
  store._events.emit('project-changed', null)
  Object.defineProperty(store, 'mapDatas', { value: () => [{ objectPlacements: [{ defId: 'gate' }] }] })
  const before = internals._liveToasts.size
  internals._remindOfKey()
  const added = internals._liveToasts.size - before
  window.destroy()
  return added
}

/** Make a gate, place it, and answer the toast that asks for its key; report the actions run. */
export function hideTheKey(): string[] {
  const { window, internals, ran, record } = openWindow()
  const placed: { defId: string }[] = []
  Object.defineProperty(internals._projectStore, 'mapDatas', { value: () => [{ objectPlacements: placed }] })
  record('place-thing')
  window.reportGateMade('gate', 'key', { undo: () => {}, left: () => null })
  placed.push({ defId: 'gate' })
  internals._remindOfKey()
  const toast = [...internals._liveToasts].at(-1)
  toast?.emit('button-clicked')
  window.destroy()
  return ran
}

/** Turn Full view on where a wall was hit, and off again in the menu; report how many toasts offer Undo before and after. */
export function fullViewToast(): number[] {
  const { window, internals } = openWindow()
  internals._uiTier.fullView = false
  const offered = () => (internals._undoToasts as unknown as { open: Set<unknown> }).open.size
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
    settle()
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
