import Adw from '@girs/adw-1'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import { gettext as _, ngettext } from 'gettext'

import { signalsOf } from '../../utils/discard.ts'
import { type ItemChoice, itemDisplayName } from './item-picker.model.ts'
import type { Loot } from './loot.model.ts'

/** On the page of an enemy: what it leaves behind, and the way to the action that gives it. */
export class LootGroup extends Adw.PreferencesGroup {
  private readonly _row = new Adw.ActionRow({
    // Translators: a row on the page of an enemy: what the hero gets for beating it.
    title: _('What it leaves behind'),
    useMarkup: false,
    titleLines: 0,
    subtitleLines: 0,
    activatable: true,
  })

  static {
    GObject.registerClass({ GTypeName: 'PixelRpgLootGroup' }, LootGroup)
  }

  constructor(open: () => void) {
    super()
    this._row.add_prefix(new Gtk.Image({ iconName: 'starred-symbolic', valign: Gtk.Align.CENTER }))
    this._row.add_suffix(new Gtk.Image({ iconName: 'go-next-symbolic', valign: Gtk.Align.CENTER }))
    signalsOf(this).connect(this._row, 'activated', open)
    this.add(this._row)
  }

  /** `null` for one that leaves nothing to anybody. */
  showLoot(loot: Loot | null, items: readonly ItemChoice[]): void {
    this.set_visible(loot !== null)
    if (loot) this._row.set_subtitle(wordsOf(loot, items))
  }
}

function wordsOf({ itemIds, gold, dropItemId }: Loot, items: readonly ItemChoice[]): string {
  const nameOf = (id: string) => (id ? itemDisplayName(items, id, _('Missing item')) : _('Not chosen yet'))
  const left = itemIds.map(nameOf)
  if (gold > 0) left.push(ngettext('%d coin', '%d coins', gold).replace('%d', String(gold)))
  // Translators: %s is an item an enemy leaves behind now and then.
  if (dropItemId) left.push(_('sometimes %s').replace('%s', () => nameOf(dropItemId)))
  return left.length > 0 ? left.join(', ') : _('Nothing yet. Choose what your hero gets for beating it.')
}

GObject.type_ensure(LootGroup.$gtype)
