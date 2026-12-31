import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import type Gtk from '@girs/gtk-4.0'
import { EngineEvent } from '@pixelrpg/engine'
import { discardWhenClosed, type Engine, RunFocus, SignalScope } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import type { GuestGame, GuestStage } from '../services/run-guest.ts'
import { endWords, stageSentence, waitingWords } from '../services/run-guest-sentences.ts'
import Template from './guest-view.blp'

/** Typed view of the signals {@link GuestView} registers, on top of the parent's own. */
export interface GuestViewSignals extends Adw.Bin.SignalSignatures {
  /** Not any more: called off, stopped, or read to the end. */
  left: () => void
  again: () => void
}

/**
 * The page of whoever plays along in the run of another device. What it shows
 * is told to it by `RunGuest`; it owns the canvas, which is there only for as
 * long as somebody plays.
 */
export class GuestView extends Adw.Bin {
  declare _pages: Gtk.Stack
  declare _status_page: Adw.StatusPage
  declare _progress_bar: Gtk.ProgressBar
  declare _again_button: Gtk.Button
  declare _leave_button: Gtk.Button
  declare _game_slot: Adw.Bin
  declare _curtain: Gtk.Box
  declare _curtain_page: Adw.StatusPage
  declare _note_label: Gtk.Label
  declare _pill: Gtk.WindowHandle
  declare _stop_button: Gtk.Button

  static {
    GObject.registerClass(
      {
        GTypeName: 'GuestView',
        Template,
        InternalChildren: [
          'pages',
          'status_page',
          'progress_bar',
          'again_button',
          'leave_button',
          'game_slot',
          'curtain',
          'curtain_page',
          'note_label',
          'pill',
          'stop_button',
        ],
        Signals: { left: {}, again: {} },
      },
      GuestView,
    )
  }

  declare connect: GObject.SignalMethods<this, GuestViewSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, GuestViewSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, GuestViewSignals>['emit']

  private readonly signals = new SignalScope()
  private readonly focus = new RunFocus(() => this.engine)
  private engine: Engine | null = null
  private question: Adw.AlertDialog | null = null
  /** Between two runs of the same friend: whoever goes now goes from the others, as in a run. */
  private isWaiting = false
  /** Every place was taken, so they have no things there. */
  private looksOn = false

  /** The canvas somebody plays on, `null` while there is none. */
  get game(): Engine | null {
    return this.engine
  }

  vfunc_map(): void {
    super.vfunc_map()
    this.signals.connect(this._leave_button, 'clicked', () => this.back())
    this.signals.connect(this._again_button, 'clicked', () => this.emit('again'))
    this.signals.connect(this._stop_button, 'clicked', () => this.askToStop())
    const surface = this.get_native()?.get_surface()
    if (surface) this.signals.connect(surface, 'layout', () => this.tellWhatIsCovered())
  }

  vfunc_unmap(): void {
    this.signals.disconnectAll()
    this.focus.end()
    this.question?.force_close()
    this.closeGame()
    super.vfunc_unmap()
  }

  showStage(stage: GuestStage, who: string | null): void {
    this.isWaiting = stage.at === 'waiting'
    if (stage.at === 'playing') this.looksOn = stage.looksOn
    if (stage.at === 'over') this.showEnd(stage.why, who)
    else if (stage.at === 'waiting') this.showWaiting(stage.isBroken, who)
    else if (stage.at === 'opening' || stage.at === 'playing') this.showGame(stage, who)
    else if (stage.at === 'searching' && this.engine) this.showSearch(who)
    else this.showWayIn(stage, who)
  }

  /** Open the project file on a canvas of its own. */
  async openGame(engine: Engine, projectFile: string): Promise<GuestGame> {
    this.closeGame()
    this.engine = engine
    this._game_slot.set_child(engine)
    await engine.initialize()
    // Their own menu offers to stop, and asks before it does.
    engine.setCanQuit(true)
    engine.events.on(EngineEvent.QUIT_REQUESTED, () => this.quit(engine))
    await engine.loadProject(projectFile, { playsAtOnce: true })
    this.tellWhatIsCovered()
    return {
      playAlong: (line) => engine.playAlong(line),
      filesCame: () => void engine.excalibur?.loadMissingSounds(),
    }
  }

