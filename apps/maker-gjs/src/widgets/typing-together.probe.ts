/**
 * The widget half of `typing-together.probe.spec.ts`, loaded lazily so no
 * other bundle sees `gi://`.
 *
 * One person in the real window, a friend in the same game, a real session
 * between them. Only the canvas is stood in for: a map is open in an engine
 * without a picture.
 */

import '@gjsify/dom-elements/register'
import '@gjsify/webrtc/register'

import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import { EditHistories } from '@pixelrpg/engine'
import type {
  Engine as CoreEngine,
  EntityDefinition,
  GameProjectData,
  GameProjectResource,
  ObjectPlacement,
} from '@pixelrpg/engine'
import { open as playedProject } from '@pixelrpg/engine/played-project'
import { Engine, LayerRow, MapPreview, UndoOsd } from '@pixelrpg/gjs'

import { CoachMarksService } from '../services/coach-marks.service.ts'
import { CollabIdentityService } from '../services/collab-identity.service.ts'
import { EditorDefaultsService } from '../services/editor-defaults.service.ts'
import { PlayerOptionsService } from '../services/player-options.service.ts'
import { buildAtlasWorld, type LoadedProject } from '../services/project-loader.ts'
import { ProjectStore } from '../services/project-store.ts'
import type { ProjectStoreIo } from '../services/project-store-persistence.ts'
import type { CollabSession } from '../services/collab-session.ts'
import type { SessionService, SessionState } from '../services/session-service.ts'
import { twoGames, wait } from '../services/two-games.test-data.ts'
import { UiTierService } from '../services/ui-tier.service.ts'
// The barrel: it registers every type the window's template names.
import { ApplicationWindow } from './index.ts'

export { hasDisplay } from './display.probe.ts'

MapPreview.prototype.loadProject = async () => {}

const NO_DISK = {
  pathInFolder: (folder: string, path: string) => folder + path,
  writeText: () => true,
  writeBinary: () => true,
  copy: () => true,
  readBinary: () => null,
  remove: () => true,
  exists: () => false,
  readInFolder: () => null,
  addInFolder: () => true,
  searchedPictures: ({ data }) => data,
} as unknown as ProjectStoreIo

const FriendsApplication = GObject.registerClass(
  {
    GTypeName: 'PixelRpgTypingProbeApplication',
    Signals: { 'pixelrpg-intent': { param_types: [GObject.TYPE_STRING, GObject.TYPE_STRING] } },
  },
  class extends Adw.Application {},
)
let application: Adw.Application | null = null
let quits = 0

function app(): Adw.Application {
  if (application) return application
  application = new FriendsApplication({
    applicationId: 'org.pixelrpg.maker.TypingProbe',
    flags: Gio.ApplicationFlags.NON_UNIQUE,
  })
  application.register(null)
  const quit = new Gio.SimpleAction({ name: 'quit' })
  quit.connect('activate', () => void quits++)
  application.add_action(quit)
  return application
}

export function settle(): void {
  const context = GLib.MainContext.default()
  for (let i = 0; i < 300 && context.iteration(false); i++);
}

/** Let what one of them did reach the other, and the window show it. */
async function arrive(): Promise<void> {
  await wait(20)
  settle()
  await wait(5)
  settle()
}

const thing = (id: string, name: string, more: object[] = []) => ({
  id,
  name,
  components: [{ type: 'visual', spriteSetId: 'none', spriteId: 0 }, ...more],
})
const placed = (id: string, tileX: number, more: object) =>
  ({ id, layerId: 'ground', tileX, tileY: 3, ...more }) as unknown as ObjectPlacement

