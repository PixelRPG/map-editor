import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import type { Colour, HousePart, Picture } from '@pixelrpg/drawing'
import { gettext as _ } from 'gettext'

import { chooseColour } from '../../utils/choose-colour.ts'
import { discardChildren, signalsOf } from '../../utils/discard.ts'
import { appendCard } from '../../utils/flow-cards.ts'
import { fillPlaceholders } from '../../utils/placeholders.ts'
import { SmallPicture } from '../picture/small-picture.ts'

/** The house in one other look. */
export interface LookCard {
  readonly name: string
  readonly picture: Picture
  readonly isChosen: boolean
  /** The maps that show it: it stays as long as they do. */
  readonly maps: readonly string[]
}

/** A part of the house somebody can choose a colour for. */
export interface MixedPart {
  readonly part: HousePart
  /** The house, pale but for this part. */
  readonly picture: Picture
  readonly colour: Colour
}

export interface LooksOnPage {
  readonly cards: readonly LookCard[]
  /** Whether one can choose the colours oneself. */
  readonly canMix: boolean
  /** `null` while nobody does. */
  readonly mixes: readonly MixedPart[] | null
}

const PART_NAMES: Readonly<Record<HousePart, () => string>> = {
  roof: () => _('Roof'),
  wall: () => _('Wall'),
  door: () => _('Door'),
}

const CARD_PX = 60
const MOST_IN_A_ROW = 8

interface LooksRowSignals extends Gtk.Box.SignalSignatures {
  'look-tapped': (at: number) => void
  'own-tapped': () => void
  'colour-taken': (part: string, colour: string) => void
}

/** The colours a house comes in besides the one it is drawn in: each is the house itself, and a tap takes it in or out. */
export class LooksRow extends Gtk.Box {
  private readonly _cards = new Gtk.FlowBox({
    selectionMode: Gtk.SelectionMode.NONE,
    homogeneous: true,
    maxChildrenPerLine: MOST_IN_A_ROW,
    columnSpacing: 6,
    rowSpacing: 6,
  })
  private readonly _stays = new Gtk.Label({ wrap: true, xalign: 0, cssClasses: ['caption'] })
  private readonly _mixing = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6 })
  private readonly _parts = new Gtk.Box({ spacing: 6, homogeneous: true })
  private _looks: Card[] = []
  private _own: Gtk.ToggleButton | null = null
  private _mixed: { readonly part: HousePart; readonly card: Card }[] = []
  private _mixes: readonly MixedPart[] = []

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgLooksRow',
        Signals: {
          'look-tapped': { param_types: [GObject.TYPE_INT] },
          'own-tapped': {},
          'colour-taken': { param_types: [GObject.TYPE_STRING, GObject.TYPE_STRING] },
        },
      },
      LooksRow,
    )
  }

  declare connect: GObject.SignalMethods<this, LooksRowSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, LooksRowSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, LooksRowSignals>['emit']

  constructor(params: Partial<Gtk.Box.ConstructorProps> = {}) {
    super({ orientation: Gtk.Orientation.VERTICAL, spacing: 8, ...params })
    this.append(headingOf(_('In which colours does it come as well?'), 'heading'))
    this.append(this._cards)
    this.append(this._stays)
    this._mixing.append(headingOf(_('What gets another colour?'), 'caption-heading'))
    this._mixing.append(this._parts)
    this.append(this._mixing)
  }

  setLooks(looks: LooksOnPage | null): void {
    this.set_visible(looks !== null)
    if (!looks) return
    const { cards, canMix, mixes } = looks
    const names = cards.map(({ name }) => name).join('\n')
    // The card that was just tapped keeps the keyboard.
    if (names !== this._looks.map(({ name }) => name).join('\n') || canMix !== (this._own !== null)) {
      this._build(cards, canMix)
    }
    for (const [at, { picture, isChosen }] of cards.entries()) this._looks[at].show(picture, isChosen)
    this._own?.set_active(mixes !== null)
    const staying = cards.filter(({ maps }) => maps.length > 0)
    this._stays.set_label(staying.map(staysWords).join('\n'))
    this._stays.set_visible(staying.length > 0)
    this._setMixes(mixes)
  }

  private _build(cards: readonly LookCard[], canMix: boolean): void {
    const hadKeys = this._own?.has_focus ?? false
    discardChildren(this._cards)
    this._looks = cards.map(
      ({ name }, at) => new Card(name, new Gtk.ToggleButton(), () => this.emit('look-tapped', at)),
    )
    for (const { button } of this._looks) appendCard(this._cards, button)
    this._own = canMix ? this._ownButton() : null
    if (this._own) appendCard(this._cards, this._own)
    if (hadKeys) this._own?.grab_focus()
  }

  private _ownButton(): Gtk.ToggleButton {
    const child = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 2, valign: Gtk.Align.CENTER })
    child.append(new Gtk.Image({ iconName: 'list-add-symbolic' }))
    // Translators: a button behind pictures of a house in several colours: choose the colours yourself. Short, it stands below an icon.
    child.append(new Gtk.Label({ label: _('Your own'), wrap: true, justify: Gtk.Justification.CENTER }))
    const button = new Gtk.ToggleButton({ child, cssClasses: ['look-card'] })
    signalsOf(button).connect(button, 'clicked', () => this.emit('own-tapped'))
    return button
  }

  private _setMixes(mixes: readonly MixedPart[] | null): void {
    this._mixing.set_visible(mixes !== null)
    this._mixes = mixes ?? []
    const parts = this._mixes.map(({ part }) => part)
    if (mixes && parts.join() !== this._mixed.map(({ part }) => part).join()) {
      discardChildren(this._parts)
      this._mixed = parts.map((part) => {
        const card = new Card(PART_NAMES[part](), new Gtk.Button(), () => void this._choose(part), true)
        this._parts.append(card.button)
        return { part, card }
      })
    }
    for (const [at, { picture }] of this._mixes.entries()) this._mixed[at].card.show(picture, false)
  }

  private async _choose(part: HousePart): Promise<void> {
    const now = this._mixes.find((one) => one.part === part)?.colour
    const chosen = now && (await chooseColour(this, now))
    // The page may be closed by now.
    if (chosen && this.get_root()) this.emit('colour-taken', part, chosen)
  }
}

