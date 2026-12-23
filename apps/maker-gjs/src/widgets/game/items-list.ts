import type Gdk from '@girs/gdk-4.0'
import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import type { ItemKind } from '@pixelrpg/engine'
import { gettext as _, ngettext } from 'gettext'

import type { CheckupLink } from '../../services/game-checkup.model.ts'
import type { ItemRow, ItemUsageRow } from '../../services/game-items.model.ts'
import { usageTitle } from './usage-title.ts'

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

function usageRow(usage: ItemUsageRow, onOpen: (link: CheckupLink) => void): Adw.ActionRow {
  const where = usage.mapName
  const sentences: Record<ItemUsageRow['via'], [string, string]> = {
    'give-item': [_('Gives it'), _('Gives it, on %s')],
    'take-item': [_('Takes it'), _('Takes it, on %s')],
    equip: [_('Equips it'), _('Equips it, on %s')],
    'has-item': [_('Checks for it'), _('Checks for it, on %s')],
    'item-component': [_('Lies there to pick up'), _('Lies there to pick up, on %s')],
    'hostile-drop': [_('Drops it'), _('Drops it, on %s')],
  }
  const [plain, onMap] = sentences[usage.via]
  const row = new Adw.ActionRow({
    title: usageTitle(usage),
    subtitle: where ? onMap.replace('%s', where) : plain,
    useMarkup: false,
    titleLines: 1,
    subtitleLines: 1,
    activatable: usage.link !== null,
  })
  if (usage.link) {
    const link = usage.link
    row.add_suffix(new Gtk.Image({ iconName: 'go-next-symbolic', valign: Gtk.Align.CENTER }))
    row.connect('activated', () => onOpen(link))
  }
  return row
}

/** The small word beside a key or a piece of gear; a plain thing needs none. */
function kindBadge(kind: ItemKind): Gtk.Label | null {
  if (kind === 'thing') return null
  const badge = new Gtk.Label({
    label: kind === 'key' ? _('Key') : _('Gear'),
    valign: Gtk.Align.CENTER,
    cssClasses: ['caption-heading', 'accent'],
  })
  return badge
}

/**
 * One item as an expandable row: icon, name, a badge for a key or gear,
 * the count in the subtitle. Inside: the places that name it, "Change"
 * and "Remove item". Remove stays insensitive while anything names the
 * item (the store refuses it too); the list above says where.
 */
export function buildItemRow(
  row: ItemRow,
  onOpen: (link: CheckupLink) => void,
  onEdit: () => void,
  onRemove: () => void,
  icon: Gdk.Paintable | null = null,
): Adw.ExpanderRow {
  const expander = new Adw.ExpanderRow({
    title: row.name,
    subtitle: itemUsageSummary(row.usages.length),
    useMarkup: false,
    titleLines: 1,
    subtitleLines: 1,
  })
  // One fixed slot for every row, so the names line up whether the row
  // has a sprite or only the fallback symbol. The sprite paintable draws
  // itself nearest-neighbour at whatever size the slot gives it.
  const slot = new Adw.Bin({
    widthRequest: ICON_SIZE,
    heightRequest: ICON_SIZE,
    valign: Gtk.Align.CENTER,
    overflow: Gtk.Overflow.HIDDEN,
  })
  slot.child = icon
    ? new Gtk.Image({ paintable: icon, pixelSize: ICON_SIZE, halign: Gtk.Align.CENTER, valign: Gtk.Align.CENTER })
    : new Gtk.Image({
        iconName: 'package-x-generic-symbolic',
        pixelSize: 16,
        halign: Gtk.Align.CENTER,
        valign: Gtk.Align.CENTER,
      })
  expander.add_prefix(slot)
  const badge = kindBadge(row.kind)
  if (badge) expander.add_suffix(badge)
  for (const usage of row.usages) expander.add_row(usageRow(usage, onOpen))
  const edit = new Adw.ButtonRow({ title: _('Change item'), startIconName: 'document-edit-symbolic' })
  edit.connect('activated', onEdit)
  expander.add_row(edit)
  const remove = new Adw.ButtonRow({ title: _('Remove item') })
  remove.add_css_class('destructive-action')
  remove.set_sensitive(row.usages.length === 0)
  remove.connect('activated', onRemove)
  expander.add_row(remove)
  return expander
}
