import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { signalsOf } from '@pixelrpg/gjs'

import type { CheckupLink } from '../../services/game-checkup.model.ts'
import type { UsageOwnerRow } from '../../services/usage-owner.model.ts'
import type { KeptRow } from './kept-rows.ts'
import { usageTitle } from './usage-title.ts'

/** One place that uses a flag or an item; a tap leads there. */
export class UsageRow<T extends UsageOwnerRow> implements KeptRow<T> {
  readonly widget = new Adw.ActionRow({ useMarkup: false, titleLines: 1, subtitleLines: 1 })
  private readonly _arrow = new Gtk.Image({ iconName: 'go-next-symbolic', valign: Gtk.Align.CENTER })
  private _link: CheckupLink | null = null

  constructor(
    usage: T,
    private readonly _describe: (usage: T) => string,
    onOpen: (link: CheckupLink) => void,
  ) {
    this.widget.add_suffix(this._arrow)
    signalsOf(this.widget).connect(this.widget, 'activated', () => {
      if (this._link) onOpen(this._link)
    })
    this.show(usage)
  }

  show(usage: T): void {
    this._link = usage.link
    this.widget.set_title(usageTitle(usage))
    this.widget.set_subtitle(this._describe(usage))
    this.widget.set_activatable(usage.link !== null)
    this._arrow.set_visible(usage.link !== null)
  }
}
