import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import Pango from '@girs/pango-1.0'
import type { SignalScope } from '@pixelrpg/gjs'
import { fillPlaceholders } from '@pixelrpg/gjs/placeholders'
import { gettext as _ } from 'gettext'
import { Matter, type MatterLife, Matters } from '../services/matters.ts'
import { MapMessages, type MapMessagesContext } from '../services/map-messages.ts'
import { RunToastQueue } from '../services/run-toast-queue.ts'
import { UndoLife, type UndoOffer, UndoToasts } from '../services/undo-toasts.ts'
import { messagesOf } from './dialog-messages.ts'

/** Narrower than this, a toast's one line does not hold a sentence. */
const PHONE_WIDTH = 600

/** With more letters a button needs so much of a phone that the words beside it get shorter lines. */
const LONG_BUTTON = 13

/** How many strokes over the tiles of a sheet can be taken back one after the other. */
const MAX_STROKES = 50

/** How many times as large as usual the letters of this desktop are. */
function letterScale(): number {
  const dpi = Gtk.Settings.get_default()?.gtk_xft_dpi ?? 0
  return dpi > 0 ? Math.max(1, dpi / (96 * Pango.SCALE)) : 1
}

/** What an assistant built is one list of its own, beside the strokes and the things of the Library. */
const BUILT = ' an assistant'

interface Stroke {
  readonly words: string
  readonly offer: UndoOffer
  /** Go and look at it. */
  readonly show?: () => void
}

/** What a toast has to know of the window it is in. */
export type ToastWindow = Pick<Adw.ApplicationWindow, 'get_width' | 'get_visible_dialog' | 'get_clipboard'>

export interface ToastOverlays {
  readonly toast: Adw.ToastOverlay
  /** Below the other one: the Undo toasts of deletes, which stay. */
  readonly kept: Adw.ToastOverlay
  /** In the upper half, for what is said after a stroke at the bottom of the map. */
  readonly top: Adw.ToastOverlay
}

export interface ToastHost {
  overlays(): ToastOverlays
  readonly map: MapMessagesContext
  /** The page that is open, down to the thing on it. */
  page(): string
  /** The same, down to the thing whose page is open. */
  thing(): string
  /**
   * The bars at the bottom that a toast has to stay above.
   * `pageEndsThere`: the open page has no row of buttons above the tabs. `chosenBar`: the bar of
   * several chosen rows stands in its place, and is higher.
   */
  barsBelow(): {
    readonly tabs: boolean
    readonly mapBar: boolean
    readonly pageEndsThere: boolean
    readonly chosenBar: boolean
  }
  /** Whether the text box in the game is open. */
  isTextBoxOpen(): boolean
  /** Who else is in the session; `null` for nobody. */
  peerName(): string | null | undefined
  /** How many things of the game are called that. */
  thingsCalled(name: string): number
}

/**
 * A message that waits behind another one gets a new widget when it is back,
 * and its title has to move there. The old widget is gone from the screen, but
 * lives until JS collects it, and as long as it keeps the title the new one
 * comes up without words.
 */
function keepWords(toast: Adw.Toast): void {
  followTitle(toast)
  toast.connect('notify::custom-title', followTitle)
}

const followed = new WeakSet<Gtk.Widget>()

/** The handler on the title does not know the toast: the toast has the title, and the two would keep each other for ever. */
function followTitle(toast: Adw.Toast): void {
  const title = toast.get_custom_title()
  if (!title || followed.has(title)) return
  followed.add(title)
  title.connect('notify::root', leaveOldWidget)
}

function leaveOldWidget(title: Gtk.Widget): void {
  // GTK is in the middle of taking the old widget apart.
  GLib.idle_add(GLib.PRIORITY_HIGH, () => {
    if (!title.get_root()) takeOut(title)
    return GLib.SOURCE_REMOVE
  })
}

function takeOut(title: Gtk.Widget | null): void {
  const holder = title?.get_parent()
  if (holder instanceof Adw.Bin) holder.set_child(null)
}

/**
 * What the window says in passing. Knows where a message can be read (at the
 * bottom, above the deletes, over the map or in the open dialog), that it has
 * to wait for a place with a width, how it wraps on a phone, and which one
 * takes the place of another.
 */
