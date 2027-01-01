/** The widget half of `control-dbus.gl.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import type Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import { until } from '@pixelrpg/engine/until'
import { atRest } from '@pixelrpg/gjs/at-rest'

import type { Application } from '../application.ts'
import { MAP, openGame } from '../widgets/every-page.probe.ts'
import type { ApplicationWindow } from '../widgets/application-window.ts'
import { ControlDbusService } from './control-dbus.service.ts'

export { hasGl } from '../widgets/stop-keeps-the-place.probe.ts'

type Call = [name: string, ...args: unknown[]]
type Methods = Record<string, (...args: unknown[]) => unknown>

/** The interface as the bus calls it, over the window that is there. */
const controlOf = (window: ApplicationWindow | null) =>
  new ControlDbusService({ makerWindow: window } as unknown as Application)

/** What a call says when it refuses, up to the colon; a caller reads that word. */
function refusalOf(call: () => unknown): string {
  try {
    return `done: ${call()}`
  } catch (error) {
    return (error as Error).message.split(':')[0]
  }
}

/** Notes the calls of `names` on `target`, which still does them unless `answer` is given. */
function listen(target: object, names: readonly string[], calls: Call[], answer?: (name: string) => unknown): void {
  const methods = target as Methods
  for (const name of names) {
    const real = methods[name]
    methods[name] = (...args) => {
      calls.push([name, ...args])
      return answer ? answer(name) : real.apply(target, args)
    }
  }
}

/** A game with the map open and the engine up. */
async function openMap() {
  const game = await openGame()
  const control = controlOf(game.window)
  const status = () => JSON.parse(control.GetStatus())
  control.ActivateAction('win', 'open-scene-by-id', JSON.stringify(MAP))
  await until(() => status().engineReady && status().view === 'map' && status().currentSceneId === MAP)
  const engines = game.parts._engineCtl as unknown as { engine: { currentMapId: string | null; excalibur: object } }
  await until(() => engines.engine.currentMapId === MAP)
  const actions = game.parts._winActions as unknown as Gio.SimpleActionGroup
  return { ...game, control, status, actions, excalibur: engines.engine.excalibur }
}

export async function withoutWindow() {
  const control = controlOf(null)
  return {
    status: JSON.parse(control.GetStatus()),
    actions: JSON.parse(control.ListActions()),
    session: JSON.parse(control.GetSessionState()),
    picture: (await control.Screenshot('window')).length,
    paint: refusalOf(() => control.PaintTile('', 1, 1, 1)),
  }
}

/** What the status says while a map is open. */
export async function statusOfAMap() {
  const { status, window, close } = await openMap()
  try {
    const now = status()
    return {
      names: Object.keys(now).sort(),
      now: {
        view: now.view,
        mapped: now.mapped,
        sceneEditorRooted: now.sceneEditorRooted,
        rosterChipViews: now.rosterChipViews,
        isPlaying: now.isPlaying,
        canUndo: now.canUndo,
        canRedo: now.canRedo,
        assistantPresent: now.assistantPresent,
        assistantPaused: now.assistantPaused,
        followedPeerId: now.followedPeerId,
        path: now.projectPath === window.openGamePath,
        scenes: now.scenes.map(({ id }: { id: string }) => id).join() === now.sceneIds.join(),
      },
    }
  } finally {
    close()
  }
}

/** Every edit reaches the engine with the assistant as the one who did it. */
export async function editsOfAnAssistant() {
  const { control, status, excalibur, parts, close } = await openMap()
  try {
    const calls: Call[] = []
    listen(excalibur, ['paintTileAt', 'fillTileAt', 'paintTerrainAt', 'placeObjectAt', 'undo', 'redo'], calls)
    const thing = parts._projectStore.entities()[0].id
    const painted = control.PaintTile('', 1, 1, 1)
    const isThere = [status().canUndo, status().canRedo]
    control.ActivateAction('win', 'undo', '')
    const isBack = [status().canUndo, status().canRedo]
    control.ActivateAction('win', 'redo', '')
    control.PaintTile('ground', 2, 1, -1)
    control.FillTile('', 1, 1, -1)
    control.PaintTerrain('', 1, 1, 'no-sheet', 'no-terrain')
    const placed = control.PlaceObject(thing, '', 3, 3)
    const unknown = control.PlaceObject('nothing-like-it', '', 3, 3)
    return { thing, painted, isThere, isBack, placed, unknown, calls }
  } finally {
    close()
  }
}

