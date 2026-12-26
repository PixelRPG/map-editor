import Adw from '@girs/adw-1'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import { discardWhenClosed, signalsOf } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import { finishedRecording } from '../services/recording.ts'
import type { OpenRecording, Recording, RecordingRequest } from '../services/sound-maker.ts'
import { type RecordingProblem, SoundRecorder } from '../services/sound-recorder.ts'

/** Plays a recording and answers how to stop it, see `playSamples`. */
export type PlayRecording = (samples: Float32Array, onEnd: () => void) => () => void

/** What the window is doing. The big button does the next thing in each of them. */
enum Step {
  Ready = 'ready',
  Listening = 'listening',
  Heard = 'heard',
  /** There is no way to record here; a file is what is left. */
  Impossible = 'impossible',
}

/** Room for the step with the most in it: a dialog does not grow while it is open. */
const HEIGHT_PX = 440
const BUTTON_PX = 112
const BUTTON_ICON_PX = 48

type Problem = RecordingProblem | 'no-encoder'

/**
 * Record a sound: one big button that listens, stops and plays. The microphone
 * is open only while it says that it listens; nothing is stored before "Take
 * this", and that is up to whoever asked.
 */
export class RecordSoundDialog extends Adw.Dialog {
  private readonly _words = new Gtk.Label({
    wrap: true,
    // Two lines, so that the button under it stays where the finger is.
    heightRequest: 64,
    justify: Gtk.Justification.CENTER,
    cssClasses: ['title-3'],
    accessibleRole: Gtk.AccessibleRole.STATUS,
  })
  private readonly _icon = new Gtk.Image({ pixelSize: BUTTON_ICON_PX })
  private readonly _button = new Gtk.Button({
    child: this._icon,
    halign: Gtk.Align.CENTER,
    widthRequest: BUTTON_PX,
    heightRequest: BUTTON_PX,
    cssClasses: ['circular'],
  })
  private readonly _level = new Gtk.LevelBar({ minValue: 0, maxValue: 1, heightRequest: 12 })
  private readonly _time = new Gtk.Label({ cssClasses: ['numeric', 'dim-label'] })
  private readonly _name = new Adw.EntryRow({ title: _('Name') })
  private readonly _names = new Gtk.ListBox({ selectionMode: Gtk.SelectionMode.NONE, cssClasses: ['boxed-list'] })
  private readonly _take = new Gtk.Button({ label: _('Take this'), cssClasses: ['pill', 'suggested-action'] })
  private readonly _again = new Gtk.Button({ label: _('Once more'), cssClasses: ['pill'] })
  private readonly _file = new Gtk.Button({ label: _('Choose a file'), cssClasses: ['pill', 'suggested-action'] })

  private _step = Step.Ready
  private _heard: Float32Array | null = null
  private _made: Promise<Uint8Array | null> | null = null
  private _stopPlaying: (() => void) | null = null
  private _answer: (taken: Recording | 'file' | null) => void = () => {}
  private readonly _recorder: SoundRecorder

  /** Settles when the window is closed. */
  readonly taken: Promise<Recording | 'file' | null>

  static {
    GObject.registerClass({ GTypeName: 'PixelRpgRecordSoundDialog' }, RecordSoundDialog)
  }

  constructor(
    private readonly _request: RecordingRequest<Gtk.Widget>,
    private readonly _play: PlayRecording,
  ) {
    super({ title: _('Record a sound'), contentWidth: 400, contentHeight: HEIGHT_PX })
    this.taken = new Promise((resolve) => {
      this._answer = resolve
    })
    this._recorder = new SoundRecorder(() => _request.tools.openMicrophone(), _request.limitSeconds, {
      onLevel: (level, isHeard, seconds) => this._listened(level, isHeard, seconds),
      onDone: (done) => this._recorded(done),
    })
    this._name.set_text(_request.name)
    this._names.append(this._name)
    this._build()
    this._connect()
    if (_request.tools.canMakeFiles()) this._show(Step.Ready)
    else this._show(Step.Impossible, this._problemWords('no-encoder'))
  }

  /** Let go of the microphone and forget what it heard. */
  stopListening(): void {
    this._recorder.cancel()
    if (this._step === Step.Listening) this._show(Step.Ready)
  }

  private _build(): void {
    const box = new Gtk.Box({
      orientation: Gtk.Orientation.VERTICAL,
      spacing: 18,
      marginTop: 12,
      marginBottom: 24,
      marginStart: 18,
      marginEnd: 18,
    })
    const answers = new Gtk.Box({ spacing: 12, homogeneous: true })
    for (const button of [this._again, this._take, this._file]) {
      button.set_hexpand(true)
      answers.append(button)
    }
    for (const child of [this._words, this._button, this._level, this._time, this._names, answers]) box.append(child)
    const view = new Adw.ToolbarView({
      content: new Gtk.ScrolledWindow({
        hscrollbarPolicy: Gtk.PolicyType.NEVER,
        child: box,
      }),
    })
    view.add_top_bar(new Adw.HeaderBar())
    this.set_child(view)
  }

