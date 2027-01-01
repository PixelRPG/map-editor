/** The widget half of `pages-over-the-map.gl.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import type Gio from '@girs/gio-2.0'
import type Adw from '@girs/adw-1'
import type Gtk from '@girs/gtk-4.0'
import { join } from 'node:path'
import { TileTransformComponent } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'
import type { Engine } from '@pixelrpg/gjs'

import type { MapBehind } from '../services/map-behind.ts'
import type { OwnRun } from '../services/own-run.ts'
import type { ProjectStore } from '../services/project-store.ts'
import { TEMPLATES_ROOT } from '../services/templates.ts'
import type { ViewName } from '../services/view-mode-map.ts'
import { openGame, pause } from './every-page.probe.ts'
import type { SceneEditorView } from './scene-editor-view.ts'
import type { WindowToasts } from './window-toasts.ts'

export { hasGl } from './stop-keeps-the-place.probe.ts'

interface Parts {
  readonly _engineCtl: { readonly engine: Engine | null }
  readonly _router: { readonly currentView: ViewName | null; setView(view: ViewName): void }
  readonly _scene_editor_view: SceneEditorView
  readonly _root_stack: Gtk.Stack
  readonly _ownRun: OwnRun
  readonly _mapBehind: MapBehind
  readonly _friendsInRun: { readonly door: { readonly hasFriendsIn: boolean } }
  readonly _projects: { load(path: string): Promise<string> }
  readonly _toasts: Pick<WindowToasts, 'answer' | 'showToast'>
  readonly _winActions: Gio.SimpleActionGroup
  readonly _projectStore: ProjectStore
}

/** So long a world that stands still is looked at: many pictures, were it to go on. */
const LOOK_MS = 1000
const MAP = 'village'

/** Play on the village, with a friend in if `withFriend`, and take the tools. */
async function builtRun(withFriend: boolean) {
  const { window, parts: all, act, close } = await openGame()
  const parts = all as unknown as Parts
  const engine = () => parts._engineCtl.engine
  const page = () => parts._router.currentView
  const friends = { areIn: false }
  Object.defineProperty(parts._friendsInRun.door, 'hasFriendsIn', { configurable: true, get: () => friends.areIn })
  act('open-scene-by-id', MAP)
  await until(() => engine()?.currentMapId === MAP)
  act('play')
  await until(() => engine()?.isPlayedHere() === true)
  friends.areIn = withFriend
  act('play')
  await until(() => parts._ownRun.building.who === (withFriend ? 'with-friends' : 'alone'))
  const said: string[] = []
  const { showToast, answer: offer } = parts._toasts
  /** The last message with a button. */
  const offered: { toast: Adw.Toast | null } = { toast: null }
  parts._toasts.answer = (...what) => {
    said.push(what[0])
    offered.toast = offer.apply(parts._toasts, what)
    return offered.toast
  }
  parts._toasts.showToast = (words) => {
    said.push(words)
    return showToast.call(parts._toasts, words)
  }
  /** Where everybody who walks is, in pixels. */
  const walkers = () =>
    JSON.stringify(
      (engine()?.excalibur?.excalibur.currentScene.actors ?? [])
        .filter((one) => one.get(TileTransformComponent))
        .map(({ id, pos }) => [id, pos.x, pos.y]),
    )
  /** How many pictures the world drew until `isOver` is done. */
  const countPictures = async (isOver: (count: () => number) => Promise<void>) => {
    let count = 0
    const sub = engine()?.excalibur?.excalibur.on('postframe', () => void count++)
    await isOver(() => count)
    sub?.close()
    return count
  }
  /** Whether the world goes on, however long a picture takes. */
  const goesOn = async () => {
    // While one page fades into the other the map is drawn in any case.
    await until(() => !parts._root_stack.transition_running)
    return (await countPictures((count) => until(() => count() > 3))) > 3
  }
  /** How often the world went on in {@link LOOK_MS}. */
  const picturesInALook = () => countPictures(() => pause(LOOK_MS))
  /** The heading of the question that is up; answers it. */
  const answer = async (response: string) => {
    await until(() => window.get_visible_dialog() !== null)
    const dialog = window.get_visible_dialog() as Adw.AlertDialog
    const { heading, body } = dialog
    dialog.emit('response', response)
    dialog.force_close()
    await until(() => window.get_visible_dialog() === null)
    return [heading, body]
  }
  return { window, parts, act, close, engine, page, friends, said, offered, walkers, goesOn, picturesInALook, answer }
}

