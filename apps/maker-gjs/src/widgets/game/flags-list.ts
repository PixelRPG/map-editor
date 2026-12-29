import Adw from '@girs/adw-1'
import type Gtk from '@girs/gtk-4.0'
import { fillOnceOpen, signalsOf } from '@pixelrpg/gjs'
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
 * What is inside is made once somebody opens the row: a game remembers a lot,
 * in many places, and most of the widgets of the Game page were in there.
 */
export class FlagListRow implements KeptRow<FlagRow> {
  readonly widget = new Adw.ExpanderRow({ useMarkup: false, titleLines: 1, subtitleLines: 2 })
  private _row: FlagRow
  /** `null` until the row was open once. */
  private _showInside: ((row: FlagRow) => void) | null = null

  constructor(row: FlagRow, callbacks: FlagRowCallbacks) {
    this._row = row
    this.widget.set_name(listedRowName(row.id))
    this.show(row)
    fillOnceOpen(this.widget, () => {
      this._showInside = this._fill(callbacks)
      this._showInside(this._row)
    })
  }

  private _fill(callbacks: FlagRowCallbacks): (row: FlagRow) => void {
    const rename = new Adw.ButtonRow({ title: _('Rename') })
    const remove = new Adw.ButtonRow({ title: _('Remove') })
    const signals = signalsOf(this.widget)
    signals.connect(rename, 'activated', () => callbacks.onRename(this._row))
    // Added, not set: the row has classes of its own, which give it its height.
    remove.add_css_class('destructive-action')
    signals.connect(remove, 'activated', () => callbacks.onRemove(this._row))
    this.widget.add_row(rename)
    this.widget.add_row(remove)
    const usages = new KeptRows<FlagUsageRow>(
      () => rename.get_parent() as Gtk.ListBox,
      (usage) => usage.key,
      (usage) => new UsageRow(usage, usageWords, (link) => callbacks.onOpen(linkNaming(link, this._row.id))),
    )
    return (row) => {
      usages.show(row.usages)
      rename.set_visible(row.isListed)
      remove.set_visible(row.usages.length === 0)
    }
  }

  show(row: FlagRow): void {
    this._row = row
    this.widget.set_title(row.name)
    const used = flagUsageSummary(row.usages.length)
    this.widget.set_subtitle(row.isOwn ? `${_('Each on its own')} · ${used}` : used)
    this._showInside?.(row)
  }
}
