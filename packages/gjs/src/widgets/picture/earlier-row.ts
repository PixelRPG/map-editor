import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import type { Picture } from '@pixelrpg/drawing'
import { gettext as _, pgettext } from 'gettext'

import { discardChildren, signalsOf } from '../../utils/discard.ts'
import Template from './earlier-row.blp'
import { SmallPicture } from './small-picture.ts'

/** The longest side of a picture in the row. */
const SIDE = 48

const BY_KEY: Readonly<Record<string, number>> = { Left: -1, Up: -1, Right: 1, Down: 1 }

export interface EarlierCard {
  readonly id: string
  readonly name: string
  readonly picture: Picture
  /** What it is worn on. */
  readonly below: Picture | null
}

export interface EarlierRowSignals extends Adw.Bin.SignalSignatures {
  /** This one is to lie on the paper; an empty `id` for none of them. */
  chosen: (id: string) => void
  take: () => void
  close: () => void
}

/** The versions of a picture to choose from. It only shows and asks; `EarlierBeside` knows what they are. */
export class EarlierRow extends Adw.Bin {
  declare _top: Gtk.Grid
  declare _take_button: Gtk.Button
  declare _close_button: Gtk.Button
  declare _scroll: Gtk.ScrolledWindow
  declare _cards: Gtk.Box
  declare _nothing: Gtk.Label

  private _buttons: ReadonlyMap<string, Gtk.ToggleButton> = new Map()
  private _isSetting = false
  private _isColumn = false

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgEarlierRow',
        Template,
        InternalChildren: ['top', 'take_button', 'close_button', 'scroll', 'cards', 'nothing'],
        Properties: {
          // One below the other, where the page has a column for them.
          'is-column': GObject.ParamSpec.boolean('is-column', null, null, GObject.ParamFlags.READWRITE, false),
        },
        Signals: { chosen: { param_types: [GObject.TYPE_STRING] }, take: {}, close: {} },
      },
      EarlierRow,
    )
  }

  declare connect: GObject.SignalMethods<this, EarlierRowSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, EarlierRowSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, EarlierRowSignals>['emit']

  constructor(params: Partial<Adw.Bin.ConstructorProps> = {}) {
    super(params)
    const signals = signalsOf(this)
    signals.connect(this._take_button, 'clicked', () => this.emit('take'))
    signals.connect(this._close_button, 'clicked', () => this.emit('close'))
    const keys = new Gtk.EventControllerKey({ propagationPhase: Gtk.PropagationPhase.CAPTURE })
    signals.connect(keys, 'key-pressed', (_k: unknown, key: number) => this._onKey(Gdk.keyval_name(key) ?? ''))
    this._cards.add_controller(keys)
  }

  get isColumn(): boolean {
    return this._isColumn ?? false
  }

  set isColumn(isColumn: boolean) {
    if (this.isColumn === isColumn) return
    this._isColumn = isColumn
    const { VERTICAL, HORIZONTAL } = Gtk.Orientation
    this._cards.set_orientation(isColumn ? VERTICAL : HORIZONTAL)
    for (const button of this._buttons.values()) this._lay(button)
    const [along, across] = [Gtk.PolicyType.AUTOMATIC, Gtk.PolicyType.NEVER]
    this._scroll.set_policy(isColumn ? across : along, isColumn ? along : across)
    this._scroll.set_vexpand(isColumn)
    // Beside the heading there is no room for it in a narrow column.
    this._top.remove(this._take_button)
    if (isColumn) this._top.attach(this._take_button, 0, 1, 3, 1)
    else this._top.attach(this._take_button, 1, 0, 1, 1)
    this.notify('is-column')
  }

  setCards(cards: readonly EarlierCard[]): void {
    discardChildren(this._cards)
    let group: Gtk.ToggleButton | null = null
    const buttons = new Map<string, Gtk.ToggleButton>()
    for (const card of cards) {
      const button = this._cardOf(card)
      if (group) button.set_group(group)
      group ??= button
      buttons.set(card.id, button)
      this._cards.append(button)
    }
    this._buttons = buttons
    this._scroll.set_visible(cards.length > 0)
    this._nothing.set_visible(cards.length === 0)
    this._take_button.set_visible(cards.length > 0)
  }

  /** Whether the keys go through them now. */
  get isInHand(): boolean {
    return this._cards.get_focus_child() !== null
  }

  /** Where the keys go through them. */
  focusCard(): void {
    const button = [...this._buttons.values()].find((one) => one.get_active()) ?? this._buttons.values().next().value
    ;(button ?? this._close_button).grab_focus()
  }

  setChosen(id: string | null): void {
    this._isSetting = true
    for (const [one, button] of this._buttons) button.set_active(one === id)
    this._isSetting = false
  }

  setTake({ isPart, canTake }: { readonly isPart: boolean; readonly canTake: boolean }): void {
    this._take_button.set_label(isPart ? _('Take this part') : pgettext('proposal', 'Take'))
    this._take_button.set_sensitive(canTake)
  }

  private _cardOf({ id, name, picture, below }: EarlierCard): Gtk.ToggleButton {
    const small = new SmallPicture(undefined, { cssClasses: ['earlier-picture'] })
    small.setSide(SIDE)
    small.setLayers(picture, below, null)
    const box = new Gtk.Box({ spacing: 4 })
    box.append(small)
    box.append(new Gtk.Label({ label: name, xalign: 0, cssClasses: ['caption'] }))
    const button = new Gtk.ToggleButton({ child: box, cssClasses: ['flat', 'earlier-card'] })
    button.update_property([Gtk.AccessibleProperty.LABEL], [name])
    this._lay(button)
    signalsOf(button).connect(button, 'toggled', () => {
      if (this._isSetting) return
      if (button.get_active()) this.emit('chosen', id)
      else if (![...this._buttons.values()].some((one) => one.get_active())) this.emit('chosen', '')
    })
    return button
  }

  private _lay(button: Gtk.ToggleButton): void {
    const { VERTICAL, HORIZONTAL } = Gtk.Orientation
    const box = button.get_child()
    if (!(box instanceof Gtk.Box)) return
    box.set_orientation(this._isColumn ? HORIZONTAL : VERTICAL)
    const name = box.get_last_child()
    // In a row two lines would cost the picture on the paper their height.
    if (name instanceof Gtk.Label) name.set_wrap(this._isColumn)
  }

  private _onKey(name: string): boolean {
    const all = [...this._buttons.values()]
    if (name === 'Return' || name === 'KP_Enter') {
      if (this._take_button.get_sensitive()) this.emit('take')
      return true
    }
    const by = BY_KEY[name.replace('KP_', '')]
    if (!by) return false
    const at = all.findIndex((one) => one.get_active())
    // The first key lays down the one that has the focus.
    const next = at < 0 ? all.find((one) => one.is_focus()) : all[at + by]
    next?.set_active(true)
    next?.grab_focus()
    return true
  }
}

GObject.type_ensure(EarlierRow.$gtype)
