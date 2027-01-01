import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { ITEM_SWINGS, MODIFIER_LIMIT, type SwingId } from '@pixelrpg/engine'
import { calmNumberRow, signalsOf, wholeChoices } from '@pixelrpg/gjs'
import { gettext as _, pgettext } from 'gettext'

import type { ItemDraft, itemDialogRows } from '../../services/items-edit.ts'

/** What each swing means, in the same voice as its name. */
function swingTexts(): Record<SwingId, { title: string; note: string }> {
  return {
    quick: { title: _('Quick and close'), note: _('Hits only what is right next to you, and swings again fast') },
    steady: { title: _('Steady'), note: _('A middle way: one step of reach and an even pace') },
    long: {
      title: _('Slow but reaches further'),
      note: _('A spear hits things a step further away, but takes longer between swings'),
    },
  }
}

export interface ItemGearGroups {
  readonly effects: Adw.PreferencesGroup
  readonly swing: Adw.PreferencesGroup
  readonly seen: Adw.PreferencesGroup
  /** Writes what the rows say into the draft. */
  read(): void
  /** Shows those of the groups that fit what the draft is now. */
  show(rows: ReturnType<typeof itemDialogRows>): void
}

/** What only gear has in the form of an item: what it does for whoever carries it, how it swings and whether one sees it. */
export function itemGearGroups(draft: ItemDraft, onChange: () => void): ItemGearGroups {
  const effects = new Adw.PreferencesGroup({
    // Translators: the heading over what an item changes in the one who carries it.
    title: pgettext('item', 'What it does'),
    description: _('Only while you are holding or wearing it.'),
  })
  const [attack, defense, maxHp] = [
    modifierRow(_('Stronger attacks'), draft.attack),
    modifierRow(_('Better defence'), draft.defense),
    modifierRow(_('More hearts'), draft.maxHp),
  ]
  for (const row of [attack, defense, maxHp]) {
    effects.add(row)
    signalsOf(row).connect(row, 'notify::value', onChange)
  }

  const swings = swingTexts()
  const swingRow = new Adw.ComboRow({
    title: _('How does it swing?'),
    model: Gtk.StringList.new(ITEM_SWINGS.map((id) => swings[id].title)),
  })
  wholeChoices(swingRow)
  swingRow.set_selected(ITEM_SWINGS.indexOf(draft.swing))
  signalsOf(swingRow).connect(swingRow, 'notify::selected', onChange)
  const swing = new Adw.PreferencesGroup()
  swing.add(swingRow)

  const seenRow = new Adw.SwitchRow({ active: draft.isSeen })
  signalsOf(seenRow).connect(seenRow, 'notify::active', onChange)
  const seen = new Adw.PreferencesGroup()
  seen.add(seenRow)

  return {
    effects,
    swing,
    seen,
    read: () => {
      draft.attack = Math.round(attack.get_value())
      draft.defense = Math.round(defense.get_value())
      draft.maxHp = Math.round(maxHp.get_value())
      draft.swing = ITEM_SWINGS[swingRow.get_selected()] ?? 'steady'
      draft.isSeen = seenRow.get_active()
    },
    show: (rows) => {
      effects.set_visible(rows.effects)
      swing.set_visible(rows.swing)
      swingRow.set_subtitle(swings[draft.swing].title)
      swing.set_description(swings[draft.swing].note)
      seen.set_visible(rows.isSeen)
      const isHeld = draft.slot === 'hand'
      const worn = draft.slot === 'head' ? _('Seen on the head') : _('Seen when somebody wears it')
      seenRow.set_title(isHeld ? _('Seen in the hand') : worn)
      seenRow.set_subtitle(
        isHeld ? _('Everybody can see who is holding it.') : _('Everybody can see who is wearing it.'),
      )
    },
  }
}

function modifierRow(title: string, value: number): Adw.SpinRow {
  const adjustment = new Gtk.Adjustment({ lower: -MODIFIER_LIMIT, upper: MODIFIER_LIMIT, stepIncrement: 1, value: 0 })
  const row = calmNumberRow(new Adw.SpinRow({ title, adjustment, digits: 0 }))
  row.set_value(value)
  return row
}