/** Somebody builds while a friend plays, and looks at every page. */
export async function friendsPlayOnBelow() {
  const game = await builtRun(true)
  const { parts, act, engine, page, friends, said, offered, goesOn, picturesInALook } = game
  const editor = parts._scene_editor_view
  const run = engine()
  const isSame = () => engine() === run && run?.isWorldAlive() === true && !run.isPlayedHere()
  const canUndo = () => parts._winActions.get_action_enabled('undo')
  try {
    run?.excalibur?.placeObjectAt(parts._projectStore.entities()[0].id, null, 3, 3)
    const undoOnMap = canUndo()
    const pages: unknown[] = []
    for (const view of ['library', 'game', 'world'] as const) {
      parts._router.setView(view)
      const isGoingOn = await goesOn()
      pages.push([page(), isSame(), isGoingOn, canUndo(), editor.can_target])
      // One wait that ends in vain says it; three would be the time limit of the spec.
      if (!isGoingOn) break
    }
    said.length = 0
    act('open-scene-by-id', 'inn')
    act('new-map')
    act('play-from-start')
    const askedForStart = await game.answer('keep')
    const refused = { said: [...said], page: page(), isSame: isSame() }
    const button = offered.toast?.get_button_label()
    offered.toast?.emit('button-clicked')
    await until(() => page() === 'map')
    const led = { button, isSame: isSame(), who: parts._ownRun.building.who }
    act('play')
    await until(() => engine()?.isPlayedHere() === true)
    const playsOn = [page(), engine() === run]
    act('play')
    await until(() => parts._ownRun.building.isOn)
    parts._router.setView('library')
    // The last friend leaves while the person is in the Library.
    friends.areIn = false
    parts._ownRun.actions?.friendsChanged()
    // Not before the page has faded in.
    await until(() => !editor.visible)
    const alone = [isSame(), await picturesInALook()]
    return { undoOnMap, pages, askedForStart, refused, led, playsOn, alone }
  } finally {
    friends.areIn = false
    game.close()
  }
}

/** Every way out of the game while a friend is in: the question, a No, and how it is then. */
export async function askedBeforeTheEnd() {
  const game = await builtRun(true)
  const { window, parts, act, engine, page, friends, answer } = game
  const isThere = () => engine()?.isWorldAlive() === true && friends.areIn && parts._projectStore.resource !== null
  const ended = { count: 0 }
  const { end } = parts._mapBehind
  parts._mapBehind.end = () => {
    if (engine()) ended.count += 1
    end.call(parts._mapBehind)
  }
  try {
    parts._router.setView('game')
    const mayClose = (window as unknown as { mayClose(): boolean }).mayClose()
    const closing = await answer('keep')
    act('close-project')
    const closingGame = await answer('keep')
    const other = join(TEMPLATES_ROOT, 'blank-starter', 'game-project.json')
    const loading = parts._projects.load(other)
    const opening = await answer('keep')
    const stayed = [mayClose, await loading, isThere(), page(), ended.count]
    act('play-from-start')
    const starting = await answer('end')
    friends.areIn = false
    await until(() => engine()?.isPlayedHere() === true)
    const began = [page(), ended.count]
    friends.areIn = true
    act('close-project')
    await answer('end')
    await until(() => page() === 'welcome')
    return { closing, closingGame, opening, stayed, starting, began, left: [engine(), ended.count] }
  } finally {
    friends.areIn = false
    game.close()
  }
}

/** Somebody builds alone, goes to the Library and back, and it is the same world at the same moment. */
export async function worldWaitsForTheBuilder() {
  const game = await builtRun(false)
  const { parts, act, engine, page, walkers, goesOn, picturesInALook } = game
  const run = engine()
  try {
    const first = walkers()
    await until(() => walkers() !== first)
    parts._router.setView('library')
    await until(() => !parts._scene_editor_view.visible)
    const left = walkers()
    const frames = await picturesInALook()
    const isAsLeft = walkers() === left
    act('open-scene-by-id', MAP)
    await until(() => page() === 'map' && parts._scene_editor_view.visible)
    await until(() => walkers() !== left)
    const back = [engine() === run, parts._ownRun.building.who, engine()?.isWorldHeld()]
    act('hold-world')
    await until(() => engine()?.isWorldHeld() === true)
    const held = walkers()
    parts._router.setView('world')
    await until(() => !parts._scene_editor_view.visible)
    act('open-scene-by-id', MAP)
    await until(() => page() === 'map' && parts._scene_editor_view.visible)
    // Nobody may walk now. Half a second is several steps, and on a slow machine there are pictures of it, too.
    await pause(500)
    await goesOn()
    const stillHeld = [walkers() === held, engine()?.isWorldHeld()]
    // Play leads back from any page, into the same world.
    parts._router.setView('game')
    act('play')
    await until(() => engine()?.isPlayedHere() === true)
    return { frames, isAsLeft, back, stillHeld, playsOn: [page(), engine() === run] }
  } finally {
    game.close()
  }
}

/** Somebody builds alone, and the next map does not open: their world is still there, and so is the next try. */
export async function mapThatDoesNotOpen() {
  const game = await builtRun(false)
  const { window, act, engine, page, close } = game
  const run = engine()
  try {
    if (!run) throw new Error('no engine')
    const { loadMap } = run
    run.loadMap = () => Promise.reject(new Error('broken'))
    act('open-scene-by-id', 'inn')
    await until(() => page() === 'world' && window.get_visible_dialog() !== null)
    window.get_visible_dialog()?.force_close()
    run.loadMap = loadMap
    const isThere = [engine() === run, run.isWorldAlive(), run.currentMapId]
    const opened: unknown[] = []
    for (const mapId of ['inn', MAP]) {
      act('open-scene-by-id', mapId)
      await until(() => page() === 'map' && run.currentMapId === mapId)
      opened.push([mapId, engine() === run, run.isWorldAlive()])
    }
    return { isThere, opened }
  } finally {
    close()
  }
}
