import Adw from '@girs/adw-1'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import { gettext as _, ngettext } from 'gettext'

import { discardChildren, signalsOf } from '../../utils/discard.ts'
import { sayChosen } from '../../utils/say-chosen.ts'
import { ColourDot } from '../common/colour-dot.ts'
import { TARGET_PX } from './choice-picker-row.ts'
import type { ZoneRow } from './zone-list.model.ts'

interface Row {
  row: Adw.ActionRow
  check: Gtk.Image
}

/** Typed view of the signals {@link ZoneList} registers. */
export interface ZoneListSignals extends Adw.Bin.SignalSignatures {
  'zone-selected': (zoneId: string) => void
  'new-zone-requested': () => void
  'zone-settings-requested': (zoneId: string) => void
}

/**
 * The zones of the open map, one row each with a "⋯" for its settings, and
 * "New zone…". Without zones it says what they are for. Pure view: the host pushes the rows in, with the
 * armed one marked, and hears what was tapped.
 */
export class ZoneList extends Adw.Bin {
  private _list = new Gtk.ListBox({ selectionMode: Gtk.SelectionMode.NONE, cssClasses: ['boxed-list'] })
  private _empty = new Gtk.Label({
    label: _('No zones yet. Mark an area of the map, for example to give it its own music or mood.'),
    wrap: true,
    // Without it the label asks for its whole sentence as the page's width.
    maxWidthChars: 24,
    justify: Gtk.Justification.CENTER,
    cssClasses: ['dim-label'],
  })
  private _rows = new Map<string, Row>()
  private _create = new Gtk.Button({ label: _('New zone…'), halign: Gtk.Align.CENTER, cssClasses: ['pill'] })
  private _armedId: string | null = null
  /** Which zones have rows, in which order and colour. */
  private _shown = ''

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgZoneList',
        Signals: {
          'zone-selected': { param_types: [GObject.TYPE_STRING] },
          'new-zone-requested': { param_types: [] },
          'zone-settings-requested': { param_types: [GObject.TYPE_STRING] },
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

  /**
   * The rows stay while the zones are the same ones: a rename, a stroke or
   * another armed zone only changes what they say, so the focus stays on them,
   * also for a dialog that gives it back afterwards.
   */
  setZones(zones: readonly ZoneRow[]): void {
    const next = JSON.stringify(zones.map(({ id, colour }) => [id, colour]))
    if (next !== this._shown) this._rebuild(zones)
    this._shown = next
    this._armedId = zones.find((zone) => zone.armed)?.id ?? null
    for (const zone of zones) this._fill(this._rows.get(zone.id) as Row, zone)
    this._list.set_visible(zones.length > 0)
    this._empty.set_visible(zones.length === 0)
  }

  /** Put the keyboard on the armed zone, else the first, else "New zone…" — also before the page is on screen. */
  focusList(): void {
    const focus = () => {
      const entry = this._rows.get(this._armedId ?? '') ?? this._rows.values().next().value
      ;(entry?.row ?? this._create).grab_focus()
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

  private _rebuild(zones: readonly ZoneRow[]): void {
    const focus = this.get_root()?.get_focus() ?? null
    // The focus may sit on a button inside the row.
    const focused = [...this._rows].find(([, { row }]) => focus === row || focus?.is_ancestor(row))?.[0]
    discardChildren(this._list)
    this._rows.clear()
    for (const zone of zones) {
      const entry = this._row(zone)
      this._rows.set(zone.id, entry)
      this._list.append(entry.row)
    }
    if (focused) this._rows.get(focused)?.row.grab_focus()
  }

  private _fill({ row, check }: Row, zone: ZoneRow): void {
    row.title = zone.name
    row.subtitle =
      zone.tiles === 0
        ? _('Not painted yet')
        : ngettext('%d tile', '%d tiles', zone.tiles).replace('%d', () => `${zone.tiles}`)
    check.visible = zone.armed
    sayChosen(row, zone.armed)
  }

  private _row(zone: ZoneRow): Row {
    const row = new Adw.ActionRow({ useMarkup: false, titleLines: 1, activatable: true })
    row.add_prefix(new ColourDot(zone.colour))
    const check = new Gtk.Image({ iconName: 'object-select-symbolic' })
    row.add_suffix(check)
    const settings = new Gtk.Button({
      iconName: 'view-more-symbolic',
      valign: Gtk.Align.CENTER,
      cssClasses: ['flat', 'circular'],
      widthRequest: TARGET_PX,
      heightRequest: TARGET_PX,
      tooltipText: _('Zone settings'),
    })
    signalsOf(settings).connect(settings, 'clicked', () => this.emit('zone-settings-requested', zone.id))
    row.add_suffix(settings)
    signalsOf(row).connect(row, 'activated', () => this.emit('zone-selected', zone.id))
    return { row, check }
  }
}

GObject.type_ensure(ZoneList.$gtype)
