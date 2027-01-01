/** The widget half of `build-alone.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import type Gtk from '@girs/gtk-4.0'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { EngineEvent, type GameProjectData } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'
import type { Engine } from '@pixelrpg/gjs'

import { openGame } from './every-page.probe.ts'

export { hasGl } from './stop-keeps-the-place.probe.ts'

interface Parts {
  readonly _engineCtl: { readonly engine: Engine | null }
  readonly _router: { setView(view: string): void }
  readonly _scene_editor_view: {
    readonly _editor: { readonly _floating_play: { readonly _hold_button: Gtk.ToggleButton } }
  }
}

/** How it is at one moment: the map, whether its world lives and the tools are in it, and the flag the run has set. */
type Moment = readonly [map: string | null, isAlive: boolean, areToolsHere: boolean, flag: unknown]

export interface AloneReport {
  readonly opened: Moment
  readonly stopped: Moment
  /** After a look at the World page. */
  readonly back: Moment
  /** On another map, opened as any other. */
  readonly elsewhere: Moment
  /** Whether the world is held by the button, the button is pressed in, and how many frames were drawn in a second of it. */
  readonly held: readonly [isHeld: boolean, isPressed: boolean, frames: number]
  readonly playedOn: Moment
  readonly letGo: boolean
  readonly anew: Moment
  /** Whether every map on the disk is as it was before. */
  readonly areFilesAsMade: boolean
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** Play in the village, stop, and do there what a person does who builds. */
export async function buildAlone(): Promise<AloneReport> {
  let folder = ''
  let flag = ''
  const {
    window,
    parts: all,
    act,
    close,
  } = await openGame(undefined, (project: GameProjectData, where) => {
    folder = join(where, 'maps')
    flag = project.flags?.find(({ initial }) => initial === false)?.id ?? ''
  })
  const parts = all as unknown as Parts
  const engine = () => parts._engineCtl.engine
  const files = () =>
    JSON.stringify(readdirSync(folder).map((name) => JSON.parse(readFileSync(join(folder, name), 'utf8'))))
  const now = (): Moment => [
    engine()?.currentMapId ?? null,
    engine()?.isWorldAlive() ?? false,
    engine()?.areToolsHere() ?? false,
    engine()?.getRuntimeSnapshot()?.flags[flag],
  ]
  const openMap = async (mapId: string, isAlive: boolean) => {
    act('open-scene-by-id', mapId)
    await until(() => engine()?.currentMapId === mapId && engine()?.isWorldAlive() === isAlive)
  }
  const play = async () => {
    act('play')
    await until(() => engine()?.isPlayedHere() === true)
  }
  const stop = async () => {
    act('play')
    await until(() => engine()?.areToolsHere() === true)
  }
  try {
    const made = files()
    await openMap('village', false)
    const opened = now()
    await play()
    engine()?.excalibur?.mapEvents?.emit(EngineEvent.FLAG_SET, { flag, value: true } as never)
    await stop()
    const stopped = now()
    parts._router.setView('world')
    await until(() => engine() === null)
    await openMap('village', true)
    const back = now()
    await openMap('inn', true)
    const elsewhere = now()
    act('hold-world')
    // It rests after a second without a change.
    await wait(1600)
    let frames = 0
    const sub = engine()?.excalibur?.excalibur.on('postframe', () => void frames++)
    await wait(1000)
    sub?.close()
    const { _hold_button: button } = parts._scene_editor_view._editor._floating_play
    const held = [engine()?.isWorldHeld() ?? false, button.active, frames] as const
    await play()
    const playedOn = now()
    const letGo = engine()?.isWorldHeld() === false && !button.active
    await stop()
    ;(window as unknown as { saveEdits(): void }).saveEdits()
    await wait(200)
    const areFilesAsMade = files() === made
    act('play-from-start')
    await until(() => engine()?.isPlayedHere() === true && engine()?.getRuntimeSnapshot()?.flags[flag] === false)
    const anew = now()
    act('back-to-atlas')
    await until(() => engine() === null)
    return { opened, stopped, back, elsewhere, held, playedOn, letGo, anew, areFilesAsMade }
  } finally {
    close()
  }
}