export class WindowToasts {
  private _liveToasts = new Set<Adw.Toast>()
  private readonly _matters = new Matters<Adw.Toast>((toast) => this.takeAway(toast))
  /** What {@link sayGone} said last. */
  private _lastGone: { name: string; words: string; toast: Adw.Toast; fewest: number } | null = null

  /** The Undo toasts of deletes: they stay, so what else there is to say has a place above them. */
  private readonly _keptToasts = new Set<Adw.Toast>()
  /** Held while the in-game text box is open, flushed on `dialogue-closed`, dropped when the run stops. */
  private readonly _runToasts = new RunToastQueue((message) => this.showToast(message))

  /** Their button does something in the game that is open. */
  private readonly _acting = new Set<Adw.Toast>()

  /** Those that no overlay has yet, see {@link addToast}, and the one they wait for; `null` for the end of a question. */
  private readonly _waiting = new Map<Adw.Toast, Adw.ToastOverlay | null>()
  /** Those in a dialog, and its place for them. */
  private readonly _inDialog = new Map<Adw.Toast, Adw.ToastOverlay>()
  /** What a toast says, to break its lines anew at a place with another width. */
  private readonly _lines = new WeakMap<Adw.Toast, { readonly text: string; readonly narrow: number }>()

  /** Built with the first look at it: the overlays are there only after the template. */
  private _messages: MapMessages | null = null
  private get _mapMessages(): MapMessages {
    if (!this._messages) {
      const { kept, toast, top } = this._host.overlays()
      this._messages = new MapMessages([kept, toast], top, this._host.map, () => this._raiseQuestions())
    }
    return this._messages
  }

