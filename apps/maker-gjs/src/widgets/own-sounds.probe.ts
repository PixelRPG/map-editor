/**
 * The widget half of `own-sounds.probe.spec.ts`, loaded lazily so no other
 * bundle sees `gi://`. The microphone is a made-up one everywhere here.
 */

import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import type { SoundKind } from '@pixelrpg/engine'
import type { ComponentRefOptions } from '@pixelrpg/gjs'

import type { GameSoundsModel, SoundRow } from '../services/game-sounds.model.ts'
import type { PlayerOptionsService } from '../services/player-options.service.ts'
import type { ProjectStore } from '../services/project-store.ts'
import { RECORDING_RATE } from '../services/recording.ts'
import type { SoundFileProblem } from '../services/sound-file-check.ts'
import type { Recording, SoundMaker, SoundMakerPorts, SoundTools } from '../services/sound-maker.ts'
import type { SampleSource } from '../services/sound-recorder.ts'
import { openWindow } from './application-window.probe.ts'
import { SoundsPage } from './game/sounds-page.ts'
import { type PlayRecording, RecordSoundDialog } from './record-sound-dialog.ts'

export { hasDisplay } from './display.probe.ts'

function settle(): void {
  const context = GLib.MainContext.default()
  for (let i = 0; i < 200 && context.iteration(false); i++);
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function until(isTrue: () => boolean): Promise<void> {
  for (let i = 0; i < 100 && !isTrue(); i++) await wait(10)
}

function* within(widget: Gtk.Widget): Iterable<Gtk.Widget> {
  yield widget
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) yield* within(child)
}

/** Hears `loud` until it is closed. */
class MadeUpMicrophone implements SampleSource {
  isOpen = false
  private _isClosed = false
  constructor(
    private readonly _loud: number,
    readonly synthetic: boolean,
  ) {}
  async readSamples(): Promise<Float32Array | null> {
    if (this._isClosed) return null
    this.isOpen = true
    await wait(10)
    return this._isClosed ? null : new Float32Array(RECORDING_RATE / 10).fill(this._loud)
  }
  stop(): void {
    this._isClosed = true
    this.isOpen = false
  }
}

function madeUpTools({ loud = 0.3, synthetic = false, encodes = true } = {}) {
  const microphones: MadeUpMicrophone[] = []
  const tools: SoundTools = {
    openMicrophone: () => {
      const microphone = new MadeUpMicrophone(loud, synthetic)
      microphones.push(microphone)
      return microphone
    },
    canMakeFiles: () => encodes,
    asMp3: async (samples) => new Uint8Array(samples.length / 100),
    lookAt: () => {
      throw new Error('no files here')
    },
  }
  return { tools, isOpen: () => microphones.some((one) => one.isOpen), opened: () => microphones.length }
}

/** What is shown, asked of the widgets themselves: being on screen would take a drawn frame. */
function* visible(root: Gtk.Widget): Iterable<Gtk.Widget> {
  if (!root.get_visible()) return
  yield root
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) yield* visible(child)
}
const words = (root: Gtk.Widget) =>
  [...visible(root)].flatMap((widget) =>
    widget instanceof Gtk.Label && widget.get_label() ? [widget.get_label()] : [],
  )
const button = (root: Gtk.Widget, name: string) =>
  [...visible(root)].find(
    (widget): widget is Gtk.Button =>
      widget instanceof Gtk.Button && (widget.get_label() === name || widget.get_tooltip_text() === name),
  )

/** The recording window on its own, in the width of a phone. */
export function openRecorder(how: Parameters<typeof madeUpTools>[0] = {}) {
  const window = new Adw.Window({ defaultWidth: 360, defaultHeight: 640, content: new Gtk.Box() })
  window.present()
  const { tools, isOpen, opened } = madeUpTools(how)
  const played: string[] = []
  const dialog = new RecordSoundDialog(
    { kind: 'sfx', limitSeconds: 10, parent: window, tools, name: 'My sound 1' },
    (samples) => {
      played.push(`play ${(samples.length / RECORDING_RATE).toFixed(1)}`)
      return () => void played.push('stop')
    },
  )
  let taken: Recording | 'file' | null | undefined
  void dialog.taken.then((what) => {
    taken = what
  })
  dialog.present(window)
  settle()
  const root = () => dialog.get_child() as Gtk.Widget
  return {
    isOpen,
    opened,
    played,
    taken: () => taken,
    words: () => words(root()),
    has: (name: string) => button(root(), name) !== undefined,
    width: () => root().measure(Gtk.Orientation.HORIZONTAL, -1)[0],
    press(name: string) {
      const found = button(root(), name)
      if (!found) throw new Error(`no button "${name}" among ${words(root()).join(', ')}`)
      found.emit('clicked')
      settle()
    },
    type(name: string) {
      const field = [...visible(root())].find((widget): widget is Adw.EntryRow => widget instanceof Adw.EntryRow)
      field?.set_text(name)
    },
    until,
    async close() {
      dialog.force_close()
      settle()
      await wait(20)
    },
    destroy: () => window.destroy(),
  }
}

