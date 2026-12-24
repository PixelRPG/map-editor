import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import Pango from '@girs/pango-1.0'
import type { GameProjectResource } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'

import { MapPreview } from './map-preview'

export interface SwitcherMap {
  id: string
  name: string
}

/**
 * The name of the open map beside "‹". With more than one map it is a button
 * that lists them with their pictures, in the order given.
 */
export class MapSwitcher extends Adw.Bin {
  private _maps: readonly SwitcherMap[] = []
  private _currentId: string | null = null
  private _resource: GameProjectResource | null = null
  private readonly _plain = MapSwitcher._nameLabel()
  private readonly _title = MapSwitcher._nameLabel()
  private readonly _list = new Gtk.ListBox({ selectionMode: Gtk.SelectionMode.NONE })
  private readonly _button = new Gtk.MenuButton({ tooltipText: _('Go to another map') })

  static {
    GObject.registerClass({ GTypeName: 'PixelRpgMapSwitcher' }, MapSwitcher)
  }

  constructor() {
    super({ valign: Gtk.Align.CENTER })
    const scroller = new Gtk.ScrolledWindow({
      hscrollbarPolicy: Gtk.PolicyType.EXTERNAL,
      maxContentWidth: 280,
      propagateNaturalHeight: true,
      propagateNaturalWidth: true,
      maxContentHeight: 360,
      child: this._list,
    })
    this._button.set_child(this._title)
    this._plain.marginStart = this._plain.marginEnd = 1
    this._button.add_css_class('flat')
    this._button.set_popover(new Gtk.Popover({ child: scroller, halign: Gtk.Align.START }))
    // Rows are built on opening: their pictures cost more than a map change should.
    this._button.get_popover()?.connect('show', () => this._fill())
    this._list.add_css_class('navigation-sidebar')
    this._list.connect('row-activated', (_l, row) => {
      const map = this._maps[row.get_index()]
      this._button.popdown()
      if (map && map.id !== this._currentId) {
        this.activate_action('win.open-scene-by-id', GLib.Variant.new_string(map.id))
      }
    })
    this.set_child(this._plain)
  }

  set mapName(name: string) {
    this._plain.label = name
    this._title.label = name
  }

  setMaps(maps: readonly SwitcherMap[], currentId: string, resource: GameProjectResource | null): void {
    this._maps = maps
    this._currentId = currentId
    this._resource = resource
    const child = maps.length > 1 ? this._button : this._plain
    if (this.get_child() !== child) this.set_child(child)
  }

  /** The maps to offer elsewhere where the name has no room. */
  get maps(): readonly SwitcherMap[] {
    return this._maps
  }

  private _fill(): void {
    this._list.remove_all()
    for (const map of this._maps) {
      const box = new Gtk.Box({ spacing: 12, marginTop: 6, marginBottom: 6 })
      const picture = new MapPreview()
      picture.set_size_request(48, 36)
      if (this._resource?.maps.get(map.id)) void picture.setFromResource(this._resource, map.id)
      box.append(picture)
      box.append(
        new Gtk.Label({
          label: map.name,
          xalign: 0,
          hexpand: true,
          ellipsize: Pango.EllipsizeMode.END,
          maxWidthChars: 12,
        }),
      )
      box.append(new Gtk.Image({ iconName: 'object-select-symbolic', opacity: map.id === this._currentId ? 1 : 0 }))
      this._list.append(new Gtk.ListBoxRow({ child: box }))
    }
  }

  private static _nameLabel(): Gtk.Label {
    return new Gtk.Label({ ellipsize: Pango.EllipsizeMode.END, maxWidthChars: 14 })
  }
}
