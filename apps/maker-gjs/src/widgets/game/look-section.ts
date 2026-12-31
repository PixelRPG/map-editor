import Adw from '@girs/adw-1'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import {
  BUILT_IN_SKIN_IDS,
  type DrawnSkin,
  loadPixelFont,
  SKIN_PIECE_SIZE,
  SKIN_PIECES,
  type SkinPiece,
  paintBaseSkin,
  resolveUiSkin,
  type UiSkin,
  type UiSkinEdges,
} from '@pixelrpg/engine'
import { calmNumberRow, ColourDot, SignalScope } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import {
  type Letters,
  LOOK_TINTS,
  type LookChoices,
  type LookTintId,
  usableSkin,
  withSkin,
} from '../../services/look-page.model.ts'
import type { LookScreenEdit, LookScreenModel } from '../../services/look-screen.model.ts'
import {
  type LookFrame,
  type LookScene,
  lookPreviewSize,
  paintLookPreview,
  paintSkinMap,
  paintSkinSample,
  SKIN_MAP,
  SKIN_SAMPLE,
} from './look-preview.ts'
import { LookScreen } from './look-screen.ts'
import Template from './look-section.blp'
import { PixelPicture } from './pixel-picture.ts'

GObject.type_ensure(LookScreen.$gtype)

const DOT_PX = 30

/** What the section shows. */
export interface LookModel {
  /** The skin as the project holds it. */
  skin: UiSkin | undefined
  choices: LookChoices
  /** What a run draws from it. */
  drawn: DrawnSkin
  /** Whether its letters can be read, and which set could be. */
  letters: { hard: boolean; offer: Letters | null }
  screen: LookScreenModel
}

/** What can be changed about how an own picture is cut up. */
export type SkinCut = { insets: number } | { edges: UiSkinEdges }

const SKIN_NAMES: Readonly<Record<string, () => string>> = {
  plain: () => _('Plain'),
  paper: () => _('Paper'),
  wood: () => _('Wood'),
  night: () => _('Night'),
}

