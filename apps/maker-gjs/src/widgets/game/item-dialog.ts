import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import {
  type ActionData,
  canConsume,
  ITEM_KINDS,
  ITEM_SLOTS,
  type ItemKind,
  MODIFIER_LIMIT,
  type SlotId,
} from '@pixelrpg/engine'
import { type ComponentRefOptions, EventActionListEditor, slotHints, slotLabels } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import { type ItemDraft, itemDraftComplete } from '../../services/items-edit.ts'
import { itemKindLabels } from './items-list.ts'

const DIALOG_WIDTH = 420
const PRICE_MAX = 999999
const PICTURE_MAX = 99999

/** A sprite sheet the picture can come from. */
export interface PictureSheet {
  readonly id: string
  readonly name: string
}

/**
 * Present the add / change form for one item: Name, What kind, Picture,
 * Price. `onSave` gets the finished draft. Built imperatively like the
 * other Game-page dialogs: a throwaway form with no state worth keeping.
 */
export function presentItemDialog(
  parent: Gtk.Widget,
  options: {
    readonly title: string
    readonly draft: ItemDraft
    readonly saveLabel: string
    readonly sheets: readonly PictureSheet[]
    readonly refOptions: ComponentRefOptions
  },
  onSave: (draft: ItemDraft) => void,
): Adw.Dialog {
  const draft: ItemDraft = { ...options.draft }
  const sheets = options.sheets

  const nameRow = new Adw.EntryRow({ title: _('Name'), text: draft.name, activatesDefault: true })
  const nameGroup = new Adw.PreferencesGroup()
  nameGroup.add(nameRow)

  const kindGroup = new Adw.PreferencesGroup({ title: _('What kind') })
  const labels = itemKindLabels()
  let first: Gtk.CheckButton | null = null
  for (const kind of ITEM_KINDS) {
    const check = new Gtk.CheckButton({ active: kind === draft.kind })
    if (first) check.set_group(first)
    else first = check
    const row = new Adw.ActionRow({ title: labels[kind], activatableWidget: check })
    row.add_prefix(check)
    check.connect('toggled', () => {
      if (check.get_active()) {
        draft.kind = kind as ItemKind
        consumedRow.set_sensitive(canConsume({ kind: draft.kind }))
        gearGroup.set_visible(draft.kind === 'gear')
        modifierGroup.set_visible(draft.kind === 'gear')
      }
    })
    kindGroup.add(row)
  }

  const gearGroup = new Adw.PreferencesGroup({ title: _('Where it goes') })
  const slotNames = slotLabels()
  const slotNotes = slotHints()
  let firstSlot: Gtk.CheckButton | null = null
  for (const slot of ITEM_SLOTS) {
    const check = new Gtk.CheckButton({ active: slot === draft.slot })
    if (firstSlot) check.set_group(firstSlot)
    else firstSlot = check
    const row = new Adw.ActionRow({ title: slotNames[slot], subtitle: slotNotes[slot], activatableWidget: check })
    row.add_prefix(check)
    check.connect('toggled', () => {
      if (check.get_active()) draft.slot = slot as SlotId
    })
    gearGroup.add(row)
  }

  const modifierGroup = new Adw.PreferencesGroup({
    title: _('What it adds'),
    description: _('Only while you are holding or wearing it.'),
  })
  const modifierRow = (title: string): Adw.SpinRow =>
    new Adw.SpinRow({
      title,
      adjustment: new Gtk.Adjustment({ lower: -MODIFIER_LIMIT, upper: MODIFIER_LIMIT, stepIncrement: 1, value: 0 }),
      digits: 0,
    })
  const attackRow = modifierRow(_('Attack'))
  const defenseRow = modifierRow(_('Defense'))
  const heartsRow = modifierRow(_('Extra hearts'))
  attackRow.set_value(draft.attack)
  defenseRow.set_value(draft.defense)
  heartsRow.set_value(draft.maxHp)
  for (const row of [attackRow, defenseRow, heartsRow]) modifierGroup.add(row)

  const pictureGroup = new Adw.PreferencesGroup({ title: _('Picture') })
  const sheetRow = new Adw.ComboRow({
    title: _('Drawn from'),
    model: Gtk.StringList.new([_('(None)'), ...sheets.map((s) => s.name)]),
    selected: Math.max(0, sheets.findIndex((s) => s.id === draft.spriteSetId) + 1),
  })
  const pictureNumberRow = new Adw.SpinRow({
    title: _('Picture number'),
    adjustment: new Gtk.Adjustment({ lower: 0, upper: PICTURE_MAX, stepIncrement: 1, value: draft.spriteId }),
    digits: 0,
  })
  pictureGroup.add(sheetRow)
  pictureGroup.add(pictureNumberRow)

  const priceGroup = new Adw.PreferencesGroup()
  const priceRow = new Adw.SpinRow({
    title: _('Price'),
    subtitle: _('0 means it is not for sale.'),
    adjustment: new Gtk.Adjustment({ lower: 0, upper: PRICE_MAX, stepIncrement: 1, value: draft.price }),
    digits: 0,
  })
  priceGroup.add(priceRow)

  const useGroup = new Adw.PreferencesGroup({ title: _('What happens when you use it') })
  const consumedRow = new Adw.SwitchRow({
    title: _('Used up'),
    subtitle: _('One is gone from the bag afterwards.'),
    active: draft.useConsumed,
  })
  const useEditor = new EventActionListEditor({ nested: true, title: _('Then') })
  useEditor.setRefOptions(options.refOptions)
  useEditor.setData({ type: 'actions', actions: draft.useActions } as never)
  useEditor.connect('data-changed', (_e, json) => {
    draft.useActions = (JSON.parse(json) as { actions: ActionData[] }).actions
  })
  useGroup.add(consumedRow)

  const box = new Gtk.Box({
    orientation: Gtk.Orientation.VERTICAL,
    spacing: 18,
    marginTop: 12,
    marginBottom: 24,
    marginStart: 12,
    marginEnd: 12,
  })
  for (const group of [nameGroup, kindGroup, gearGroup, modifierGroup, pictureGroup, priceGroup, useGroup, useEditor])
    box.append(group)

  const dialog = new Adw.Dialog({ title: options.title, contentWidth: DIALOG_WIDTH })
  const save = new Gtk.Button({ label: options.saveLabel })
  save.add_css_class('suggested-action')
  const cancel = new Gtk.Button({ label: _('Cancel') })
  cancel.connect('clicked', () => dialog.close())

  const header = new Adw.HeaderBar({ showStartTitleButtons: false, showEndTitleButtons: false })
  header.pack_start(cancel)
  header.pack_end(save)
  // The buttons fill a phone's header, so the title would be cut to "Gegenst…".
  header.set_title_widget(new Gtk.Label())

  const view = new Adw.ToolbarView({
    content: new Gtk.ScrolledWindow({
      hscrollbarPolicy: Gtk.PolicyType.NEVER,
      propagateNaturalHeight: true,
      child: box,
    }),
  })
  view.add_top_bar(header)
  dialog.set_child(view)
  dialog.set_default_widget(save)

  const sync = (): void => {
    draft.name = nameRow.get_text()
    const sheet = sheets[sheetRow.get_selected() - 1]
    draft.spriteSetId = sheet?.id ?? ''
    draft.spriteId = Math.round(pictureNumberRow.get_value())
    draft.price = Math.round(priceRow.get_value())
    draft.useConsumed = consumedRow.get_active()
    draft.attack = Math.round(attackRow.get_value())
    draft.defense = Math.round(defenseRow.get_value())
    draft.maxHp = Math.round(heartsRow.get_value())
    consumedRow.set_sensitive(canConsume({ kind: draft.kind }))
    gearGroup.set_visible(draft.kind === 'gear')
    modifierGroup.set_visible(draft.kind === 'gear')
    pictureNumberRow.set_visible(sheet !== undefined)
    save.set_sensitive(itemDraftComplete(draft))
  }
  nameRow.connect('changed', sync)
  sheetRow.connect('notify::selected', sync)
  pictureNumberRow.connect('notify::value', sync)
  priceRow.connect('notify::value', sync)
  consumedRow.connect('notify::active', sync)
  for (const row of [attackRow, defenseRow, heartsRow]) row.connect('notify::value', sync)
  save.connect('clicked', () => {
    sync()
    if (!itemDraftComplete(draft)) return
    dialog.close()
    onSave({ ...draft })
  })
  sync()

  dialog.present(parent)
  nameRow.grab_focus()
  return dialog
}