/** What a driver does with the window and its actions. */
export async function windowOfADriver() {
  const { control, status, actions, window, close } = await openMap()
  try {
    control.SetZoom(2)
    const { zoom } = status()
    await atRest(window)
    const isPng = async (scope: string) => [...(await control.Screenshot(scope)).slice(1, 4)].join() === '80,78,71'
    const pictures = [await isPng('window'), await isPng('canvas')]
    const size = control.ResizeWindow(900, 700.4)
    const grid: unknown[] = []
    for (const isOn of ['true', 'false']) {
      control.ChangeActionState('win', 'toggle-grid', isOn)
      grid.push(actions.get_action_state('toggle-grid')?.get_boolean())
    }
    const { app, win } = JSON.parse(control.ListActions())
    const map = JSON.parse(control.GetMapData(MAP))
    return {
      zoom,
      size,
      asked: window.get_default_size(),
      pictures,
      grid,
      actions: [Array.isArray(app), win.length === actions.list_actions().length],
      map: Object.keys(map).sort(),
      refused: {
        map: refusalOf(() => control.GetMapData('nowhere')),
        action: refusalOf(() => control.ActivateAction('win', 'no-such-action', '')),
        state: refusalOf(() => control.ChangeActionState('win', 'no-such-action', 'true')),
        game: refusalOf(() => control.OpenProject('/nowhere/game-project.json')),
      },
    }
  } finally {
    close()
  }
}

/** The assistant among the people, and how it is paused. */
export async function assistantAmongPeople() {
  const { control, status, actions, close } = await openMap()
  try {
    const names = () => status().participants.map(({ name }: { name: string }) => name)
    const shown = control.SetAssistantCursor(2, 2)
    control.SetAssistantInfo('Ada', '#ff0000')
    const here = [names(), status().assistantPresent]
    control.FollowParticipant(status().participants[0].peerId)
    const followed = status().followedPeerId === status().participants[0].peerId
    control.FollowParticipant('')
    const notFollowed = status().followedPeerId
    control.HideAssistant()
    const gone = [names(), status().assistantPresent]
    actions.change_action_state('toggle-assistant-paused', GLib.Variant.new_boolean(true))
    const paused = [status().assistantPaused, refusalOf(() => control.PaintTile('', 1, 1, 1))]
    actions.change_action_state('toggle-assistant-paused', GLib.Variant.new_boolean(false))
    return { shown, here, followed, notFollowed, gone, paused, resumed: status().assistantPaused }
  } finally {
    close()
  }
}

/** Sessions and games go to whoever owns them. Nothing is shared here: the owners only say what they were asked. */
export async function sessionsAndGames() {
  const { window, parts, close } = await openGame(undefined, undefined, false)
  const control = controlOf(window)
  try {
    const calls: Call[] = []
    const owners = parts as unknown as { _session: object; _projects: object; _projectStore: { project: unknown } }
    const state = JSON.parse(control.GetSessionState())
    const zoom = refusalOf(() => control.SetZoom(2))
    listen(owners._session, ['startHosting', 'join'], calls, () => Promise.resolve('room'))
    const room = await control.StartSession()
    await control.JoinSession('other-room')
    const load = owners._projects as { load: unknown }
    const real = load.load
    listen(owners._projects, ['load'], calls, () => Promise.resolve('opened'))
    const path = window.openGamePath ?? ''
    control.OpenProject(path)
    load.load = real
    return { state, zoom, room, calls: calls.map(([name, what]) => [name, what === path ? 'the game' : what]) }
  } finally {
    close()
  }
}