  /** The back key: out of their menu or a question of the game first, then out of the run. Before the first run and after the last nobody is asked. */
  back(): void {
    const now = this.engine?.getRuntimeSnapshot()
    if (this.isWaiting) this.askToStop()
    else if (this._pages.get_visible_child_name() !== 'game') this.emit('left')
    else if (now?.ownMenuOpen) this.engine?.leaveMenu()
    else if (now?.ask?.leavable) this.engine?.leaveQuestion()
    else this.askToStop()
  }

  /** "Quit" in the menu of the game, which has asked already. */
  private quit(engine: Engine): void {
    // The canvas is being drawn just now, and leaving takes it away.
    GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
      if (this.engine === engine) this.emit('left')
      return GLib.SOURCE_REMOVE
    })
  }

  private askToStop(): void {
    if (this.question) return
    const dialog = buildStopPlayingDialog(!this.looksOn)
    this.question = dialog
    dialog.connect('closed', () => {
      this.question = null
    })
    dialog.connect('response', (_dialog, response) => {
      if (response === 'stop') this.emit('left')
    })
    dialog.present(this)
  }

  private showWaiting(isBroken: boolean, who: string | null): void {
    const { title, more } = waitingWords(isBroken, who)
    this.showWords(title, more)
    this._again_button.set_visible(false)
    this._progress_bar.set_visible(false)
    this._leave_button.set_label(_('Stop playing'))
  }

  private showWayIn(
    stage: Exclude<GuestStage, { at: 'over' | 'opening' | 'playing' | 'waiting' }>,
    who: string | null,
  ): void {
    this.showWords(stageSentence(stage, who), '')
    this._again_button.set_visible(false)
    this._leave_button.set_label(_('Cancel'))
    this._progress_bar.set_visible(stage.at === 'coming')
    if (stage.at === 'coming') this._progress_bar.set_fraction(stage.share)
  }

  private showEnd(why: Extract<GuestStage, { at: 'over' }>['why'], who: string | null): void {
    const { title, more, canRetry } = endWords(why, who)
    this.question?.force_close()
    this.showWords(title, more ?? '')
    this._progress_bar.set_visible(false)
    this._again_button.set_visible(canRetry)
    this._leave_button.set_label(_('To the start page'))
    const button = canRetry ? this._again_button : this._leave_button
    button.grab_focus()
  }

  private showWords(title: string, description: string): void {
    this.focus.end()
    this.closeGame()
    this._status_page.set_title(title)
    this._status_page.set_description(description)
    this._pages.set_visible_child_name('words')
  }

  private showGame(stage: Extract<GuestStage, { at: 'opening' } | { at: 'playing' }>, who: string | null): void {
    const words = stageSentence(stage, who)
    this._pages.set_visible_child_name('game')
    this._curtain.set_visible(stage.at === 'opening')
    this._curtain_page.set_title(stage.at === 'opening' ? words : '')
    this._note_label.set_label(stage.at === 'playing' ? words : '')
    this._note_label.set_visible(this._note_label.get_label() !== '')
    if (stage.at === 'playing') this.focus.begin(this.get_root() as Gtk.Window | null)
  }

  /** The last picture stays, for it is the same game when they are found. */
  private showSearch(who: string | null): void {
    const words = stageSentence({ at: 'searching' }, who)
    this._curtain_page.set_title(this._curtain.get_visible() ? words : '')
    this._note_label.set_label(words)
    this._note_label.set_visible(!this._curtain.get_visible())
  }

  private closeGame(): void {
    this.engine = null
    this._game_slot.set_child(null)
  }

  /** The hearts and the purse keep clear of the pill. */
  private tellWhatIsCovered(): void {
    if (!this.engine) return
    const [known, bounds] = this._pill.compute_bounds(this._game_slot)
    if (!known || bounds.get_width() <= 0) return
    const [x, y, width, height] = [bounds.get_x(), bounds.get_y(), bounds.get_width(), bounds.get_height()]
    this.engine.setCoveredAreas([{ x, y, width, height }])
  }
}

GObject.type_ensure(GuestView.$gtype)

export function buildStopPlayingDialog(isPlaying: boolean): Adw.AlertDialog {
  const dialog = discardWhenClosed(
    new Adw.AlertDialog({
      heading: isPlaying ? _('Stop playing along?') : _('Stop watching?'),
      body: isPlaying ? _('Your things stay with the others. If you come back, you get what is still there.') : '',
    }),
  )
  dialog.add_response('stay', isPlaying ? _('Keep playing') : _('Keep watching'))
  dialog.add_response('stop', isPlaying ? _('Stop playing') : _('Stop watching'))
  dialog.set_close_response('stay')
  dialog.set_default_response('stay')
  return dialog
}
