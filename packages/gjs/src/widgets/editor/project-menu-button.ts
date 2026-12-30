import Adw from '@girs/adw-1'
import type Gio from '@girs/gio-2.0'
import GObject from '@girs/gobject-2.0'
import type Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'

import { severalCanPlay } from '../common/several-words.ts'
import { onInputChanged, usesFinger } from '../../utils/input-kind.ts'
import { withoutKeys } from '../../utils/menu-keys.ts'
import { SignalScope } from '../../utils/signal-scope.ts'
import Template from './project-menu-button.blp'

/**
 * Share button plus the app's primary menu, as one drop-in group for a
 * header bar or an overlay pill.
 *
 * Both used to live in the mode rail's hero row, which was the only
 * place in the app that carried them. The navigation redesign
 * (REDESIGN.md § 3.1) replaced the rail with a view switcher, so the
 * pair moved into a widget that every shell destination — World,
 * Library, Game and the map editor's context pill — can place at the
 * end of its own header.
 */
export class ProjectMenuButton extends Adw.Bin {
  declare _menu_button: Gtk.MenuButton
  declare _share_button: Gtk.Button

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgProjectMenuButton',
        Template,
        InternalChildren: ['menu_button', 'share_button'],
      },
      ProjectMenuButton,
    )
  }

  private _menu: Gio.MenuModel | null = null
  private readonly _signals = new SignalScope()

  vfunc_map(): void {
    super.vfunc_map()
    this._menu ??= this._menu_button.get_menu_model()
    this._signals.onEnd(onInputChanged(() => this._fitMenu()))
    this._fitMenu()
  }

  vfunc_unmap(): void {
    this._signals.disconnectAll()
    super.vfunc_unmap()
  }

  /** How many can play the game together. */
  set players(value: number) {
    this._share_button.set_tooltip_text(
      severalCanPlay(value)
        ? _('Make together — who is building this with you')
        : _('Together — who is building this with you'),
    )
  }

  /** Keys beside the entries only for somebody with a keyboard. */
  private _fitMenu(): void {
    if (this._menu) this._menu_button.set_menu_model(usesFinger(this) ? withoutKeys(this._menu) : this._menu)
  }
}

GObject.type_ensure(ProjectMenuButton.$gtype)
