import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'

import { type DeletedPage, isDeletedPage } from '../services/deleted-pages.ts'

/** What the row and its dialog are called. */
export const DELETED_TITLES: Record<DeletedPage, () => string> = {
  maps: () => _('Deleted maps'),
  characters: () => _('Deleted characters'),
  things: () => _('Deleted things'),
  items: () => _('Deleted items'),
  tasks: () => _('Deleted tasks'),
  flags: () => _('No longer remembered'),
  routines: () => _('Deleted scenes'),
  graphics: () => _('Deleted graphics'),
}

/**
 * The way to what was deleted on a page. Only there while something is: a page
 * where nobody deleted anything does not speak of it.
 */
export class DeletedRow extends Adw.ActionRow {
  private _page = ''

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgDeletedRow',
        Properties: {
          page: GObject.ParamSpec.string(
            'page',
            'Page',
            'The page whose deleted things it leads to',
            GObject.ParamFlags.READWRITE,
            '',
          ),
        },
      },
      DeletedRow,
    )
  }

  constructor(params: Partial<Adw.ActionRow.ConstructorProps> = {}) {
    super({ activatable: true, visible: false, ...params })
    this.add_suffix(new Gtk.Image({ iconName: 'go-next-symbolic' }))
  }

  get page(): string {
    return this._page
  }

  set page(page: string) {
    if (!isDeletedPage(page) || page === this._page) return
    this._page = page
    this.set_title(DELETED_TITLES[page]())
    this.set_action_target_value(GLib.Variant.new_string(page))
    this.set_action_name('win.deleted')
    this.notify('page')
  }

  /** `pages`: where something can be brought back. */
  showFor(pages: ReadonlySet<string>): void {
    this.set_visible(pages.has(this._page))
  }
}

GObject.type_ensure(DeletedRow.$gtype)