/** A button with a picture of the house on it. */
class Card {
  private readonly _picture = new SmallPicture()
  private readonly _tick = new Gtk.Image({
    iconName: 'object-select-symbolic',
    halign: Gtk.Align.END,
    valign: Gtk.Align.END,
    cssClasses: ['look-tick'],
  })

  constructor(
    readonly name: string,
    readonly button: Gtk.Button,
    tapped: () => void,
    hasWords = false,
  ) {
    this._picture.setSide(CARD_PX)
    const over = new Gtk.Overlay({ child: this._picture })
    over.add_overlay(this._tick)
    const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 4, valign: Gtk.Align.CENTER })
    box.append(over)
    if (hasWords) box.append(new Gtk.Label({ label: name, wrap: true }))
    else button.set_tooltip_text(name)
    button.set_child(box)
    button.add_css_class('look-card')
    button.update_property([Gtk.AccessibleProperty.LABEL], [name])
    signalsOf(button).connect(button, 'clicked', tapped)
  }

  show(picture: Picture, isChosen: boolean): void {
    this._picture.setLayers(picture, null, null)
    this._tick.set_visible(isChosen)
    if (this.button instanceof Gtk.ToggleButton) this.button.set_active(isChosen)
  }
}

const headingOf = (label: string, style: string) =>
  new Gtk.Label({ label, wrap: true, xalign: 0, accessibleRole: Gtk.AccessibleRole.HEADING, cssClasses: [style] })

const staysWords = ({ name, maps }: LookCard) =>
  // Translators: %1$s is a house in another colour such as "Blue roof", %2$s the names of maps, with commas between them.
  fillPlaceholders(_('“%1$s” stands on a map (%2$s), so it stays.'), name, maps.join(', '))
