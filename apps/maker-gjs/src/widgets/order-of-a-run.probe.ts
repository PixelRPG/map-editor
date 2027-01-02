/** The widget half of `order-of-a-run.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import type Gio from '@girs/gio-2.0'
import { join } from 'node:path'
import { until } from '@pixelrpg/engine/until'
import type { Engine } from '@pixelrpg/gjs'

import { BuildingInRun } from '../services/building-in-run.ts'
import { RunEnding } from '../services/run-ending.ts'
import { TEMPLATES_ROOT } from '../services/templates.ts'
import { TestRun } from '../services/test-run.ts'
import { openGame } from './every-page.probe.ts'

export { hasGl } from './stop-keeps-the-place.probe.ts'

type Part = object

/** The parts that hear of a run. None of them belongs to the run itself, so it may live where it likes. */
interface Parts {
  readonly _winActions: Gio.SimpleActionGroup
  readonly _engineCtl: { readonly engine: Engine | null }
  readonly _projects: { load(path: string): Promise<unknown> }
  readonly _router: { setView(view: string): void }
  readonly _scene_editor_view: Part
  readonly _sounds: Part
  readonly _toasts: Part
  readonly _firstSteps: Part
  readonly _water: { readonly bridgeNotice: Part }
  readonly _memory: { readonly live: Part; readonly refresh: Part }
  readonly _friendsInRun: { readonly door: Part }
  readonly _gameName: Part
  readonly _places: Part
  readonly _placesOfPeople: Part
  readonly _doors: { readonly newDoor: Part }
  readonly _collabPresenceCtl: Part
}

type Method = (...args: unknown[]) => unknown

/** What one step of a person set off, in the order in which it was heard. */
export interface OrderReport {
  readonly play: readonly string[]
  readonly restart: readonly string[]
  readonly stop: readonly string[]
  readonly playOn: readonly string[]
  readonly leaveMap: readonly string[]
  readonly otherGame: readonly string[]
}

/** Play on the village, restart, stop, play on and leave the map, then open another game. */
export async function ordersOfARun(): Promise<OrderReport> {
  const { window, parts: all, act, close } = await openGame()
  const parts = all as unknown as Parts
  let heard: string[] = []
  const undo: Array<() => void> = []
  const listen = (part: Part, words: Record<string, string>) => {
    for (const [name, word] of Object.entries(words)) {
      const owner = part as Record<string, Method>
      const isOwn = Object.hasOwn(part, name)
      const real = owner[name]
      owner[name] = function (this: unknown, ...args: unknown[]) {
        const how = args.filter((arg) => typeof arg === 'boolean').join(' ')
        heard.push(how ? `${word} ${how}` : word)
        return real.apply(this, args)
      }
      undo.push(() => {
        if (isOwn) owner[name] = real
        else delete owner[name]
      })
    }
  }
  /** What is heard from `step` on until `isDone`, and in the turn after it. */
  const during = async (step: () => void, isDone: () => boolean) => {
    heard = []
    step()
    await until(isDone)
    await Promise.resolve()
    // A copy: the list goes on with what the next wait hears.
    return [...heard]
  }
  const now = (name: string) => () => parts._winActions.activate_action(name, null)
  const engine = () => parts._engineCtl.engine

  act('open-scene-by-id', 'village')
  await until(() => engine()?.currentMapId === 'village')
  listen(window, { saveEdits: 'edits saved' })
  listen(parts._places, { save: 'place saved' })
  listen(parts._doors.newDoor, { drop: 'new door dropped' })
  listen(parts._scene_editor_view, { setPlaying: 'page plays' })
  listen(parts._sounds, { stopListening: 'recorder off' })
  listen(parts._toasts, { dismissToasts: 'messages gone', runEnded: 'held messages' })
  listen(parts._firstSteps, { runStarted: 'first steps' })
  listen(parts._water.bridgeNotice, { runBegan: 'bridges' })
  listen(parts._memory.live, { start: 'state shown', stop: 'state hidden' })
  listen(parts._memory.refresh, { afterTick: 'state read' })
  listen(parts._friendsInRun, { sayWhoWaits: 'who waits' })
  listen(parts._friendsInRun.door, { runBegan: 'door: run began', runEnded: 'door: run ended', close: 'door closes' })
  listen(parts._gameName, { runEnded: 'name of the game' })
  listen(parts._placesOfPeople, { announce: 'place told' })
  listen(parts._collabPresenceCtl, { catchUp: 'friends caught up' })
  listen(RunEnding.prototype, { begins: 'end prepared', ended: 'end settled' })
  listen(BuildingInRun.prototype, { set: 'building' })
  listen(TestRun.prototype, {
    setPlaying: 'engine plays',
    beginAnew: 'engine begins anew',
    forgetCompany: 'company forgotten',
  })
  try {
    const isHeard = (word: string) => () => heard.includes(word)
    const isOn = () => engine()?.isWorldAlive() === true
    const play = await during(now('play'), isHeard('place told'))
    await until(isOn)
    const restart = await during(now('restart'), isHeard('place told'))
    await until(isOn)
    const stop = await during(now('play'), isHeard('friends caught up'))
    const playOn = await during(now('play'), isHeard('place told'))
    const leaveMap = await during(() => parts._router.setView('world'), isHeard('friends caught up'))
    const other = join(TEMPLATES_ROOT, 'blank-starter', 'game-project.json')
    // The run ends with the old game, and the new one is heard of after that.
    const isNewGame = () =>
      heard.includes('company forgotten') && heard.lastIndexOf('door closes') > heard.indexOf('company forgotten')
    const otherGame = await during(() => void parts._projects.load(other), isNewGame)
    return { play, restart, stop, playOn, leaveMap, otherGame }
  } finally {
    for (const back of undo) back()
    close()
  }
}