  private _connect(): void {
    const signals = signalsOf(this)
    signals.connect(this._button, 'clicked', () => this._press())
    signals.connect(this._again, 'clicked', () => this._listen())
    signals.connect(this._take, 'clicked', () => void this._takeIt())
    signals.connect(this._name, 'entry-activated', () => void this._takeIt())
    signals.connect(this._name, 'changed', () => this._take.set_sensitive(this._nameNow() !== ''))
    signals.connect(this._file, 'clicked', () => this._closeWith('file'))
    this.connect('closed', () => {
      this._recorder.cancel()
      this._silence()
      this._answer(null)
    })
    discardWhenClosed(this)
  }

  private _nameNow(): string {
    return this._name.get_text().trim()
  }

  private _press(): void {
    if (this._step === Step.Ready) this._listen()
    else if (this._step === Step.Listening) this._recorder.stop()
    else if (this._stopPlaying) this._silence()
    else this._playIt()
  }

  private _listen(): void {
    this._silence()
    this._heard = null
    this._made = null
    this._listened(0, false, 0)
    this._show(Step.Listening)
    this._recorder.start()
  }

  private _listened(level: number, isHeard: boolean, seconds: number): void {
    this._level.set_value(level)
    this._words.set_label(isHeard ? _('I can hear you!') : _('I do not hear anything yet.'))
    this._time.set_label(
      // Translators: how long somebody has been recording; %1 and %2 are whole numbers.
      _('%1 of %2 seconds')
        .replace('%1', String(Math.floor(seconds)))
        .replace('%2', String(this._request.limitSeconds)),
    )
  }

  private _recorded(done: Float32Array | RecordingProblem): void {
    const samples = typeof done === 'string' ? null : finishedRecording(done)
    if (samples) {
      this._heard = samples
      this._made = this._request.tools.asMp3(samples).catch((error: unknown) => {
        console.warn('[RecordSoundDialog] The recording could not be written:', error)
        return null
      })
      this._show(Step.Heard)
      this._playIt()
    } else if (done === 'no-microphone') this._show(Step.Impossible, this._problemWords(done))
    else this._show(Step.Ready, this._problemWords('nothing-heard'))
  }

  private _problemWords(problem: Problem): string {
    switch (problem) {
      case 'no-microphone':
        return _('I cannot find a microphone, or I am not allowed to use it. You can take a sound from a file.')
      case 'nothing-heard':
        return _('I did not hear anything. Go closer to the microphone and try again.')
      case 'no-encoder':
        return _('This computer cannot store a recording. You can take a sound from a file.')
    }
  }

  private _playIt(): void {
    if (!this._heard) return
    this._stopPlaying = this._play(this._heard, () => {
      this._stopPlaying = null
      this._showButton()
    })
    this._showButton()
  }

  private _silence(): void {
    this._stopPlaying?.()
    this._stopPlaying = null
    this._showButton()
  }

  private async _takeIt(): Promise<void> {
    const name = this._nameNow()
    const making = this._made
    if (!name || !making) return
    this._take.set_sensitive(false)
    const file = await making
    // Somebody pressed "Once more" in the meantime.
    if (making !== this._made) return
    if (file) this._closeWith({ name, file })
    else {
      this._silence()
      this._show(Step.Impossible, this._problemWords('no-encoder'))
    }
  }

  private _closeWith(taken: Recording | 'file'): void {
    this._answer(taken)
    this.close()
  }

  private _show(step: Step, words?: string): void {
    this._step = step
    const isHeard = step === Step.Heard
    const isListening = step === Step.Listening
    if (step === Step.Ready) this._words.set_label(words ?? _('Tap the button and make a noise.'))
    if (step === Step.Impossible) this._words.set_label(words ?? '')
    if (isHeard) this._words.set_label(_('This is your sound.'))
    this._button.set_visible(step !== Step.Impossible)
    this._level.set_visible(isListening)
    this._time.set_visible(isListening)
    this._names.set_visible(isHeard)
    this._take.set_visible(isHeard)
    this._take.set_sensitive(this._nameNow() !== '')
    this._again.set_visible(isHeard)
    this._file.set_visible(step === Step.Impossible)
    this._showButton()
  }

  /** What the big button does now, as a picture and for whoever cannot see it. */
  private _showButton(): void {
    const isRecording = this._step === Step.Listening
    const isPlaying = this._stopPlaying !== null
    const [icon, label] =
      this._step === Step.Ready
        ? ['audio-input-microphone-symbolic', _('Record')]
        : isRecording || isPlaying
          ? ['media-playback-stop-symbolic', _('Stop')]
          : ['media-playback-start-symbolic', _('Listen')]
    this._icon.set_from_icon_name(icon)
    this._button.set_tooltip_text(label)
    this._button.update_property([Gtk.AccessibleProperty.LABEL], [label])
    const [on, off] = isRecording
      ? ['destructive-action', 'suggested-action']
      : ['suggested-action', 'destructive-action']
    this._button.remove_css_class(off)
    if (this._step === Step.Heard) this._button.remove_css_class(on)
    else this._button.add_css_class(on)
  }
}

export function presentRecordSound(request: RecordingRequest<Gtk.Widget>, play: PlayRecording): OpenRecording {
  const dialog = new RecordSoundDialog(request, play)
  dialog.present(request.parent)
  return { taken: dialog.taken, stopListening: () => dialog.stopListening() }
}
