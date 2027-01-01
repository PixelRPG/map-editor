import Adw from '@girs/adw-1'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import type { Picture } from '@pixelrpg/drawing'
import { gettext as _, pgettext } from 'gettext'

import { signalsOf } from '../../utils/discard.ts'
import Template from './proposal-card.blp'
import { SmallPicture } from './small-picture.ts'

/** The longest side of the picture beside the words. A larger one stands above them. */
const BESIDE = 64

/** What the card shows. */
export interface CardWords {
  readonly why: string
  /** What somebody said would be different, `null` before that. */
  readonly wish: string | null
  /** Whether a part of the picture is marked, so only that is taken. */
  readonly isPart: boolean
  /** Whether there is something to take: the marked part may be one the proposal leaves as it is. */
  readonly canTake: boolean
  /** What else changes when it is taken, `null` for nothing. */
  readonly scope: string | null
}

export interface ProposalCardSignals extends Adw.Bin.SignalSignatures {
  take: () => void
  different: () => void
  no: () => void
  again: () => void
  /** The proposal is to be seen on the paper, or not any more. */
  compared: (isShown: boolean) => void
}

/** A proposal beside the picture it is for. It only shows and asks; `ProposalBeside` knows what it is about. */
export class ProposalCard extends Adw.Bin {
  declare _question: Gtk.Box
  declare _picture_button: Gtk.ToggleButton
  declare _heading: Gtk.Label
  declare _why: Gtk.Label
  declare _scope: Gtk.Label
  declare _take_button: Gtk.Button
  declare _different_button: Gtk.Button
  declare _no_button: Gtk.Button
  declare _no_line: Gtk.Box
  declare _again_button: Gtk.Button

  private readonly _small = new SmallPicture()
  private _pictureSize = BESIDE

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgProposalCard',
        Template,
        InternalChildren: [
          ...['question', 'picture_button', 'heading', 'why', 'scope'],
          ...['take_button', 'different_button', 'no_button'],
          ...['no_line', 'again_button'],
        ],
        Properties: {
          // The longest side of the picture: large, and above the words, where the page has a column for it.
          'picture-size': GObject.ParamSpec.int(
            'picture-size',
            null,
            null,
            GObject.ParamFlags.READWRITE,
            1,
            512,
            BESIDE,
          ),
        },
        Signals: { take: {}, different: {}, no: {}, again: {}, compared: { param_types: [GObject.TYPE_BOOLEAN] } },
      },
      ProposalCard,
    )
  }

  declare connect: GObject.SignalMethods<this, ProposalCardSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, ProposalCardSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, ProposalCardSignals>['emit']

  constructor(params: Partial<Adw.Bin.ConstructorProps> = {}) {
    super(params)
    this._small.setSide(BESIDE)
    this._picture_button.set_child(this._small)
    const signals = signalsOf(this)
    signals.connect(this._take_button, 'clicked', () => this.emit('take'))
    signals.connect(this._different_button, 'clicked', () => this.emit('different'))
    signals.connect(this._no_button, 'clicked', () => this.emit('no'))
    signals.connect(this._again_button, 'clicked', () => this.emit('again'))
    signals.connect(this._picture_button, 'toggled', () => this.emit('compared', this._picture_button.get_active()))
  }

  get pictureSize(): number {
    return this._pictureSize ?? BESIDE
  }

  set pictureSize(size: number) {
    if (this.pictureSize === size) return
    this._pictureSize = size
    const isAbove = size > BESIDE
    this._question.set_orientation(isAbove ? Gtk.Orientation.VERTICAL : Gtk.Orientation.HORIZONTAL)
    // In a narrow column the words would stand in four short lines beside their button.
    this._no_line.set_orientation(this._question.get_orientation())
    this._small.setSide(size)
    this.notify('picture-size')
  }

  /** How the picture would look, on what it is worn on: a hat alone says little. */
  setPicture(picture: Picture, below: Picture | null = null): void {
    this._small.setLayers(picture, below, null)
  }

  setWords({ why, wish, isPart, canTake, scope }: CardWords): void {
    // Translators: %s is what the person wrote for the assistant, "The roof in blue".
    const said = _('You said: “%s”')
    // In the place of the reason, or a phone has no room for the picture.
    this._why.set_label(wish === null ? why : said.replace('%s', () => wish))
    // Another line stands below, and both have to fit.
    this._why.set_lines(wish === null && scope === null ? 3 : 2)
    this._why.set_tooltip_text(this._why.get_label())
    // In one place, or a phone has no room for both. Who said something knows whose proposal it is.
    this._heading.set_label(wish === null ? _('The assistant proposes this') : _('The assistant reads it next time.'))
    this._scope.set_label(scope ?? '')
    this._scope.set_visible(scope !== null)
    // Translators: a button: the marked part of a proposed picture is taken, the rest is not.
    const part = _('Take this part')
    this._take_button.set_label(isPart ? part : pgettext('proposal', 'Take'))
    this._take_button.set_sensitive(canTake)
  }

  /** The proposal, the one line after a no, or nothing. */
  setView(what: 'question' | 'no' | null): void {
    this._question.set_visible(what === 'question')
    this._no_line.set_visible(what === 'no')
    this.set_visible(what !== null)
  }

  setCompared(isShown: boolean): void {
    this._picture_button.set_active(isShown)
  }
}

GObject.type_ensure(ProposalCard.$gtype)