/** Leave a recording of the whole app in one of the ways that do not close its window; is the microphone open before, and after? */
export async function leaveWhileRecording(how: 'page' | 'map' | 'run' | 'quit'): Promise<boolean[]> {
  const { window, internals } = openWindow()
  const { tools, isOpen } = madeUpTools()
  const sounds = (window as unknown as { _sounds: SoundMaker<Gtk.Widget> })._sounds
  ;(sounds as unknown as { _ports: { tools(): Promise<SoundTools> } })._ports.tools = async () => tools
  window.present()
  internals._router.setView(how === 'run' ? 'map' : 'game')
  if (how === 'run') {
    // An open map without an engine: only the window's side of a run is looked at.
    const { _playFromStart } = window as unknown as { _playFromStart: { place(): string } }
    _playFromStart.place = () => 'here'
  }
  settle()
  const id = sounds.record('sfx', window)
  await until(() => window.get_visible_dialog() !== null)
  settle()
  const dialog = window.get_visible_dialog() as Adw.Dialog
  button(dialog.get_child() as Gtk.Widget, 'Record')?.emit('clicked')
  await until(isOpen)
  const before = isOpen()
  if (how === 'page') internals._router.setView('library')
  else if (how === 'map') internals._router.setView('map')
  else if (how === 'run') internals._winActions.change_action_state('play', GLib.Variant.new_boolean(true))
  else void window.goodbye()
  settle()
  const after = isOpen()
  dialog.force_close()
  settle()
  await id
  window.destroy()
  return [before, after]
}

/** What the window says and does for a sound of one's own, with nothing written and nothing heard. */
export function soundsOfWindow() {
  const { window } = openWindow()
  const { _sounds, _projectStore, _toasts, _playerOptions } = window as unknown as {
    _sounds: { readonly _ports: SoundMakerPorts<Gtk.Widget> }
    _projectStore: Pick<ProjectStore, 'addSound' | 'soundOptions'>
    _toasts: { showNotice(words: string): void }
    _playerOptions: PlayerOptionsService
  }
  const ports = _sounds._ports
  const log: string[] = []
  _toasts.showNotice = (words) => void log.push(words)
  _projectStore.addSound = (kind, fileName, bytes, own) => {
    log.push(`${kind} ${fileName} ${bytes.length} ${own}`)
    return 'bark'
  }
  window.present()
  return {
    log,
    /** The name of the next recording in a game with sounds of these names. */
    nextName(kind: SoundKind, names: readonly string[]) {
      const sounds = names.map((label) => ({ value: label, label, kind }))
      _projectStore.soundOptions = () => ({ sounds, previewSound: () => {}, stopSound: () => {} })
      return ports.nextName(kind)
    },
    report: (problem: SoundFileProblem) => ports.report(problem, 'Bello $& 50%d.mp3'),
    add: () => ports.add('sfx', 'bello.mp3', new Uint8Array(3), 'Bello'),
    /** How loud a recording is played back to somebody who set this. */
    loudness(wishes: Parameters<PlayerOptionsService['set']>[0]) {
      const { muted, volumeMaster, volumeEffects } = _playerOptions
      const gain = { value: Number.NaN }
      const real = globalThis.AudioContext
      globalThis.AudioContext = silentAudio(gain)
      const { tools } = madeUpTools()
      ports.present({ kind: 'sfx', limitSeconds: 1, parent: window, tools, name: 'x' })
      const dialog = window.get_visible_dialog() as Adw.Dialog
      // Set while the page is open, as by somebody who finds it too loud.
      _playerOptions.set(wishes)
      ;(dialog as unknown as { _play: PlayRecording })._play(new Float32Array(8), () => {})()
      globalThis.AudioContext = real
      _playerOptions.set({ muted, volumeMaster, volumeEffects })
      dialog.force_close()
      settle()
      return gain.value
    },
    close: () => window.destroy(),
  }
}

