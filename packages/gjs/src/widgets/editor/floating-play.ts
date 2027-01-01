import Adw from '@girs/adw-1'
import Gio from '@girs/gio-2.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'

import { FloatingFab } from '../common/floating-fab'
import { severalCanPlay, playAsSeveral } from '../common/several-words'

import Template from './floating-play.blp'

// `$PixelRpgFloatingFab` is referenced from the .blp; ensure it's
// registered before the template is parsed.
GObject.type_ensure(FloatingFab.$gtype)

/**
 * Bottom-right floating "Play" pill — the editor's primary Call-to-
 * Action over the canvas overlay.
 *
 * Left of it, above it where it is narrow, stands the button that holds
 * the world for somebody who builds alone in it ({@link showsHold}).
 *
 * Composes the shared {@link FloatingFab} and adds a single piece of
 * state: `playing`. Toggling that property swaps icon + label +
 * tooltip on the underlying FAB so the user knows clicking again will
 * exit playtest. ApplicationWindow flips `playing` from the `win.play`
 * action's change-state handler.
 */
export class FloatingPlay extends Adw.Bin {
  declare _fab: FloatingFab
  declare _hold_bar: Gtk.Box
  declare _hold_button: Gtk.ToggleButton
  declare _places: Gtk.Box

  private _playing = false
  private _showMenu = false
  private _isNarrow = false
  private _players = 1

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgFloatingPlay',
        Template,
        InternalChildren: ['fab', 'hold_bar', 'hold_button', 'places'],
        Properties: {
          playing: GObject.ParamSpec.boolean(
            'playing',
            'Playing',
            'Whether the editor is currently in runtime / playtest mode',
            GObject.ParamFlags.READWRITE,
            false,
          ),
          'show-menu': GObject.ParamSpec.boolean(
            'show-menu',
            'Show menu',
            'Whether the Full-view split menu (Play from start, …) is offered',
            GObject.ParamFlags.READWRITE,
            false,
          ),
        },
      },
      FloatingPlay,
    )
  }

  constructor(params: Partial<Adw.Bin.ConstructorProps> = {}) {
    super(params)
    this._hold_button.connect('notify::active', () => this._sayWhatHoldDoes())
    this._sayWhatHoldDoes()
  }

  /** Whether the world can be held here, see `ChromeFlags.holdButton`. */
  set showsHold(value: boolean) {
    this._hold_bar.set_visible(value)
  }

  /** How much higher the button stands that holds the world, over a bar that came between the two. */
  set holdLift(px: number) {
    const lift = this._isNarrow ? px : 0
    if (this._hold_bar.get_margin_bottom() !== lift) this._hold_bar.set_margin_bottom(lift)
  }

  private _sayWhatHoldDoes(): void {
    this._hold_button.tooltipText = this._hold_button.active
      ? _('Let everything move again')
      : _('Make everything stand still while you build')
  }

  get playing(): boolean {
    return this._playing
  }

  set playing(value: boolean) {
    if (this._playing === value) return
    this._playing = value
    // Stop, not Pause: the runtime has one exit and it returns to
    // editing (concept §2.5 — the child sees Play / Stop, and Restart
    // beside Stop while a run is going). "Pause" promised a resume the
    // action never had.
    this._fab.iconName = value ? 'media-playback-stop-symbolic' : 'media-playback-start-symbolic'
    this._applyWord()
    this._fab.tooltipText = value ? _('Stop the playtest') : _('Play')
    // The menu is about starting a run; while one is going the arrow
    // would offer nothing the Stop button does not already cover.
    this._syncMenu()
    this.notify('playing')
  }

  /**
   * On a phone the tools are in the same row. Only the picture is left of Play then, which a
   * screen reader still hears as the word, and the world is held by a button above it.
   */
  set isNarrow(value: boolean) {
    if (this._isNarrow === value) return
    this._isNarrow = value
    this._places.orientation = value ? Gtk.Orientation.VERTICAL : Gtk.Orientation.HORIZONTAL
    // Both have 4px above and below that nothing is painted on.
    this._places.spacing = value ? 0 : 8
    this._applyWord()
  }

  private _applyWord(): void {
    const word = this._playing ? _('Stop') : _('Play')
    this._fab.label = this._isNarrow ? '' : word
    this._fab.button.update_property([Gtk.AccessibleProperty.LABEL], [word])
  }

  get showMenu(): boolean {
    return this._showMenu ?? false
  }

  /**
   * Full view turns the FAB into a split button whose menu holds the
   * ways to play that are not "run this map from here". Simple view
   * sees the arrow only in a game for several, with that one way in it.
   */
  set showMenu(value: boolean) {
    if (this._showMenu === value) return
    this._showMenu = value
    this._syncMenu()
    this.notify('show-menu')
  }

  /** How many can play the game together. */
  set players(value: number) {
    if (this._players === value) return
    this._players = value
    this._syncMenu()
  }

  private _syncMenu(): void {
    const ways = buildPlayMenu(this._showMenu, this._players)
    const isOffered = ways.get_n_items() > 0
    if (isOffered) this._fab.menuModel = ways
    this._fab.showMenu = isOffered && !this._playing
  }
}

/** The play menu. `win.play-from-start` clears the save first. */
export function buildPlayMenu(isFullView: boolean, players: number): Gio.Menu {
  const menu = new Gio.Menu()
  if (isFullView) menu.append(_('Play from start'), 'win.play-from-start')
  if (severalCanPlay(players)) menu.append(playAsSeveral(players), 'win.play-as-several')
  return menu
}

GObject.type_ensure(FloatingPlay.$gtype)
