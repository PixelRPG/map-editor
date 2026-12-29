import Adw from '@girs/adw-1'
import type Gtk from '@girs/gtk-4.0'
import { signalsOf } from '@pixelrpg/gjs'
import { gettext as _, ngettext } from 'gettext'

import type { CheckupLink } from '../../services/game-checkup.model.ts'
import type { FlagRow, FlagUsageRow } from '../../services/game-flags.model.ts'
import { linkNaming, listedRowName } from '../../services/link-row.ts'
import { type KeptRow, KeptRows } from './kept-rows.ts'
import { UsageRow } from './usage-row.ts'

/** "Used in 3 places" / "Not used yet" — the count shown in the flag's row. */
export function flagUsageSummary(count: number): string {
  if (count === 0) return _('Not used yet')
  return ngettext('Used in %d place', 'Used in %d places', count).replace('%d', String(count))
}

function usageWords({ access, mapName }: FlagUsageRow): string {
  const reads = access === 'read'
  if (!mapName) return reads ? _('Checks it') : _('Changes it')
  return (reads ? _('Checks it, on %s') : _('Changes it, on %s')).replace('%s', () => mapName)
}

export interface FlagRowCallbacks {
  onOpen(link: CheckupLink): void
  onRemove(row: FlagRow): void
  onRename(row: FlagRow): void
}

/**
 * One flag as an expandable row: the count in the subtitle, the places
 * that read or write it inside. A flag nothing uses says so and offers
 * its removal; a used one is refused by the store, which names this list.
 */
export class FlagListRow implements KeptRow<FlagRow> {
  readonly widget = new Adw.ExpanderRow({ useMarkup: false, titleLines: 1, subtitleLines: 2 })
  private readonly _rename = new Adw.ButtonRow({ title: _('Rename') })
  private readonly _remove = new Adw.ButtonRow({ title: _('Remove') })
  private readonly _usages: KeptRows<FlagUsageRow>
  private _row: FlagRow

  constructor(row: FlagRow, callbacks: FlagRowCallbacks) {
    this._row = row
    this.widget.set_name(listedRowName(row.id))
    const signals = signalsOf(this.widget)
    signals.connect(this._rename, 'activated', () => callbacks.onRename(this._row))
    // Added, not set: the row has classes of its own, which give it its height.
    this._remove.add_css_class('destructive-action')
    signals.connect(this._remove, 'activated', () => callbacks.onRemove(this._row))
    this.widget.add_row(this._rename)
    this.widget.add_row(this._remove)
    this._usages = new KeptRows(
      () => this._rename.get_parent() as Gtk.ListBox,
      (usage) => usage.key,
      (usage) => new UsageRow(usage, usageWords, (link) => callbacks.onOpen(linkNaming(link, this._row.id))),
    )
    this.show(row)
  }

  show(row: FlagRow): void {
    this._row = row
    this.widget.set_title(row.name)
    const used = flagUsageSummary(row.usages.length)
    this.widget.set_subtitle(row.isOwn ? `${_('Each on its own')} · ${used}` : used)
    this._usages.show(row.usages)
    this._rename.set_visible(row.isListed)
    this._remove.set_visible(row.usages.length === 0)
  }
}