/** The game the two have: of every kind something to type in, and another one the friend may change. */
function fill(data: GameProjectData, room: { objectPlacements?: ObjectPlacement[] }): void {
  const person = (id: string, name: string) => ({
    ...thing(id, name, [{ type: 'movement', tilesPerSec: 2 }]),
    editorData: { template: 'character' },
  })
  Object.assign(data, {
    entityLibrary: [
      thing('sign', 'Sign', [{ type: 'dialogue', lines: ['Beware', 'Keep out'] }]),
      thing('chest', 'Chest'),
      person('mia', 'Mia'),
      person('tom', 'Tom'),
    ] as unknown as EntityDefinition[],
    playerActorId: 'mia',
    languages: { default: 'en', others: [] },
    tasks: ['lamp', 'boat'].map((id) => ({
      id,
      title: id,
      doneWhen: { type: 'flag-is', flag: 'lit', equals: true },
    })),
    flags: [{ id: 'lit', name: 'Lit', kind: 'yes-no', initial: false, scope: 'game' }],
    routines: ['greet', 'part'].map((id) => ({
      id,
      name: id,
      actions: [
        { id: 'say', type: 'show-text', text: 'Hello', speaker: 'Miller' },
        {
          id: 'ask',
          type: 'ask',
          prompt: 'Tea?',
          options: [
            { id: 'yes', label: 'Yes', actions: [] },
            { id: 'no', label: 'No', actions: [] },
          ],
        },
      ],
    })),
  })
  room.objectPlacements = [placed('here', 2, { defId: 'sign' }), placed('there', 4, { defId: 'chest' })]
  Object.assign(room, {
    zones: ['pond', 'hill'].map((id) => ({ id, name: id, cells: [] })),
    layers: ['ground', 'roof'].map((id) => ({ id, name: id, visible: true, plane: 'ground', sprites: [] })),
  })
}

/** The window's private parts the probe needs. */
interface Internals {
  _projectStore: Pick<ProjectStore, keyof ProjectStore> & { io: ProjectStoreIo }
  _session: { _svc: SessionService; _wireSession(state: SessionState): void; connectedCollab(): CollabSession | null }
  _projects: { ctx: { adoptProject(p: LoadedProject): void; setProject(p: LoadedProject | null): void } }
  _loadedProject: LoadedProject | null
  _mapPersistCtl: { flush(): void; markEdited(): void }
  _engineCtl: { createEngine(): Engine; engine: object; phase: string }
  _toasts: { _liveToasts: Set<Adw.Toast>; sayGone(name: string, words: string, byPeer: boolean): void }
  _router: { setView(view: string): void; currentView: string }
  _winActions: Gio.SimpleActionGroup
  _collabPresenceCtl: { onParticipantActivated(peerId: string): boolean }
  _scenes: { open(mapId: string, ready: () => void): void }
  _game_view: { _routineRows: { widget(id: string): Gtk.ListBoxRow | null } }
  _scene_editor_view: { openZones(): void; showSheetPage(name: string): void; _openZoneSettings(id: string): void }
  _atlas_view: { _atlas: { selectedId: string; emit(signal: 'scene-selected', id: string): void } }
}

/** The widget of the canvas, over an engine that draws nothing. */
function withoutPicture(core: CoreEngine): Engine {
  const widget = new Engine()
  Object.assign((core as unknown as { excalibur: object }).excalibur, {
    on: () => ({ close() {} }),
    showDebug() {},
    debug: { tilemap: {}, collider: {}, transform: {}, graphics: {}, entity: {}, body: {}, motion: {} },
  })
  Object.assign(widget, { initialize: async () => {}, _ready: true, _excalibur: core })
  const emit = core.events.emit.bind(core.events) as (name: string, payload: unknown) => void
  Object.assign(core.events, {
    emit: (name: string, payload: unknown) => {
      emit(name, payload)
      ;(widget.events.emit as typeof emit)(name, payload)
    },
  })
  return widget
}

function* within(root: Gtk.Widget): Generator<Gtk.Widget> {
  yield root
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) yield* within(child)
}

const isRow = (widget: Gtk.Widget): widget is Adw.PreferencesRow => widget instanceof Adw.PreferencesRow

function readClipboard(window: Gtk.Window): Promise<string | null> {
  const clipboard = window.get_clipboard()
  return new Promise((resolve) => {
    clipboard.read_text_async(null, (_source, result) => resolve(clipboard.read_text_finish(result)))
  })
}