const PIECE_NAMES: Readonly<Record<SkinPiece, () => string>> = {
  window: () => _('Text box'),
  tab: () => _('Name'),
  plate: () => _('Plate behind the coins'),
  button: () => _('Button'),
  'button-down': () => _('Pressed button'),
  cursor: () => _('Chosen answer'),
  heart: () => _('Heart'),
  'heart-empty': () => _('Empty heart'),
  coin: () => _('Coin'),
  key: () => _('Key'),
  attack: () => _('Fight'),
  action: () => _('Do something'),
  pause: () => _('Pause'),
  more: () => _('More text'),
  done: () => _('Done'),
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
  'letters-chosen': (letters: string) => void
  'corner-chosen': (insets: number) => void
  'edges-chosen': (edges: string) => void
  'save-template': () => void
  'choose-picture': () => void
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
  declare _scene_toggle: Adw.ToggleGroup
  declare _screen_rows: LookScreen
  declare _skins_group: Adw.PreferencesGroup
  declare _skins: Gtk.FlowBox
  declare _tints_group: Adw.PreferencesGroup
  declare _tints: Gtk.FlowBox
  declare _own_text_group: Adw.PreferencesGroup
  declare _default_colours_row: Adw.ButtonRow
  declare _letters_group: Adw.PreferencesGroup
  declare _letters_row: Adw.ActionRow
  declare _use_letters_row: Adw.ButtonRow
  declare _more_row: Adw.ExpanderRow
  declare _sheet_map: PixelPicture
  declare _sheet_legend: Gtk.Label
  declare _save_template_row: Adw.ButtonRow
  declare _choose_picture_row: Adw.ButtonRow
  declare _corner_row: Adw.SpinRow
  declare _edges_row: Adw.ActionRow
  declare _edges_toggle: Adw.ToggleGroup

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgLookSection',
        Template,
        InternalChildren: [
          'preview',
          'frame_toggle',
          'scene_toggle',
          'screen_rows',
          'skins_group',
          'skins',
          'tints_group',
          'tints',
          'own_text_group',
          'default_colours_row',
          'letters_group',
          'letters_row',
          'use_letters_row',
          'more_row',
          'sheet_map',
          'sheet_legend',
          'save_template_row',
          'choose_picture_row',
          'corner_row',
          'edges_row',
          'edges_toggle',
        ],
        Signals: {
          'skin-chosen': { param_types: [GObject.TYPE_STRING] },
          /** `#rrggbb`, or nothing for "No colour". */
          'tint-chosen': { param_types: [GObject.TYPE_STRING] },
          'default-colours': {},
          /** `dark` or `light`. */
          'letters-chosen': { param_types: [GObject.TYPE_STRING] },
          'corner-chosen': { param_types: [GObject.TYPE_INT] },
          /** `tile` or `stretch`. */
          'edges-chosen': { param_types: [GObject.TYPE_STRING] },
          'save-template': {},
          'choose-picture': {},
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
  /** What the preview was painted from last, one object for as long as it is the same. */
  private _painted: { key: string; drawn: DrawnSkin } | null = null

  constructor() {
    super()
    calmNumberRow(this._corner_row)
    this._preview.update_property([Gtk.AccessibleProperty.LABEL], [_('How it looks in the game')])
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
    const parts = SKIN_PIECES.map((piece, index) => `${index + 1}\u00a0${PIECE_NAMES[piece]()}`)
    this._sheet_legend.set_label(parts.join(' · '))
    this._sheet_map.update_property([Gtk.AccessibleProperty.LABEL], [_('The parts of the picture')])
    // Two corners leave at least one pixel of edge between them.
    this._corner_row.get_adjustment().set_upper(SKIN_PIECE_SIZE / 2 - 1)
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
    this._signals.connect(this._scene_toggle, 'notify::active-name', () => this._drawPreview())
    // The text box hides what is at the bottom, so whoever moves a display sees the walk.
    this._signals.connect(this._screen_rows, 'edited', (_rows: LookScreen, { kind }: LookScreenEdit) => {
      if (kind !== 'picture') this._scene_toggle.set_active_name('walk')
    })
    this._signals.connect(this._default_colours_row, 'activated', () => this.emit('default-colours'))
    this._signals.connect(this._use_letters_row, 'activated', () => {
      const offer = this._model?.letters.offer
      if (offer) this.emit('letters-chosen', offer)
    })
    this._signals.connect(this._save_template_row, 'activated', () => this.emit('save-template'))
    this._signals.connect(this._choose_picture_row, 'activated', () => this.emit('choose-picture'))
    // Both also say so when `setLook` sets them, which is no edit.
    this._signals.connect(this._corner_row, 'notify::value', () => {
      const insets = Math.round(this._corner_row.get_value())
      const cut = this._model?.choices.cut
      if (cut && cut.insets !== insets) this.emit('corner-chosen', insets)
    })
    this._signals.connect(this._edges_toggle, 'notify::active-name', () => {
      const edges = this._edges_toggle.get_active_name()
      const cut = this._model?.choices.cut
      if (edges && cut && cut.edges !== edges) this.emit('edges-chosen', edges)
    })
  }

  vfunc_unmap(): void {
    this._signals.disconnectAll()
    super.vfunc_unmap()
  }

  /** The rows for the screen, which say themselves what was picked. */
  get screenRows(): LookScreen {
    return this._screen_rows
  }

  setLook(model: LookModel): void {
    this._model = model
    this._drawPreview()
    this._showSkins(model)
    this._showTints(model.choices)
    this._own_text_group.set_visible(model.choices.ownTextColours)
    this._showOwnPicture(model)
    this._screen_rows.setScreen(model.screen)
  }

  private _addDot(colour: string | null, choice: Choice): void {
    this._dots.set(colour, choice)
    this._tints.append(choice)
  }

  private *_pictures(): Iterable<PixelPicture> {
    yield this._preview
    yield this._sheet_map
    for (const card of [...this._skinCards.values(), this._otherSkin]) {
      if (card?.picture instanceof PixelPicture) yield card.picture
    }
  }

  private _drawPreview(): void {
    if (!this._model) return
    const { drawn, screen } = this._model
    const frame: LookFrame = this._frame_toggle.get_active_name() === 'computer' ? 'computer' : 'phone'
    const scene: LookScene = {
      talking:
        this._scene_toggle.get_active_name() === 'walk'
          ? null
          : {
              speaker: _('Mia'),
              text: _('Look, a cave! Shall we go in?'),
              answers: [_('Yes, come on!'), _('Not today')],
            },
      picture: screen.drawn.size,
      slots: screen.drawn.slots,
      players: screen.drawn.players,
      tileSize: screen.tileSize,
      prompt: _('Talk'),
      attackHint: _('Press X to hit'),
      // Translators: the word of the game beside a thing the hero can pick up and carry.
      liftHint: _('Lift'),
      walkHint: _('Walk with the arrow keys'),
      taskDone: _('Done: Find the lantern'),
      gained: _('You got 10 coins'),
      saved: _('Your game is saved'),
      playsAlong: _('Player 2 plays along'),
      together: _('Stay together!'),
    }
    const key = JSON.stringify([frame, scene])
    if (this._painted?.key !== key || this._painted.drawn !== drawn) this._painted = { key, drawn }
    this._preview.setImage(this._painted, {
      ...lookPreviewSize(frame, scene.picture),
      paint: (ctx, k) => paintLookPreview(ctx, drawn, frame, scene, k),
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

  private _showOwnPicture({ choices: { cut }, drawn, letters }: LookModel): void {
    this._sheet_map.setImage(drawn, { ...SKIN_MAP, paint: (ctx, k) => paintSkinMap(ctx, drawn, k) })
    this._corner_row.set_visible(cut !== null)
    this._edges_row.set_visible(cut !== null)
    if (cut) {
      this._corner_row.set_value(cut.insets)
      this._edges_toggle.set_active_name(cut.edges)
    }
    this._letters_group.set_visible(cut !== null && letters.hard)
    this._letters_row.set_subtitle(letters.offer ? '' : _('Paint the middle of the boxes lighter or darker.'))
    this._use_letters_row.set_visible(letters.offer !== null)
    this._use_letters_row.set_title(letters.offer === 'dark' ? _('Use dark letters') : _('Use light letters'))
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
