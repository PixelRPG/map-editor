import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import Pango from '@girs/pango-1.0'
import type { GameProjectResource } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'

import { quietTip } from '../../utils/quiet-tip.ts'
import { scrollIntoView } from '../../utils/scroll-into-view.ts'
import { MapPreview } from './map-preview'

export interface SwitcherMap {
  id: string
  name: string
}

/**
 * The name of the open map beside "‹". With more than one map it is a button
 * that lists them with their pictures, in the order given. The open one is
 * marked in its place, and in sight.
 */
export class MapSwitcher extends Adw.Bin {
  private _maps: readonly SwitcherMap[] = []
  private _currentId: string | null = null
  private _resource: GameProjectResource | null = null
  private readonly _plain = MapSwitcher._nameLabel()
  /** All names on top of each other, the open one shown: as wide on every map. */
  private readonly _title = new Gtk.Stack({ vhomogeneous: true })
  private readonly _list = new Gtk.ListBox({ selectionMode: Gtk.SelectionMode.NONE })
  private readonly _button = quietTip(new Gtk.MenuButton({ tooltipText: _('Go to another map') }))

  static {
    GObject.registerClass({ GTypeName: 'PixelRpgMapSwitcher' }, MapSwitcher)
  }

  constructor() {
    super()
    this.add_css_class('map-switcher')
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
    this._showName()
  }

  /** Whatever stands behind the name keeps its place from map to map. */
  set keepsWidth(keeps: boolean) {
    this._title.set_hhomogeneous(keeps)
  }

  setMaps(maps: readonly SwitcherMap[], currentId: string, resource: GameProjectResource | null): void {
    this._maps = maps
    this._currentId = currentId
    this._resource = resource
    this._showName()
    const child = maps.length > 1 ? this._button : this._plain
    if (this.get_child() !== child) this.set_child(child)
  }

  private _showName(): void {
    for (let old = this._title.get_first_child(); old; old = this._title.get_first_child()) this._title.remove(old)
    const open = MapSwitcher._nameLabel(this._plain.label)
    for (const { id, name } of this._maps)
      if (id !== this._currentId) this._title.add_child(MapSwitcher._nameLabel(name))
    this._title.add_child(open)
    this._title.set_visible_child(open)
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
          maxWidthChars: 16,
        }),
      )
      box.append(new Gtk.Image({ iconName: 'object-select-symbolic', opacity: map.id === this._currentId ? 1 : 0 }))
      this._list.append(new Gtk.ListBoxRow({ child: box }))
    }
    const open = () => this._list.get_row_at_index(this._maps.findIndex(({ id }) => id === this._currentId))
    open()?.grab_focus()
    scrollIntoView(open)
  }

  private static _nameLabel(label = ''): Gtk.Label {
    return new Gtk.Label({ label, xalign: 0, ellipsize: Pango.EllipsizeMode.END, maxWidthChars: 14 })
  }
}