/** Two people in one game, one of them at the window. */
export async function together() {
  const rig = await twoGames()
  const { host, guest } = rig
  const project = host.resource as GameProjectResource
  fill(project.data, host.map('room'))
  await rig.join()
  // Its last word on the state would take the places of the two stores below.
  await wait(20)
  if (!host.session || !guest.session) throw new Error('no session')

  const window = new ApplicationWindow(
    app(),
    new UiTierService(),
    new EditorDefaultsService(),
    new CollabIdentityService(),
    new CoachMarksService(),
    undefined,
    new PlayerOptionsService(),
  )
  window.set_default_size(1280, 720)
  const settings = Gtk.Settings.get_default()
  // A page that slides in has its rows on screen some frames later only.
  if (settings) settings.gtkEnableAnimations = false
  const internals = window as unknown as Internals
  internals._projectStore.io = NO_DISK
  // Before the window is shown, which starts its own.
  internals._session._svc = host.service
  Object.assign(internals._mapPersistCtl, { flush() {}, markEdited() {} })
  const gone: [string, string][] = []
  const sayGone = internals._toasts.sayGone.bind(internals._toasts)
  internals._toasts.sayGone = (name, words, byPeer) => {
    gone.push([name, words])
    sayGone(name, words, byPeer)
  }
  window.present()
  settle()

  const loaded: LoadedProject = {
    projectPath: project.path,
    editHistories: new EditHistories(),
    ...buildAtlasWorld(project),
    resource: project,
  }
  internals._projects.ctx.adoptProject(loaded)
  internals._projects.ctx.setProject(loaded)
  internals._session._wireSession(host.service.getState())

  const friend = new ProjectStore(NO_DISK)
  friend.setProject({ resource: guest.resource } as unknown as LoadedProject)
  friend.setCollabSession(guest.session)
  settle()
  const root = (): Gtk.Widget => window.get_visible_dialog() ?? window
  const rows = (title: string) => [...within(root())].filter(isRow).filter((row) => row.title === title)

  return {
    window,
    internals,
    friend,
    gone,
    arrive,
    settle,
    data: () => project.data,
    friendsData: () => (guest.resource as GameProjectResource).data,
    room: (who: 'me' | 'friend') => (who === 'me' ? host : guest).map('room'),
    /** The text of the row `title` that is on screen. */
    async field(title: string): Promise<Gtk.Text> {
      const shown = () => rows(title).find((one) => one instanceof Adw.EntryRow && one.get_mapped())
      for (let i = 0; i < 50 && !shown(); i++) await arrive()
      const row = shown() as Adw.EntryRow | undefined
      if (!row) throw new Error(`no row "${title}" on screen`)
      return row.get_delegate() as Gtk.Text
    },
    /** What the note at the field of `text` says. */
    noteAt(text: Gtk.Text): string {
      const notes = [...within(text.get_ancestor(Adw.EntryRow.$gtype) ?? text)].filter(
        (one) => one instanceof Gtk.Popover,
      )
      const label = notes.flatMap((note) => [...within(note)]).find((one) => one instanceof Gtk.Label && one.wrap)
      return (label as Gtk.Label | undefined)?.label ?? ''
    },
    unfold(title: RegExp) {
      const row = [...within(root())].find((one) => one instanceof Adw.ExpanderRow && title.test(one.title))
      if (!row) throw new Error(`no row ${title}`)
      ;(row as Adw.ExpanderRow).set_expanded(true)
      settle()
    },
    openRoutine(id: string) {
      internals._game_view._routineRows.widget(id)?.activate()
      settle()
    },
    /** Open the room on both sides: the window's in the map editor, the friend's too. */
    async openRoom(): Promise<void> {
      await guest.openMap('room')
      const { engine: core } = await playedProject()
      internals._engineCtl.createEngine = () => withoutPicture(core)
      await new Promise<void>((ready) => internals._scenes.open('room', ready))
      host.engine = core
      settle()
    },
    /** The friend goes to the map `id`, and points at `cursor` there. */
    async friendIsOn(id: string, cursor?: { x: number; y: number }): Promise<void> {
      guest.session?.awareness.setLocalPlace({ view: 'map', id })
      if (cursor) guest.session?.awareness.sendCursor({ sceneId: id, ...cursor })
      await arrive()
    },
    friendsId: () => host.session?.awareness.getPeers()[0]?.peerId ?? '',
    follow: (peerId: string) => internals._collabPresenceCtl.onParticipantActivated(peerId),
    view: () => internals._router.currentView,
    /** What stands at the bottom after an undo or redo. */
    undoSays: () => {
      const osd = [...within(window)].find((one) => one instanceof UndoOsd)
      return (osd && ([...within(osd)].find((one) => one instanceof Gtk.Label) as Gtk.Label | undefined))?.label
    },
    /** The tool in the hand. */
    tool: () => internals._winActions.lookup_action('set-tool')?.get_state()?.get_string()[0],
    myEngine: () => host.engine as CoreEngine,
    friendsEngine: () => guest.engine as CoreEngine,
    /** The rows with this title or this second line, on the page on top. */
    rows: (words: string) =>
      [...within(root())].filter(
        (one): one is Adw.ActionRow =>
          one instanceof Adw.ActionRow && (one.title === words || (one.subtitle ?? '').includes(words)),
      ),
    /** The entries of the open list that have a tick. */
    ticked: () =>
      [...within(root())]
        .filter((one) => one instanceof Gtk.Image && one.iconName === 'object-select-symbolic' && one.get_visible())
        .map((tick) => (tick.get_ancestor(Adw.ActionRow.$gtype) as Adw.ActionRow | null)?.title),
    layerRows: () => [...within(window)].filter((one): one is LayerRow => one instanceof LayerRow),
    /** What the messages say, and their button. */
    notices: () =>
      [...internals._toasts._liveToasts].map((toast) => {
        const label = toast.get_custom_title() as Gtk.Label | null
        return [label?.get_label() ?? toast.get_title(), toast.get_button_label()]
      }),
    pressNotice: () => [...internals._toasts._liveToasts].at(-1)?.emit('button-clicked'),
    clipboard: () => readClipboard(window),
    /** Press Ctrl and `key` where GTK sends it: to the dialog, if one is open. Answers whether it was taken. */
    pressCtrl(key: number): boolean {
      const controllers = root().observe_controllers()
      for (let i = 0; i < controllers.get_n_items(); i++) {
        const keys = controllers.get_item(i)
        if (!(keys instanceof Gtk.EventControllerKey) || keys.propagationPhase !== Gtk.PropagationPhase.CAPTURE)
          continue
        if (keys.emit('key-pressed', key, 0, Gdk.ModifierType.CONTROL_MASK) as unknown as boolean) return true
      }
      return false
    },
    /** What a key would go to: 'nothing', or a word for the widget. */
    keyboardIsOn(): string {
      const focus = window.get_focus()
      if (!focus) return 'nothing'
      const row = focus.get_ancestor(Adw.PreferencesRow.$gtype) as Adw.PreferencesRow | null
      return `${focus.constructor.name} ${row?.title ?? ''} ${focus.tooltipText ?? ''}`
    },
    /** How often the app was told to quit. */
    quits: () => quits,
    closeDialog() {
      window.get_visible_dialog()?.force_close()
      settle()
    },
    async close() {
      window.get_visible_dialog()?.force_close()
      friend.setCollabSession(null)
      window.destroy()
      await rig.close()
      settle()
    },
  }
}

export type Together = Awaited<ReturnType<typeof together>>

/** Press the keys of `letters` at the cursor. */
export function type(text: Gtk.Text, letters: string): void {
  for (const letter of letters) text.emit('insert-at-cursor', letter)
}

export const KEY_Q = Gdk.KEY_q