/** Plays nothing and keeps how loud it would have been. */
function silentAudio(gain: { value: number }): typeof AudioContext {
  const node = { connect() {}, start() {} }
  return class {
    createBuffer = () => ({ getChannelData: () => new Float32Array(8) })
    createGain = () => ({ ...node, gain })
    createBufferSource = () => ({ ...node })
    close = async () => {}
  } as unknown as typeof AudioContext
}

const USED: SoundRow = {
  id: 'bark',
  name: 'Bello bellt hinter dem Gartenzaun',
  kind: 'sfx',
  usages: [
    { key: '1', via: 'play-sfx', ownerKind: 'thing', ownerName: 'Bello', mapName: 'Garten', link: null },
    { key: '2', via: 'hit', ownerKind: 'game', ownerName: 'Hunde', mapName: null, link: null },
  ],
}
const MODEL: GameSoundsModel = {
  own: [USED, { id: 'song', name: 'Lied', kind: 'music', usages: [] }],
  roles: { hit: 'bark', step: '', door: '', words: '' },
  isOn: true,
}

/** Game › Sounds in the width of a phone. */
export function openSounds() {
  const page = new SoundsPage()
  const window = new Adw.Window({ defaultWidth: 360, defaultHeight: 640, content: page })
  window.present()
  const log: string[] = []
  const options: ComponentRefOptions = {
    sounds: [
      { value: 'bark', label: USED.name, kind: 'sfx' },
      { value: 'hurt', label: 'Aua', kind: 'sfx' },
    ],
    previewSound: (id) => void log.push(`play ${id}`),
    recordSound: async (kind) => {
      log.push(`record ${kind}`)
      return null
    },
    importSound: async () => null,
  }
  page.bindCallbacks({
    rename: (id, name) => void log.push(`rename ${id} ${name}`),
    remove: (id) => void log.push(`remove ${id}`),
    setRole: (role, id) => void log.push(`${role} ${id}`),
    refOptions: () => options,
    open: () => {},
  })
  page.setData(MODEL)
  settle()
  const rows = (type: typeof Adw.ActionRow | typeof Adw.ExpanderRow | typeof Adw.ButtonRow, title: string) =>
    [...within(page)].filter((row) => row instanceof type && (row as Adw.PreferencesRow).get_title() === title)
  return {
    log,
    width: () => page.measure(Gtk.Orientation.HORIZONTAL, -1)[0],
    words: () => words(page),
    play: () => button(page, 'Listen')?.emit('clicked'),
    record: () => rows(Adw.ButtonRow, 'Record a sound…')[0].activate(),
    /** Open each row, press "Delete sound" in one after the other and answer what a window says about it. */
    remove(): (string | null)[] {
      for (const row of within(page)) if (row instanceof Adw.ExpanderRow) row.set_expanded(true)
      return rows(Adw.ButtonRow, 'Delete sound').map((row) => {
        ;(row as Adw.ButtonRow).emit('activated')
        settle()
        const dialog = window.get_visible_dialog()
        const said = dialog instanceof Adw.AlertDialog ? `${dialog.get_heading()}\n${dialog.get_body()}` : null
        dialog?.force_close()
        settle()
        return said
      })
    },
    roles: () =>
      ['When somebody is hit', 'Steps', 'Going through a door', 'When words appear'].map((title) =>
        (rows(Adw.ActionRow, title).at(-1) as Adw.ActionRow | undefined)?.get_subtitle(),
      ),
    /** The rows for carrying in a game that has it, and in one that has not. */
    carrying: (isOn: boolean) => {
      const more = { lift: '', throw: 'bark', break: '', splash: '', stars: '' }
      page.setData({ ...MODEL, roles: isOn ? { ...MODEL.roles, ...more } : MODEL.roles })
      settle()
      return [
        'When something is lifted',
        'When something is thrown',
        'When something breaks',
        'When something falls into the water',
        'When an enemy sees stars',
      ].flatMap((title) => rows(Adw.ActionRow, title).map((row) => (row as Adw.ActionRow).get_subtitle()))
    },
    empty() {
      page.setData({ ...MODEL, own: [] })
      settle()
      return words(page)
    },
    close: () => window.destroy(),
  }
}
