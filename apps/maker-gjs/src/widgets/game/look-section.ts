import Adw from '@girs/adw-1'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import {
  BUILT_IN_SKIN_IDS,
  type DrawnSkin,
  loadPixelFont,
  paintBaseSkin,
  resolveUiSkin,
  type UiSkin,
} from '@pixelrpg/engine'
import { ColourDot, SignalScope } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import { LOOK_TINTS, type LookChoices, type LookTintId, usableSkin, withSkin } from '../../services/look-page.model.ts'
import { LOOK_FRAMES, type LookFrame, paintLookPreview, paintSkinSample, SKIN_SAMPLE } from './look-preview.ts'
import Template from './look-section.blp'
import { PixelPicture } from './pixel-picture.ts'

const DOT_PX = 30

/** What the section shows. */
export interface LookModel {
  /** The skin as the project holds it. */
  skin: UiSkin | undefined
  choices: LookChoices
  /** What a run draws from it. */
  drawn: DrawnSkin
}

const SKIN_NAMES: Readonly<Record<string, () => string>> = {
  plain: () => _('Plain'),
  paper: () => _('Paper'),
  wood: () => _('Wood'),
  night: () => _('Night'),
}

const TINT_NAMES: Readonly<Record<LookTintId, () => string>> = {
  red: () => _('Red'),
  orange: () => _('Orange'),
  yellow: () => _('Yellow'),
  green: () => _('Green'),
  turquoise: () => _('Turquoise'),
  blue: () => _('Blue'),
  purple: () => _('Purple'),
  pink: () => _('Pink'),
}

const skinName = (id: string) => SKIN_NAMES[id]?.() ?? id

interface LookSectionSignals extends Adw.Bin.SignalSignatures {
  'skin-chosen': (id: string) => void
  'tint-chosen': (colour: string) => void
  'default-colours': () => void
}

/** One thing to pick: a tick on it says that it is the chosen one. */
class Choice extends Gtk.FlowBoxChild {
  static {
    GObject.registerClass({ GTypeName: 'PixelRpgLookChoice' }, Choice)
  }

  private readonly _tick = new Gtk.Image({
    iconName: 'object-select-symbolic',
    halign: Gtk.Align.CENTER,
    valign: Gtk.Align.CENTER,
    cssClasses: ['look-tick'],
  })

  constructor(
    private readonly _name: string,
    readonly picture: Gtk.Widget,
    readonly choose: () => void,
    caption = false,
  ) {
    super({ cssClasses: ['look-choice'], halign: Gtk.Align.CENTER, widthRequest: 44, heightRequest: 44 })
    const overlay = new Gtk.Overlay({ child: picture })
    overlay.add_overlay(this._tick)
    const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6, valign: Gtk.Align.CENTER })
    box.append(overlay)
    if (caption) {
      box.append(new Gtk.Label({ label: _name }))
      // Beside the name tab, where it covers no letters.
      this._tick.set_halign(Gtk.Align.END)
      this._tick.set_valign(Gtk.Align.START)
    } else this.set_tooltip_text(_name)
    this.set_child(box)
    this.setChosen(false)
  }

  setChosen(chosen: boolean): void {
    this._tick.set_visible(chosen)
    if (chosen) this.add_css_class('chosen')
    else this.remove_css_class('chosen')
    // The tick is a picture: the words have to say it too.
    const label = chosen ? _('%s, chosen').replace('%s', () => this._name) : this._name
    this.update_property([Gtk.AccessibleProperty.LABEL], [label])
  }
}

/**
 * The Look section of the Game page: how the boxes with text look in the game.
 * The preview and every card are drawn by the functions a run draws with.
 */
