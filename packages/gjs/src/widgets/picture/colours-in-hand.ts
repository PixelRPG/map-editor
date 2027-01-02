import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { type Colour, type ColourRamp, RAMP_LENGTH, rampAround } from '@pixelrpg/drawing'
import { gettext as _ } from 'gettext'

import { chooseColour } from '../../utils/choose-colour.ts'
import { discardWhenClosed, signalsOf } from '../../utils/discard.ts'
import { ColourRows, colourWords } from './colour-rows.ts'

/** The game's red, neither dark nor light: something one sees on the paper at once. */
const FIRST_COLOUR = { ramp: 0, shade: 2 }

/** What the colours need of the page they are on. */
export interface ColoursHost {
  readonly page: Gtk.Widget
  /** The shades of the colour in hand, in the row of a phone. */
  readonly near: ColourRows
  readonly all: ColourRows
  /** Opens all of them where only the row has room. */
  readonly allButton: Gtk.Button
  /** Another colour is in hand, or the same one was taken again. */
  taken(): void
}

/** The colour somebody draws with, the one before it, and all there are to choose from. */
export class ColoursInHand {
  private _ramp: ColourRamp
  private _colour: Colour
  private _before: Colour
  /** The ramp that stands in the row. */
  private _inRow: ColourRamp | null = null

  constructor(
    private readonly _host: ColoursHost,
    private _ramps: readonly ColourRamp[],
  ) {
    this._ramp = _ramps[FIRST_COLOUR.ramp]
    this._colour = this._ramp.colours[FIRST_COLOUR.shade]
    this._before = _ramps.at(-1)?.colours[0] ?? this._colour
    const { page, near, all, allButton } = _host
    const signals = signalsOf(page)
    for (const rows of [near, all]) {
      signals.connect(rows, 'colour-chosen', (_r: ColourRows, colour: Colour) => this.take(colour))
    }
    signals.connect(allButton, 'clicked', () => this._presentAll())
    this._show()
  }

  get colour(): Colour {
    return this._colour
  }

  take(colour: Colour): void {
    if (colour !== this._colour) this._before = this._colour
    this._colour = colour
    if (!this._ramp.colours.includes(colour)) this._ramp = this._rampOf(colour) ?? this._addRamp(colour)
    this._show()
    this._host.taken()
  }

  takeBefore(): void {
    this.take(this._before)
  }

  /** The shade at this place, from dark to light. Answers whether there is one. */
  takeShade(at: number): boolean {
    const colour = this._ramp.colours[at]
    if (!colour) return false
    this.take(colour)
    return true
  }

  /** So many shades lighter, or darker below zero, as far as they go. */
  goShade(by: number): void {
    const at = this._ramp.colours.indexOf(this._colour) + by
    this.takeShade(Math.min(RAMP_LENGTH - 1, Math.max(0, at)))
  }

  /** What any colour is called, also one that is not among them. */
  wordsOf(colour: Colour): string {
    return colourWords(this._rampOf(colour) ?? { ...rampAround(colour), colours: [] }, colour)
  }

  async askOwn(): Promise<void> {
    const { page } = this._host
    const chosen = await chooseColour(page, this._colour)
    if (chosen && page.get_root()) this.take(chosen)
  }

  private _rampOf(colour: Colour): ColourRamp | undefined {
    return this._ramps.find(({ colours }) => colours.includes(colour))
  }

  /** A colour from nowhere stands first, with a few shades of it. */
  private _addRamp(colour: Colour): ColourRamp {
    const ramp = rampAround(colour)
    this._ramps = [ramp, ...this._ramps]
    return ramp
  }

  private _show(): void {
    const { near, all } = this._host
    if (this._inRow !== this._ramp) {
      this._inRow = this._ramp
      near.setRamps([this._ramp], this._colour)
    }
    near.setChosen(this._colour)
    all.setRamps(this._ramps, this._colour)
  }

  private _presentAll(): void {
    const dialog = discardWhenClosed(new Adw.Dialog({ title: _('Colours'), contentWidth: 360 }))
    const rows = new ColourRows()
    rows.setRamps(this._ramps, this._colour)
    signalsOf(rows).connect(rows, 'colour-chosen', (_r: ColourRows, colour: Colour) => {
      this.take(colour)
      dialog.close()
    })
    const own = new Gtk.Button({ label: _('Colour of your own…'), heightRequest: 44 })
    signalsOf(own).connect(own, 'clicked', () => {
      dialog.close()
      void this.askOwn()
    })
    const box = new Gtk.Box({
      orientation: Gtk.Orientation.VERTICAL,
      spacing: 12,
      marginStart: 12,
      marginEnd: 12,
      marginBottom: 12,
    })
    box.append(rows)
    box.append(own)
    const view = new Adw.ToolbarView({
      content: new Gtk.ScrolledWindow({
        child: box,
        hscrollbarPolicy: Gtk.PolicyType.NEVER,
        propagateNaturalHeight: true,
      }),
    })
    view.add_top_bar(new Adw.HeaderBar())
    dialog.set_child(view)
    dialog.present(this._host.page)
  }
}
