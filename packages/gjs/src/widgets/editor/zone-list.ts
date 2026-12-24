import Adw from '@girs/adw-1'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import { gettext as _, ngettext } from 'gettext'

import { ColourDot } from '../common/colour-dot.ts'
import type { ZoneRow } from './zone-list.model.ts'

/** Typed view of the signals {@link ZoneList} registers. */
export interface ZoneListSignals extends Adw.Bin.SignalSignatures {
  'zone-selected': (zoneId: string) => void
  'new-zone-requested': () => void
}

/**
 * The zones of the open map, one row each, and "New zone…". Without zones it
 * says what they are for. Pure view: the host pushes the rows in, with the
 * armed one marked, and hears what was tapped.
 */
export class ZoneList extends Adw.Bin {
  private _list = new Gtk.ListBox({ selectionMode: Gtk.SelectionMode.NONE, cssClasses: ['boxed-list'] })
  private _empty = new Gtk.Label({
    label: _('No zones yet. Mark an area of the map and give it a name.'),
    wrap: true,
    // Without it the label asks for its whole sentence as the page's width.
    maxWidthChars: 24,
    justify: Gtk.Justification.CENTER,
    cssClasses: ['dim-label'],
  })
  private _rows = new Map<string, Gtk.Widget>()
  private _create = new Gtk.Button({ label: _('New zone…'), halign: Gtk.Align.CENTER, cssClasses: ['pill'] })
  private _armedId: string | null = null
  /** What is on screen, so a stroke that changes no row does not rebuild them and lose the focus. */
  private _shown = ''

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgZoneList',
        Signals: {
          'zone-selected': { param_types: [GObject.TYPE_STRING] },
          'new-zone-requested': { param_types: [] },
        },
      },
      ZoneList,
    )
  }

  declare connect: GObject.SignalMethods<this, ZoneListSignals>['connect']
  declare emit: GObject.SignalMethods<this, ZoneListSignals>['emit']

  constructor() {
    super()
    const create = this._create
    create.connect('clicked', () => this.emit('new-zone-requested'))
    const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 12 })
    box.append(this._empty)
    box.append(this._list)
    box.append(create)
    this.set_child(box)
    this.setZones([])
  }

  setZones(zones: readonly ZoneRow[]): void {
    const next = JSON.stringify(zones)
    if (next === this._shown) return
    this._shown = next
    const root = this.get_root()
    const focus = root?.get_focus() ?? null
    const focused = [...this._rows].find(([, row]) => focus === row)?.[0]
    this._list.remove_all()
    this._rows.clear()
    this._armedId = zones.find((zone) => zone.armed)?.id ?? null
    for (const zone of zones) {
      const row = this._row(zone)
      this._rows.set(zone.id, row)
      this._list.append(row)
    }
    this._list.set_visible(zones.length > 0)
    this._empty.set_visible(zones.length === 0)
    if (focused) this._rows.get(focused)?.grab_focus()
  }

  /** Put the keyboard on the armed zone, else the first, else "New zone…" — also before the page is on screen. */
  focusList(): void {
    const focus = () => {
      const row = this._rows.get(this._armedId ?? '') ?? this._rows.values().next().value
      ;(row ?? this._create).grab_focus()
    }
    if (this.get_mapped()) {
      focus()
      return
    }
    // An unmapped widget refuses the focus, and the drawer's children are not mapped yet.
    const mapped = this.connect('map', () => {
      this.disconnect(mapped)
      focus()
    })
  }

  private _row(zone: ZoneRow): Adw.ActionRow {
    const size =
      zone.tiles === 0
        ? _('Not painted yet')
        : ngettext('%d tile', '%d tiles', zone.tiles).replace('%d', `${zone.tiles}`)
    const row = new Adw.ActionRow({
      useMarkup: false,
      title: zone.name,
      titleLines: 1,
      subtitle: size,
      activatable: true,
    })
    row.add_prefix(new ColourDot(zone.colour))
    const check = new Gtk.Image({ iconName: 'object-select-symbolic', visible: zone.armed })
    row.add_suffix(check)
    row.update_state([Gtk.AccessibleState.SELECTED], [zone.armed])
    row.connect('activated', () => this.emit('zone-selected', zone.id))
    return row
  }
}

GObject.type_ensure(ZoneList.$gtype)