export class LookSection extends Adw.Bin {
  declare _preview: PixelPicture
  declare _frame_toggle: Adw.ToggleGroup
  declare _skins_group: Adw.PreferencesGroup
  declare _skins: Gtk.FlowBox
  declare _tints_group: Adw.PreferencesGroup
  declare _tints: Gtk.FlowBox
  declare _own_text_group: Adw.PreferencesGroup
  declare _default_colours_row: Adw.ButtonRow

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgLookSection',
        Template,
        InternalChildren: [
          'preview',
          'frame_toggle',
          'skins_group',
          'skins',
          'tints_group',
          'tints',
          'own_text_group',
          'default_colours_row',
        ],
        Signals: {
          'skin-chosen': { param_types: [GObject.TYPE_STRING] },
          /** `#rrggbb`, or nothing for "No colour". */
          'tint-chosen': { param_types: [GObject.TYPE_STRING] },
          'default-colours': {},
        },
      },
      LookSection,
    )
  }

  declare connect: GObject.SignalMethods<this, LookSectionSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, LookSectionSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, LookSectionSignals>['emit']

  private readonly _signals = new SignalScope()
  private readonly _skinCards = new Map<string, Choice>()
  private readonly _dots = new Map<string | null, Choice>()
  /** Stands for a look or a colour the page does not offer; there only while the project has one. */
  private _otherSkin: Choice | null = null
  private _otherTint: { colour: string; choice: Choice } | null = null
  private _model: LookModel | null = null

  constructor() {
    super()
    this._preview.update_property([Gtk.AccessibleProperty.LABEL], [_('How the text looks in the game')])
    for (const id of BUILT_IN_SKIN_IDS) {
      const card = new Choice(skinName(id), new PixelPicture(), () => this.emit('skin-chosen', id), true)
      this._skinCards.set(id, card)
      this._skins.append(card)
    }
    const none = new Gtk.Image({ iconName: 'action-unavailable-symbolic', pixelSize: DOT_PX })
    this._addDot(null, new Choice(_('No colour'), none, () => this.emit('tint-chosen', '')))
    for (const { id, colour } of LOOK_TINTS) {
      const dot = new ColourDot(colour, DOT_PX)
      this._addDot(colour, new Choice(TINT_NAMES[id](), dot, () => this.emit('tint-chosen', colour)))
    }
    void loadPixelFont().then(() => {
      for (const picture of this._pictures()) picture.repaint()
    })
  }

  vfunc_map(): void {
    super.vfunc_map()
    const pick = (_box: Gtk.FlowBox, child: Gtk.FlowBoxChild) => {
      if (child instanceof Choice) child.choose()
    }
    this._signals.connect(this._skins, 'child-activated', pick)
    this._signals.connect(this._tints, 'child-activated', pick)
    this._signals.connect(this._frame_toggle, 'notify::active-name', () => this._drawPreview())
    this._signals.connect(this._default_colours_row, 'activated', () => this.emit('default-colours'))
  }

  vfunc_unmap(): void {
    this._signals.disconnectAll()
    super.vfunc_unmap()
  }

  setLook(model: LookModel): void {
    this._model = model
    this._drawPreview()
    this._showSkins(model)
    this._showTints(model.choices)
    this._own_text_group.set_visible(model.choices.ownTextColours)
  }

  private _addDot(colour: string | null, choice: Choice): void {
    this._dots.set(colour, choice)
    this._tints.append(choice)
  }

  private *_pictures(): Iterable<PixelPicture> {
    yield this._preview
    for (const card of [...this._skinCards.values(), this._otherSkin]) {
      if (card?.picture instanceof PixelPicture) yield card.picture
    }
  }

  private _drawPreview(): void {
    if (!this._model) return
    const { drawn } = this._model
    const frame: LookFrame = this._frame_toggle.get_active_name() === 'computer' ? 'computer' : 'phone'
    const sample = {
      speaker: _('Mia'),
      text: _('Look, a cave! Shall we go in?'),
      answers: [_('Yes, come on!'), _('Not today')],
    }
    this._preview.setImage(drawn, {
      ...LOOK_FRAMES[frame],
      paint: (ctx, k) => paintLookPreview(ctx, drawn, frame, sample, k),
    })
  }

  private _showSkins({ skin, choices, drawn }: LookModel): void {
    const { base } = choices
    for (const [id, card] of this._skinCards) {
      // What a tap gives: the project's colours stay when another skin is picked.
      const resolved = resolveUiSkin(withSkin(usableSkin(skin), id))
      this._drawCard(card, JSON.stringify(resolved), () => ({ skin: resolved, picture: paintBaseSkin(resolved) }))
      card.setChosen(base.kind === 'built-in' && base.id === id)
    }
    if (this._otherSkin) this._skins.remove(this._otherSkin)
    this._otherSkin = null
    this._skins_group.set_description(_('Pick how the boxes with text look.'))
    if (base.kind === 'built-in') return
    const own = base.kind === 'own-picture'
    this._otherSkin = new Choice(own ? _('Own picture') : _('Unknown'), new PixelPicture(), () => {}, true)
    this._drawCard(this._otherSkin, drawn, () => drawn)
    this._otherSkin.setChosen(true)
    this._skins.append(this._otherSkin)
    this._skins_group.set_description(
      own
        ? _('Your game has its own picture for the boxes. If you pick another one, it takes its place.')
        : _('Your game has a look that this app does not know. It shows “%s” until you pick one.').replace('%s', () =>
            skinName(drawn.skin.base),
          ),
    )
  }

  private _drawCard(card: Choice, source: unknown, drawn: () => DrawnSkin): void {
    ;(card.picture as PixelPicture).setImage(source, {
      ...SKIN_SAMPLE,
      paint: (ctx, k) => paintSkinSample(ctx, drawn(), k),
    })
  }

  private _showTints({ base, tint }: LookChoices): void {
    const own = tint.kind === 'own' ? tint.colour : null
    if (this._otherTint && this._otherTint.colour !== own) {
      this._tints.remove(this._otherTint.choice)
      this._otherTint = null
    }
    if (own && !this._otherTint) {
      this._otherTint = { colour: own, choice: new Choice(_('Own colour'), new ColourDot(own, DOT_PX), () => {}) }
      this._otherTint.choice.setChosen(true)
      this._tints.append(this._otherTint.choice)
    }
    for (const [colour, dot] of this._dots) {
      dot.setChosen(tint.kind !== 'own' && colour === tint.colour)
    }
    const ownPicture = base.kind === 'own-picture'
    this._tints.set_sensitive(!ownPicture)
    this._tints_group.set_description(
      ownPicture
        ? _('Your own picture keeps its colours.')
        : own
          ? _('Your game has its own colour.')
          : _('Give the boxes a colour.'),
    )
  }
}

GObject.type_ensure(LookSection.$gtype)
