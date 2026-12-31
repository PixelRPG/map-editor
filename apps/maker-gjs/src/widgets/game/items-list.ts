import type Gdk from '@girs/gdk-4.0'
import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import type { ItemKind } from '@pixelrpg/engine'
import { fillOnceOpen, signalsOf } from '@pixelrpg/gjs'
import { gettext as _, ngettext } from 'gettext'

import type { CheckupLink } from '../../services/game-checkup.model.ts'
import type { ItemRow, ItemUsageRow } from '../../services/game-items.model.ts'
import { linkNaming } from '../../services/link-row.ts'
import type { FlagListRow } from './flags-list.ts'
import { type KeptRow, KeptRows } from './kept-rows.ts'
import { UsageRow } from './usage-row.ts'

/** Side of the picture in an item's row, in px. */
const ICON_SIZE = 32

/** The three plain choices of "What kind", in the order the dialog lists them. */
export function itemKindLabels(): Record<ItemKind, string> {
  return {
    thing: _('A thing'),
    key: _('A key'),
    gear: _('Something you wear or hold'),
  }
}

/** "Used in 3 places" / "Not used yet" — the count shown in the item's row. */
export function itemUsageSummary(count: number): string {
  if (count === 0) return _('Not used yet')
  return ngettext('Used in %d place', 'Used in %d places', count).replace('%d', String(count))
}

function usageWords({ via, mapName }: ItemUsageRow): string {
  const sentences: Record<ItemUsageRow['via'], [string, string]> = {
    'give-item': [_('Gives it'), _('Gives it, on %s')],
    'take-item': [_('Takes it'), _('Takes it, on %s')],
    equip: [_('Equips it'), _('Equips it, on %s')],
    'has-item': [_('Checks for it'), _('Checks for it, on %s')],
    'item-component': [_('Lies there to pick up'), _('Lies there to pick up, on %s')],
    shop: [_('Sells it'), _('Sells it, on %s')],
    outfit: [_('Wears or holds it'), _('Wears or holds it, on %s')],
    inside: [_('Is in it'), _('Is in it, on %s')],
    'hostile-drop': [_('Drops it'), _('Drops it, on %s')],
  }
  const [plain, onMap] = sentences[via]
  return mapName ? onMap.replace('%s', () => mapName) : plain
}

export interface ItemRowCallbacks {
  onOpen(link: CheckupLink): void
  onEdit(row: ItemRow): void
  onRemove(row: ItemRow): void
}

/** An item with its picture, which arrives after the page itself. */
export interface ItemWithIcon {
  readonly row: ItemRow
  readonly icon: Gdk.Paintable | null
}

/**
 * One item as an expandable row: icon, name, a badge for a key or gear,
 * the count in the subtitle. Inside: the places that name it, "Change"
 * and "Delete item". Delete stays insensitive while anything names the
 * item (the store refuses it too); the list above says where. All of that
 * is made once somebody opens the row, as in {@link FlagListRow}.
 */
export class ItemListRow implements KeptRow<ItemWithIcon> {
  readonly widget = new Adw.ExpanderRow({ useMarkup: false, titleLines: 1, subtitleLines: 0 })
  // One fixed slot for every row, so the names line up whether the row
  // has a sprite or only the fallback symbol. The sprite paintable draws
  // itself nearest-neighbour at whatever size the slot gives it.
  private readonly _picture = new Gtk.Image({
    widthRequest: ICON_SIZE,
    heightRequest: ICON_SIZE,
    valign: Gtk.Align.CENTER,
    overflow: Gtk.Overflow.HIDDEN,
  })
  private readonly _badge = new Gtk.Label({ valign: Gtk.Align.CENTER, cssClasses: ['caption-heading', 'accent'] })
  private _row: ItemRow
  /** `null` until the row was open once. */
  private _showInside: ((row: ItemRow) => void) | null = null

  constructor(item: ItemWithIcon, callbacks: ItemRowCallbacks) {
    this._row = item.row
    this.widget.add_prefix(this._picture)
    this.widget.add_suffix(this._badge)
    this.show(item)
    fillOnceOpen(this.widget, () => {
      this._showInside = this._fill(callbacks)
      this._showInside(this._row)
    })
  }

  private _fill(callbacks: ItemRowCallbacks): (row: ItemRow) => void {
    const remove = new Adw.ButtonRow({ title: _('Delete item') })
    const edit = new Adw.ButtonRow({ title: _('Change item'), startIconName: 'document-edit-symbolic' })
    const signals = signalsOf(this.widget)
    signals.connect(edit, 'activated', () => callbacks.onEdit(this._row))
    // Added, not set: the row has classes of its own, which give it its height.
    remove.add_css_class('destructive-action')
    signals.connect(remove, 'activated', () => callbacks.onRemove(this._row))
    this.widget.add_row(edit)
    this.widget.add_row(remove)
    const usages = new KeptRows<ItemUsageRow>(
      () => edit.get_parent() as Gtk.ListBox,
      (usage) => usage.key,
      (usage) => new UsageRow(usage, usageWords, (link) => callbacks.onOpen(linkNaming(link, this._row.id))),
    )
    return (row) => {
      usages.show(row.usages)
      remove.set_sensitive(row.usages.length === 0)
    }
  }

  show({ row, icon }: ItemWithIcon): void {
    this._row = row
    this.widget.set_title(row.name)
    this.widget.set_subtitle(itemUsageSummary(row.usages.length))
    this._picture.set_pixel_size(icon ? ICON_SIZE : 16)
    if (icon) this._picture.set_from_paintable(icon)
    else this._picture.set_from_icon_name('package-x-generic-symbolic')
    // A plain thing needs no word beside it.
    this._badge.set_visible(row.kind !== 'thing')
    this._badge.set_label(row.kind === 'key' ? _('Key') : _('Gear'))
    this._showInside?.(row)
  }
}
