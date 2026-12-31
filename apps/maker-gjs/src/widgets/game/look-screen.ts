import Adw from '@girs/adw-1'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import type { UiResolutionId } from '@pixelrpg/engine'
import { discard, SignalScope, signalsOf } from '@pixelrpg/gjs'
import { gettext as _, ngettext } from 'gettext'

import type {
  DisplayPlace,
  DisplayRow,
  LookScreenEdit,
  LookScreenModel,
  PictureSize,
} from '../../services/look-screen.model.ts'
import Template from './look-screen.blp'

const SIZE_NAMES: Readonly<Record<UiResolutionId, () => string>> = {
  '240x160': () => _('Small'),
  '320x180': () => _('Medium'),
  '384x216': () => _('Large'),
  '320x240': () => _('Tall'),
}

/** By slot id. `look-screen.probe.spec.ts` checks that every slot a game system declares is here. */
const DISPLAY_NAMES: Readonly<Record<string, () => string>> = {
  health: () => _('Hearts'),
  gold: () => _('Coins'),
  prompt: () => _('Action hint'),
  tasks: () => _('News about tasks'),
  gains: () => _('What the hero got'),
  'save-news': () => _('News about saving'),
  'player-news': () => _('News about players'),
  'attack-hint': () => _('Fighting hint'),
  'walk-hint': () => _('Walking hint'),
  // Translators: what the game says beside a sign that the hero can also pull out and carry.
  'other-prompt': () => _('Lifting hint'),
  together: () => _('Hints for several players'),
}

const PLACE_NAMES: Readonly<Record<DisplayPlace, () => string>> = {
  near: () => _('Beside the thing'),
  'top-left': () => _('Top left'),
  top: () => _('Top middle'),
  'top-right': () => _('Top right'),
  'bottom-left': () => _('Bottom left'),
  bottom: () => _('Bottom middle'),
  'bottom-right': () => _('Bottom right'),
}

function sizeText({ columns, rows, about }: PictureSize): string {
  const text = about
    ? ngettext('About %s tile visible', 'About %s tiles visible', columns * rows)
    : ngettext('%s tile visible', '%s tiles visible', columns * rows)
  return text.replace('%s', () => `${columns} × ${rows}`)
}

interface LookScreenSignals extends Adw.Bin.SignalSignatures {
  edited: (edit: LookScreenEdit) => void
}

/** One thing on the screen: a switch, and its place in the rows under it. */
interface Display {
  readonly row: Adw.ExpanderRow
  readonly place: Adw.ComboRow
  readonly places: readonly DisplayPlace[]
}

