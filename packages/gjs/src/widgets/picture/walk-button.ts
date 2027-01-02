import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'

import { clockNow, stepsClock } from '../../sprite/moving/clock.ts'
import { inTurn } from '../../sprite/moving/in-turn.ts'
import { whileSeen } from '../../sprite/moving/while-seen.ts'
import { signalsOf } from '../../utils/discard.ts'
import { InGameSign, type InGameView } from './in-game-view.ts'
import type { Moment } from './picture-moves.ts'

/** One picture of a walk, and how long it stays. */
export interface WalkMoment extends Moment {
  /** It is turned round, as the other foot of many figures is. */
  readonly isMirrored?: boolean
}

/** Gives the pictures of a walk as they are now. */
export type ReadWalk = () => readonly WalkMoment[]

const POINTED_AT = Gtk.StateFlags.PRELIGHT | Gtk.StateFlags.FOCUS_VISIBLE

/**
 * Lies over the view of the game and lets the figure in it walk, or the picture
 * move as it does by itself; a tap stops it, and the one somebody draws on stands there. For whoever wants less motion
 * it stands until they tap.
 */
export class WalkButton extends Gtk.Button {
  static {
    GObject.registerClass({ GTypeName: 'PixelRpgWalkButton' }, WalkButton)
  }

  private _view: InGameView | null = null
  private _read: ReadWalk | null = null
  private _walk: readonly WalkMoment[] = []
  private _isOld = true
  /** What the view shows now, `null` for the picture that stands still. */
  private _now: WalkMoment | null = null
  /** When it showed the first picture, by the clock. */
  private _begun = 0
  /** `null` until somebody taps: then the settings of the system say it. */
  private _isWanted: boolean | null = null
  private readonly _seen = whileSeen(this, {
    show: (ms) => this._showAt(ms),
    rest: () => this._put(null),
    isAskedFor: () => this._isWanted === true,
  })

  constructor(params: Partial<Gtk.Button.ConstructorProps> = {}) {
    super({ visible: false, cssClasses: ['flat', 'walk-button'], ...params })
    const signals = signalsOf(this)
    signals.connect(this, 'clicked', () => {
      this._isWanted = !this.isPlaying
      this._goOn()
    })
    signals.connect(this, 'map', () => this._goOn())
    signals.connect(this, 'unmap', () => this._seen.end())
    signals.connect(this.get_settings(), 'notify::gtk-enable-animations', () => this._goOn())
    signals.connect(this, 'state-flags-changed', () => this._showSign())
    signals.onEnd(() => {
      this._seen.end()
      // GJS keeps this button after its page is closed, and would keep the page with it.
      this._read = null
      this._view = null
    })
  }

  get isPlaying(): boolean {
    return this._isWanted ?? this.get_settings().gtk_enable_animations
  }

  /** Whose walk it is, in this view; `null` for a picture that does not walk. */
  setWalk(read: ReadWalk | null, view: InGameView): void {
    this._view = view
    if (read === this._read) return
    this._read = read
    this._isOld = true
    this.set_visible(read !== null)
    this._goOn()
  }

  /** Something was drawn. The pictures are read when the next one is due, once for however many strokes. */
  readAgain(): void {
    this._isOld = true
    // Nothing else is due then, and nobody waits for the next picture.
    if (this._walk.length < 2) stepsClock.look()
  }

  private _goOn(): void {
    this._seen.end()
    const name = this.isPlaying ? _('Pause the movement') : _('Play the movement')
    this.set_tooltip_text(name)
    this.update_property([Gtk.AccessibleProperty.LABEL], [name])
    this._showSign()
    if (!this._read || !this.isPlaying || !this.get_mapped()) {
      this._put(null)
      return
    }
    this._begun = clockNow()
    this._showAt(this._begun)
    this._seen.begin()
  }

  private _showAt(ms: number): number {
    if (this._isOld) this._walk = this._read?.() ?? []
    this._isOld = false
    const turn = inTurn(this._walk, ms - this._begun)
    if (turn?.now !== this._now) this._put(turn?.now ?? null)
    return turn?.untilNext ?? Number.POSITIVE_INFINITY
  }

  private _put(moment: WalkMoment | null): void {
    this._now = moment
    this._view?.setMoment(moment?.picture ?? null, moment?.isMirrored)
  }

  /** A walk that plays has no sign on it, except for whoever points at it. */
  private _showSign(): void {
    const isPointedAt = (this.get_state_flags() & POINTED_AT) !== 0
    const sign = this.isPlaying ? (isPointedAt ? InGameSign.Pause : null) : InGameSign.Play
    this._view?.setSign(this._read ? sign : null)
  }
}

GObject.type_ensure(WalkButton.$gtype)