  /** The toasts with an Undo in them, and the one rule for all of these. */
  private readonly _undoToasts = new UndoToasts<Adw.Toast>({
    page: () => this._host.page(),
    thing: () => this._host.thing(),
    later: (ms, then) => {
      GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
        then()
        return GLib.SOURCE_REMOVE
      })
    },
  })

  /** `host` is asked late: the overlays are there only after the template. */
  constructor(
    private readonly _window: ToastWindow,
    private readonly _host: ToastHost,
  ) {}

  /** Say something in passing. */
  showToast(message: string): Adw.Toast {
    const toast = this.plainToast(message)
    this.addToast(toast)
    return toast
  }

  /**
   * Say something with one thing to do about it. `seconds`: how long, 0 until it is
   * answered or put aside. To be known here: a toast on screen does not take a new time.
   */
  offer(words: string, buttonLabel: string, onChosen: () => void, seconds = 5, isAnswer = false): Adw.Toast {
    const toast = new Adw.Toast({ title: words, buttonLabel, useMarkup: false, timeout: seconds })
    if (isAnswer) toast.set_priority(Adw.ToastPriority.HIGH)
    this._wrapOnPhone(toast, words, buttonLabel.length > LONG_BUTTON ? 9 : 14)
    toast.connect('button-clicked', () => {
      this._chosen.add(toast)
      toast.dismiss()
      onChosen()
    })
    this._acting.add(toast)
    this.addToast(toast)
    // `addToast` puts it at the top already after a stroke at the bottom.
    if (seconds === 0 && this._mapMessages.place === null) this._questions.add(toast)
    return toast
  }

  /** The same after a tap that asks: it does not wait behind what was said before. */
  answer(words: string, buttonLabel: string, onChosen: () => void): Adw.Toast {
    return this.offer(words, buttonLabel, onChosen, undefined, true)
  }

  /** Somebody took what they offer. */
  private readonly _chosen = new WeakSet<Adw.Toast>()

  /** Do `next` once an {@link offer} is over and nobody took it; at once where that is so already. */
  whenNotTaken(toast: Adw.Toast, next: () => void): void {
    const go = () => {
      if (this._moving !== toast && !this._chosen.has(toast)) next()
    }
    if (this.isUp(toast)) toast.connect('dismissed', go)
    else go()
  }

  /** Those that stay until they are answered, at the usual place. */
  private readonly _questions = new Set<Adw.Toast>()
  /** They ask for a tap on the map, so they leave it free. */
  private readonly _besideMap = new WeakSet<Adw.Toast>()
  private _isMapAsked = false
  /** Where each one was put last. */
  private readonly _placed = new WeakMap<Adw.Toast, Adw.ToastOverlay>()

  /** What `say` says asks for a tap on the map. */
  askForMap<T>(say: () => T): T {
    this._isMapAsked = true
    try {
      return say()
    } finally {
      this._isMapAsked = false
    }
  }

  /** The sheet of the phone was opened: what lies on its tabs goes to where they are not. */
  sheetMoved(): void {
    if (this._window.get_visible_dialog() || this._host.map.sheet() === 'peek') return
    for (const toast of [...this._liveToasts]) {
      const place = this._placeOf(toast)
      const now = this._placed.get(toast)
      if (now && place && now !== place && !this._keptToasts.has(toast)) this._move(toast, place)
    }
  }

  /** On the way from one place to the other: it is taken away and is not over. */
  private _moving: Adw.Toast | null = null

  /** One that came before the first stroke would lie there for as long as somebody paints. */
  private _raiseQuestions(): void {
    for (const toast of [...this._questions]) this._move(toast, this._host.overlays().top)
  }

  /** Another dialog is in front, or none: what was said in the one before would go with it. */
  dialogChanged(): void {
    const place = this._place()
    if (!place) return
    const waiting = [...this._waiting].flatMap(([toast, one]) => (one ? [] : [toast]))
    const behind = [...this._inDialog].flatMap(([toast, one]) => (one === place ? [] : [toast]))
    for (const toast of [...waiting, ...behind])
      this._move(toast, this._keptToasts.has(toast) ? this._placeOfKept() : (this._placeOf(toast) ?? place))
  }

  private _move(toast: Adw.Toast, place: Adw.ToastOverlay): void {
    if (!this._waiting.delete(toast)) {
      this._moving = toast
      toast.dismiss()
      this._moving = null
      // The old widget is still fading, and the new one takes the words at once.
      takeOut(toast.get_custom_title())
    }
    this._inDialog.delete(toast)
    const title = toast.get_custom_title()
    const lines = this._lines.get(toast)
    if (lines && title instanceof Gtk.Label) title.set_max_width_chars(this._charsOfLine(lines.narrow))
    // Not from `dismissed`: libadwaita forgets the new place of the toast right after that.
    this._put(toast, place)
  }

  /**
   * A sentence that has to be read: in full on a phone too, and before other toasts.
   * `narrow`: the characters of a line on a phone; the longer the button, the fewer.
   */
  showNotice(
    message: string,
    button?: { label: string; press: () => void },
    narrow = button ? 18 : 24,
    seconds = 10,
  ): Adw.Toast {
    const toast = new Adw.Toast({ timeout: seconds, priority: Adw.ToastPriority.HIGH })
    this._wrap(toast, message, narrow).add_css_class('heading')
    if (button) {
      toast.set_button_label(button.label)
      this._acting.add(toast)
      toast.connect('button-clicked', () => {
        toast.dismiss()
        button.press()
      })
    }
    this.addToast(toast)
    return toast
  }

  /** The connection broke, or somebody is back: only the last such message is true. */
  showSessionNotice(message: string, button?: { label: string; press: () => void }): void {
    this.about(Matter.Session, () => this.showNotice(message, button, button && 14), { outlivesGame: true })
  }

  /** What a friend did here; it stands where {@link showSessionNotice} has its messages. */
  showFriendsDeed(message: string, button?: { label: string; press: () => void }): Adw.Toast {
    return this.about(Matter.Session, () => this.showNotice(message, button, button && 14))
  }

  /** Whether what it says can still be read. */
  isUp(toast: Adw.Toast | null): boolean {
    return toast !== null && this._liveToasts.has(toast)
  }

  /** “The connection broke” is not true any more once somebody is back. */
  dismissSessionNotice(): void {
    this.settle(Matter.Session)
  }

  /** Those who wait for the next run; `null` = nobody waits any more. */
  sayWhoWaits(words: string | null): void {
    if (words === null) this.settle(Matter.WhoWaits)
    else this.about(Matter.WhoWaits, () => this.showNotice(words))
  }

  /** Say something of `matter` in place of what was said of it before, see {@link Matters}. */
  about(matter: Matter, show: () => Adw.Toast, life?: MatterLife): Adw.Toast {
    const toast = this._matters.say(matter, show, life)
    if (life?.outlivesGame) this._acting.delete(toast)
    return toast
  }

  /** What was said of these is not true any more. */
  settle(...matters: readonly Matter[]): void {
    this._matters.settle(...matters)
  }

  /** The page that was open and the store may both say it of one thing: that is one message with all the words. */
  sayGone(name: string, words: string, byPeer: boolean): void {
    const last = this._lastGone
    const isSame = byPeer && last?.name === name && this._liveToasts.has(last.toast)
    const all = isSame ? [...new Set([last.words, words])].filter(Boolean).join('\n') : words
    // It may still be there: a page says it before the store has done it.
    const fewest = this._host.thingsCalled(name)
    this._lastGone = { name, words: all, toast: this._goneNotice(name, all, byPeer), fewest }
    // After the newer one, see `Matters`.
    if (isSame) last.toast.dismiss()
  }

  /** Somebody brought back what the last {@link sayGone} was about. The words typed into it are still nowhere else. */
  private _checkGone(): void {
    const last = this._lastGone
    if (!last?.name || !this.isUp(last.toast)) return
    const count = this._host.thingsCalled(last.name)
    if (count <= last.fewest) {
      last.fewest = count
      return
    }
    this._lastGone = null
    this.takeAway(last.toast)
    const message = _('“%s” is back').replace('%s', () => last.name)
    if (last.words) this.showLostWords(message, last.words, 0)
    else this.showToast(message)
  }

  private _goneNotice(name: string, words: string, byPeer: boolean): Adw.Toast {
    const parts = byPeer ? [this._host.peerName() ?? _('Somebody'), name] : [name]
    const sentence = byPeer
      ? name
        ? // Translators: who removed it, and the name of a thing, person, task or layer that was open here.
          _('%s removed “%s”.')
        : // Translators: %s is who removed it.
          _('%s removed what you had open.')
      : name
        ? _('“%s” is gone.')
        : _('What you were writing in is gone.')
    const message = fillPlaceholders(sentence, ...parts)
    if (!words) return this.showNotice(message)
    // Until it is answered: these words are nowhere else.
    return this.showLostWords(message, words, 0)
  }

  /** Words a person typed that are stored nowhere, to be copied. */
  showLostWords(message: string, words: string, seconds?: number): Adw.Toast {
    const toast = this.showNotice(message, this._copyButton(words), 12, seconds)
    // They are nowhere else, whatever is open.
    this._acting.delete(toast)
    return toast
  }

  private _copyButton(words: string): { label: string; press(): void } {
    // Translators: the button of a message; it copies words that could not be stored.
    return { label: _('Copy my words'), press: () => this._window.get_clipboard().set(words) }
  }

  /** The way back to an unbroken copy of a shipped game. */
  showStartFreshToast(message: string, startFresh: () => void): Adw.Toast {
    const toast = new Adw.Toast({
      // A plain title is cut off on a phone.
      customTitle: new Gtk.Label({ label: message, wrap: true, maxWidthChars: 12, xalign: 0, cssClasses: ['heading'] }),
      buttonLabel: _('Start fresh'),
      timeout: 10,
    })
    toast.connect('button-clicked', () => {
      // A toast button does not close its toast: it would cover what happened next.
      toast.dismiss()
      startFresh()
    })
    this.addToast(toast)
    return toast
  }

  /**
   * A toast with an Undo button, see {@link UndoToasts} for its rule. The
   * destructive flows in the redesign ask nothing first and answer
   * afterwards, so this toast IS the confirmation.
   */
  showUndoToast(
    message: string,
    offer: UndoOffer,
    life = UndoLife.Toast,
    seconds = 5,
    buttonLabel = _('Undo'),
  ): Adw.Toast {
    const show = (press: () => void) => {
      const toast = new Adw.Toast({ title: message, buttonLabel, useMarkup: false, timeout: seconds })
      this._wrapOnPhone(toast, message, buttonLabel.length > LONG_BUTTON ? 9 : 14)
      toast.connect('button-clicked', press)
      this.addToast(toast)
      return toast
    }
    return this._undoToasts.offer(offer, show, life)
  }

  showWrappingUndoToast(text: string, offer: UndoOffer): void {
    this._wrap(this.showUndoToast(text, offer, UndoLife.Toast, 10), text, 14)
  }

  /**
   * What can still be taken back, the newest last: the strokes over the tiles of
   * a sheet (`''`), and what was removed from each thing, by its id.
   */
  private readonly _strokes = new Map<string, Stroke[]>()
  /** The message about the newest of each. */
  private readonly _strokeToasts = new Map<string, Adw.Toast>()

  /**
   * One stroke changed tiles of a sheet, and with them every map: its Undo stays
   * as long as that of a delete. One message at a time, or ten strokes would be
   * ten messages to close. After its Undo comes that of the stroke before. The
   * same for what is removed from one thing of the Library, `of` which it is:
   * those stay with the page of that thing, so an Undo never goes on in another
   * one, which nobody looks at, and is there again when somebody comes back.
   */
  showStroke(words: string, offer: UndoOffer, of = ''): void {
    for (const [other, toast] of [...this._strokeToasts])
      if (other !== of && other !== BUILT) this._undoToasts.putAway(toast)
    this._addStroke({ words, offer }, of)
  }

  /** What an assistant built, the same way: the newest of it, and the one before once that was taken back. */
  showBuilt(words: string, offer: UndoOffer, show: () => void): void {
    this._addStroke({ words, offer, show }, BUILT)
  }

  private _addStroke(stroke: Stroke, of: string): void {
    this._strokes.set(of, [...(this._strokes.get(of) ?? []), stroke].slice(-MAX_STROKES))
    this._offerNewestStroke(of)
  }

  private _offerNewestStroke(of: string): void {
    const older = this._strokeToasts.get(of)
    const strokes = (this._strokes.get(of) ?? []).filter(({ offer }) => offer.left())
    this._strokes.set(of, strokes)
    const newest = strokes.at(-1)
    if (!newest) {
      older?.dismiss()
      return
    }
    const undo = () => {
      this._strokes.set(
        of,
        (this._strokes.get(of) ?? []).filter((stroke) => stroke !== newest),
      )
      newest.offer.undo()
      this._offerNewestStroke(of)
    }
    this.showDeleted(
      newest.words,
      { left: () => newest.offer.left(), undo },
      (toast) => {
        this._strokeToasts.set(of, toast)
        if (newest.show) this._addShow(toast, newest.words, newest.show)
        toast.connect('dismissed', () => {
          if (this._strokeToasts.get(of) === toast && this._moving !== toast) this._strokeToasts.delete(of)
        })
      },
      of && of !== BUILT ? UndoLife.KeptByThing : UndoLife.Kept,
      true,
    )
    // After the newer one, see `Matters`.
    older?.dismiss()
  }

  /**
   * Something was deleted, and this is the way back, see {@link UndoToasts}. `shown` hears of its toast, also on the way back to the page.
   * `inDialog`: over the open dialog, and in the window once that is closed.
   */
  showDeleted(
    message: string,
    offer: UndoOffer,
    shown?: (toast: Adw.Toast) => void,
    life: UndoLife.Kept | UndoLife.KeptByThing | UndoLife.Page = UndoLife.Kept,
    inDialog = false,
  ): void {
    this._undoToasts.offer(
      offer,
      (press) => {
        const toast = new Adw.Toast({
          title: message,
          buttonLabel: _('Undo'),
          useMarkup: false,
          timeout: 0,
          // The newest is in front, the ones before it come back after it.
          priority: Adw.ToastPriority.HIGH,
        })
        this._wrapOnPhone(toast, message, 14)
        toast.connect('button-clicked', press)
        this._keptToasts.add(toast)
        toast.connect('dismissed', () => {
          if (this._moving === toast) return
          this._keptToasts.delete(toast)
          this.liftToasts()
        })
        this.addToast(toast, inDialog ? this._placeOfKept() : this._host.overlays().kept)
        this.liftToasts()
        shown?.(toast)
        return toast
      },
      life,
    )
  }

  /** A message of the run that is on: not over the text box in the game. */
  showRunToast(message: string, show?: (message: string) => Adw.Toast): void {
    this._runToasts.push(message, this._host.isTextBoxOpen(), show)
  }

  /** A message of the run that waits for the next text box to close, for it is about to open. */
  showAfterTextBox(message: string): void {
    this._runToasts.push(message, true)
  }

  textBoxClosed(): void {
    this._runToasts.flush()
  }

  /** The run ended or begins anew: what it had to say is about a game that is gone. */
  runEnded(): void {
    this._runToasts.clear()
  }

  /** Something changed: an Undo that does not fit any more goes, and what is settled by it. */
  somethingChanged(): void {
    this._undoToasts.refresh()
    this._matters.refresh()
    this._checkGone()
  }

  /** Another page is open: an Undo of the page before goes with it, or comes back on the way back. */
  pageMoved(): void {
    this._undoToasts.moved()
  }

  /** Another project: what was said is not about that one, and no button may reach into it. */
  gameChanged(): void {
    this._matters.gameChanged()
    for (const toast of [...this._acting]) this.takeAway(toast)
    this.clearUndo()
  }

  /** No Undo may reach into another project. */
  clearUndo(): void {
    this._strokes.clear()
    this._undoToasts.clear()
  }

  /** Listen to the strokes on the map for as long as `signals` do. */
  followMap(signals: SignalScope): void {
    this._mapMessages.follow(signals)
  }

  /** The map page was opened or left. */
  syncMap(): void {
    this._mapMessages.sync()
  }

  /** Close every toast on screen — `win.dismiss-toasts`. */
  dismissToasts(): void {
    for (const toast of [...this._liveToasts]) this.takeAway(toast)
  }

  /** What `toast` says is over. libadwaita dismisses only a toast that an overlay has, and one can still wait for it. */
  takeAway(toast: Adw.Toast): void {
    if (this._waiting.delete(toast)) this._forget(toast)
    else toast.dismiss()
  }

  private _forget(toast: Adw.Toast): void {
    this._liveToasts.delete(toast)
    this._acting.delete(toast)
    this._questions.delete(toast)
    this._inDialog.delete(toast)
    this._matters.closed(toast)
  }

  /** On a phone the three destinations are tabs at the bottom, and World has the bar of the picked map above them. */
  liftToasts(): void {
    const { toast, kept } = this._host.overlays()
    const { tabs, mapBar, pageEndsThere, chosenBar } = this._host.barsBelow()
    const isOneKept = this._keptToasts.size > 0
    for (const [name, wanted, overlays] of [
      ['above-tabs', tabs, [toast, kept]],
      ['above-map-bar', mapBar, [toast, kept]],
      ['at-page-end', pageEndsThere, [toast, kept]],
      ['above-chosen', chosenBar, [toast, kept]],
      ['above-kept', isOneKept, [toast]],
      ['keeps-one', isOneKept, [kept]],
    ] as const) {
      for (const overlay of overlays) {
        if (wanted) overlay.add_css_class(name)
        else overlay.remove_css_class(name)
      }
    }
  }

  /** Where a toast can be read and pressed: in the open dialog, which covers all the others. `null` under a question. */
  private _place(): Adw.ToastOverlay | null {
    const dialog = this._window.get_visible_dialog()
    return dialog ? messagesOf(dialog) : (this._mapMessages.place ?? this._host.overlays().toast)
  }

  /** The same for this message. */
  private _placeOf(toast: Adw.Toast): Adw.ToastOverlay | null {
    const isBesideMap = this._besideMap.has(toast) && !this._window.get_visible_dialog()
    return (isBesideMap ? this._mapMessages.placeBesideMap : null) ?? this._place()
  }

  /** The same for the Undo of a delete: in the window it lies below all the others. */
  private _placeOfKept(): Adw.ToastOverlay {
    const dialog = this._window.get_visible_dialog()
    return (dialog && messagesOf(dialog)) ?? this._host.overlays().kept
  }

  /**
   * Show a toast where it can be read; `overlay` is for one that stays, and can wait behind a dialog.
   * It has to be there after the dialog too, see {@link dialogChanged}.
   */
  addToast(toast: Adw.Toast, overlay?: Adw.ToastOverlay): void {
    // Else it would wait behind one that stays, and nobody would read it.
    const doesOneStay = [...this._liveToasts].some((one) => one.get_timeout() === 0 && !this._keptToasts.has(one))
    if (doesOneStay) toast.set_priority(Adw.ToastPriority.HIGH)
    this._liveToasts.add(toast)
    keepWords(toast)
    toast.connect('dismissed', () => {
      if (this._moving === toast) return
      this._forget(toast)
      this._undoToasts.closed(toast)
    })
    if (this._isMapAsked) this._besideMap.add(toast)
    this._put(toast, overlay ?? this._placeOf(toast))
  }

  /**
   * Hand a toast to the overlay only once it has an allocation. A toast
   * queued before the first layout (the AI-assistant cue fires during
   * startup) is measured against a width of 0 minus its margins, which
   * GTK reports as a negative `for_size` CRITICAL and negative allocations.
   */
  private _put(toast: Adw.Toast, overlay: Adw.ToastOverlay | null): void {
    if (!overlay) {
      this._waiting.set(toast, null)
      return
    }
    this._placed.set(toast, overlay)
    const { top, toast: usual, kept } = this._host.overlays()
    if (overlay === top) this._questions.delete(toast)
    if (![top, usual, kept].includes(overlay)) this._inDialog.set(toast, overlay)
    if (overlay.get_width() > 0) {
      overlay.add_toast(toast)
      return
    }
    this._waiting.set(toast, overlay)
    overlay.add_tick_callback(() => {
      if (this._waiting.get(toast) !== overlay) return GLib.SOURCE_REMOVE
      if (overlay.get_width() <= 0) return GLib.SOURCE_CONTINUE
      this._waiting.delete(toast)
      overlay.add_toast(toast)
      return GLib.SOURCE_REMOVE
    })
  }

  /** Plain text: messages carry names a person or a peer typed. */
  plainToast(title: string): Adw.Toast {
    const toast = new Adw.Toast({ title, timeout: 3, useMarkup: false })
    this._wrapOnPhone(toast, title, 24)
    return toast
  }

  /** A toast's own title is one line, and a phone cuts it off. */
  private _wrapOnPhone(toast: Adw.Toast, text: string, narrow: number): void {
    // 0: not on screen yet, so nobody knows how wide it will be.
    const width = this._width()
    if (width > 0 && width < PHONE_WIDTH) this._wrap(toast, text, narrow)
  }

  /** Of what a toast lies on. */
  private _width(): number {
    const window = this._window.get_width()
    const dialog = this._window.get_visible_dialog()
    const isInDialog = dialog && messagesOf(dialog)
    return isInDialog && dialog.get_content_width() > 0 ? Math.min(window, dialog.get_content_width()) : window
  }

  /**
   * A toast's own title is one line and cuts off on a phone; a wide window has room for one line.
   * The toast takes its height from this width: wider than `narrow`, and a phone cuts the last line off.
   */
  private _wrap(toast: Adw.Toast, text: string, narrow: number): Gtk.Label {
    const title = new Gtk.Label({ label: text, wrap: true, xalign: 0, maxWidthChars: this._charsOfLine(narrow) })
    this._lines.set(toast, { text, narrow })
    toast.set_custom_title(title)
    return title
  }

  /** A second button, for a toast has one: beside the words, or below them on a phone. */
  private _addShow(toast: Adw.Toast, text: string, show: () => void): void {
    const label = this._wrap(toast, text, 14)
    const isPhone = this._width() < PHONE_WIDTH
    const box = new Gtk.Box({
      orientation: isPhone ? Gtk.Orientation.VERTICAL : Gtk.Orientation.HORIZONTAL,
      spacing: isPhone ? 0 : 12,
    })
    const button = new Gtk.Button({ label: _('Show me'), cssClasses: ['flat'], halign: Gtk.Align.START })
    button.connect('clicked', () => show())
    toast.set_custom_title(box)
    box.append(label)
    box.append(button)
  }

  private _charsOfLine(narrow: number): number {
    return this._width() < PHONE_WIDTH ? Math.floor(narrow / letterScale()) : 48
  }
}