/** How much of the map a run shows, and what stands in front of it and where. */
export class LookScreen extends Adw.Bin {
  declare _picture_group: Adw.PreferencesGroup
  declare _displays_group: Adw.PreferencesGroup
  declare _reset_group: Adw.PreferencesGroup
  declare _reset_row: Adw.ButtonRow

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgLookScreen',
        Template,
        InternalChildren: ['picture_group', 'displays_group', 'reset_group', 'reset_row'],
        Signals: {
          /** One choice, a `LookScreenEdit`. */
          edited: { param_types: [GObject.TYPE_JSOBJECT] },
        },
      },
      LookScreen,
    )
  }

  declare connect: GObject.SignalMethods<this, LookScreenSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, LookScreenSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, LookScreenSignals>['emit']

  private readonly _signals = new SignalScope()
  private readonly _sizes = new Map<UiResolutionId | 'fill', { row: Adw.ActionRow; radio: Gtk.CheckButton }>()
  private readonly _displays = new Map<string, Display>()
  /** The model is being shown: what the rows report is no choice of anybody's. */
  private _showing = false

  vfunc_map(): void {
    super.vfunc_map()
    this._signals.connect(this._reset_row, 'activated', () => this._edit({ kind: 'default-displays' }))
    for (const [size, { radio }] of this._sizes) this._listenToSize(size, radio)
    for (const [id, display] of this._displays) this._listenToDisplay(id, display)
  }

  vfunc_unmap(): void {
    this._signals.disconnectAll()
    for (const { row } of this._displays.values()) signalsOf(row).disconnectAll()
    super.vfunc_unmap()
  }

  setScreen(model: LookScreenModel): void {
    this._showing = true
    this._showPicture(model)
    this._showDisplays(model.displays)
    this._reset_group.set_visible(model.ownDisplays)
    this._showing = false
  }

  private _edit(edit: LookScreenEdit): void {
    if (!this._showing) this.emit('edited', edit)
  }

  private _listenToSize(size: UiResolutionId | 'fill', radio: Gtk.CheckButton): void {
    this._signals.connect(radio, 'toggled', () => {
      if (radio.get_active()) this._edit({ kind: 'picture', size })
    })
  }

  private _listenToDisplay(id: string, { row, place, places }: Display): void {
    const signals = signalsOf(row)
    signals.connect(row, 'notify::enable-expansion', () =>
      this._edit({ kind: 'display', id, shown: row.get_enable_expansion() }),
    )
    signals.connect(place, 'notify::selected', () =>
      this._edit({ kind: 'display', id, place: places[place.get_selected()] }),
    )
  }

  private _showPicture({ picture, sizes }: LookScreenModel): void {
    if (this._sizes.size === 0) {
      this._addSize('fill', _('Fills the screen'))
      for (const { id } of sizes) this._addSize(id, SIZE_NAMES[id]())
      this._sizes.get('fill')?.row.set_subtitle(_('A big screen shows more of the map'))
    }
    for (const size of sizes) this._sizes.get(size.id)?.row.set_subtitle(sizeText(size))
    for (const [id, { radio }] of this._sizes) radio.set_active(id === picture)
    this._picture_group.set_description(
      picture === 'unknown'
        ? _('Your game has a picture size that this app does not know. It shows “%s” until you pick one.').replace(
            '%s',
            () => SIZE_NAMES['320x180'](),
          )
        : _('With a fixed size every player sees the same part of the map, with a border around it.'),
    )
  }

  private _addSize(size: UiResolutionId | 'fill', title: string): void {
    const radio = new Gtk.CheckButton({ valign: Gtk.Align.CENTER, group: this._sizes.get('fill')?.radio ?? null })
    const row = new Adw.ActionRow({ title, activatableWidget: radio })
    row.add_prefix(radio)
    this._picture_group.add(row)
    this._sizes.set(size, { row, radio })
    if (this.get_mapped()) this._listenToSize(size, radio)
  }

  private _showDisplays(displays: readonly DisplayRow[]): void {
    // The rows stay while the list does: whoever works with the keyboard keeps their place.
    const ids = displays.map(({ id }) => id)
    if (ids.join() !== [...this._displays.keys()].join()) {
      for (const { row } of this._displays.values()) discard(this._displays_group, row)
      this._displays.clear()
      for (const { id, places } of displays) this._addDisplay(id, places)
    }
    for (const { id, shown, place: chosen, places } of displays) {
      const display = this._displays.get(id)
      if (!display) continue
      const { row, place } = display
      if (row.get_enable_expansion() !== shown) {
        const open = row.get_expanded()
        row.set_enable_expansion(shown)
        // Switching a row on opens it. That is for the person who does it, not for a model that says so.
        row.set_expanded(shown && open)
      }
      row.set_subtitle(shown ? PLACE_NAMES[chosen]() : _('Hidden'))
      place.set_selected(places.indexOf(chosen))
    }
  }

  private _addDisplay(id: string, places: readonly DisplayPlace[]): void {
    const place = new Adw.ComboRow({
      title: _('Place'),
      model: Gtk.StringList.new(places.map((each) => PLACE_NAMES[each]())),
    })
    const row = new Adw.ExpanderRow({ title: displayName(id), showEnableSwitch: true, expanded: false })
    row.add_row(place)
    this._displays_group.add(row)
    const display = { row, place, places }
    this._displays.set(id, display)
    if (this.get_mapped()) this._listenToDisplay(id, display)
  }
}

/** What a player would call the slot `id`. */
function displayName(id: string): string {
  return DISPLAY_NAMES[id]?.() ?? _('Another display')
}

GObject.type_ensure(LookScreen.$gtype)
