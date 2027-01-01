import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { type ActionData, canConsume, ITEM_KINDS, sameJsonValue } from '@pixelrpg/engine'
import {
  type ActionPlace,
  calmNumberRow,
  canStartOn,
  collectActionIds,
  type ComponentRefOptions,
  discard,
  enterPressesBlue,
  finishTyping,
  type LocalizedEntryRow,
  localizedEntryRow,
  makeActionId,
  signalsOf,
  TextLanguageState,
  whenShown,
} from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import {
  draftNameText,
  type ItemDraft,
  itemDialogRows,
  itemDraftComplete,
  nameDraft,
  SLOT_CHOICES,
  type SlotChoice,
} from '../../services/items-edit.ts'
import type { Wardrobe } from '../../services/clothes.ts'
import type { ClothesWish } from '../../services/draw-clothes.ts'
import { withWordsOn, wordsOn } from '../../services/item-words.ts'
import { actionListField } from './action-list-field.ts'
import { itemGearGroups } from './item-gear-groups.ts'
import { itemPictureGroup } from './item-picture-group.ts'
import { itemKindLabels } from './items-list.ts'
import { oneOfGroup } from './one-of-group.ts'
import { wearerRows } from './wearer-rows.ts'

const DIALOG_WIDTH = 420
const PRICE_MAX = 999999
/** A game nobody is in yet. */
const NO_WARDROBE: Wardrobe = { wearers: [], fitting: () => [], canDraw: () => false }

/** The slot choices as the dialog says them: a plain name and one line under it. */
function slotChoices() {
  const texts: Record<SlotChoice, { title: string; subtitle: string }> = {
    none: { title: _('Nowhere'), subtitle: _('Just something to keep') },
    hand: { title: _('In a hand'), subtitle: _('Weapons like swords and spears, and tools') },
    head: { title: _('On the head'), subtitle: _('Hats, helmets and crowns') },
    body: { title: _('On the body'), subtitle: _('Clothes and armour') },
    charm: { title: _('A lucky charm'), subtitle: _('Something small that brings luck') },
  }
  return SLOT_CHOICES.map((value) => ({ value, ...texts[value] }))
}

/** The item form while it is open. */
export interface ItemDialog {
  readonly dialog: Adw.Dialog
  /** The project's lists changed under the form (a "New…" in its actions, a peer). */
  setRefOptions(options: ComponentRefOptions): void
  /** What the form holds now, saved or not. */
  draft(): ItemDraft
  /** Replace what using the item does. */
  setUseActions(actions: readonly ActionData[]): void
  /** Say that somebody removed the item meanwhile, or that it is back. Saving would make a new one, so it waits. */
  setGone(gone: boolean): void
  /** Show the action at `place` open; `then` runs once it is on screen. */
  revealAction(place: ActionPlace, then: () => void): void
}

/**
 * Present the add / change form for one item: Name, What kind, Picture,
 * Price. `onSave` gets the finished draft; the form stays when it answers `false`: the item is gone. Built imperatively like the
 * other Game-page dialogs: a throwaway form with no state worth keeping.
 */
export function presentItemDialog(
  parent: Gtk.Widget,
  options: {
    readonly title: string
    readonly draft: ItemDraft
    /** Whose form it is; nothing for a new one. */
    readonly itemId?: string
    readonly saveLabel: string
    /** There is no such item yet, so its picture follows its name. */
    readonly isNew?: boolean
    readonly refOptions: ComponentRefOptions
    readonly fullView: boolean
    /** Who can wear it, and which clothes there are; asked again each time, for both change under the form. */
    readonly wardrobe?: () => Wardrobe
    /** Opens the drawing page over the form, for the item as it is called now. */
    readonly drawClothes?: (
      parent: Gtk.Widget,
      wish: Omit<ClothesWish, 'itemId'>,
      onDrawn: (spriteSetId: string | null) => void,
    ) => void
  },
  onSave: (draft: ItemDraft) => boolean,
): ItemDialog {
  const draft: ItemDraft = { ...options.draft }
  let refOptions = options.refOptions

  // One switch for all the texts of the form.
  const language = new TextLanguageState()
  language.setLanguages(refOptions.languages)
  /** What the item is called with the letters typed so far. */
  const typedName = (): string => (language.locale === language.fallback ? name.field.row.get_text() : draft.name)

  const labels = itemKindLabels()
  const kinds = ITEM_KINDS.map((value) => ({
    value,
    title: labels[value],
    subtitle: value === 'gear' ? _('A weapon, clothes or a lucky charm') : undefined,
  }))
  const kindGroup = oneOfGroup(_('What kind'), kinds, draft.kind, (kind) => {
    draft.kind = kind
    sync()
  })
  const slotGroup = oneOfGroup(_('Where does it go?'), slotChoices(), draft.slot, (slot) => {
    draft.slot = slot
    showWearers()
    sync()
  })
  const gear = itemGearGroups(draft, () => sync())
  const picture = itemPictureGroup(draft, {
    isNew: options.isNew === true,
    fullView: options.fullView,
    refOptions: () => refOptions,
    typedName,
  })

  const wearers = wearerRows({
    wardrobe: options.wardrobe ?? (() => NO_WARDROBE),
    refOptions: () => refOptions,
    onChange: (sheets) => {
      draft.sheets = sheets
      showWearers()
      sync()
    },
    draw: (wearer, spriteSetId, onDrawn) =>
      options.drawClothes?.(
        dialog,
        { itemName: typedName().trim(), wearer, spriteSetId, sheets: draft.sheets },
        onDrawn,
      ),
  })
  const showWearers = (): void => wearers.show(draft.sheets, draft.slot === 'head', options.itemId)
  showWearers()

  const priceGroup = new Adw.PreferencesGroup()
  const priceRow = calmNumberRow(
    new Adw.SpinRow({
      title: _('Price'),
      subtitle: _('0 means it is not for sale.'),
      adjustment: new Gtk.Adjustment({ lower: 0, upper: PRICE_MAX, stepIncrement: 1, value: draft.price }),
      digits: 0,
    }),
  )
  priceGroup.add(priceRow)

  // Its own row for a letter or a note, though it is the first text of the list below.
  const words = textGroup(
    new Adw.PreferencesGroup({
      title: _('What is written on it'),
      description: _('Players can read it in their bag.'),
    }),
    () =>
      localizedEntryRow({
        title: _('Text'),
        state: language,
        get: () => wordsOn(draft.useActions),
        set: (text) => {
          const id = makeActionId('show-text', collectActionIds(draft.useActions))
          showUse(withWordsOn(draft.useActions, text, id))
        },
      }),
  )

  const useGroup = new Adw.PreferencesGroup({ title: _('What happens when you use it') })
  const consumedRow = new Adw.SwitchRow({
    title: _('Used up'),
    subtitle: _('One is gone from the bag afterwards.'),
    active: draft.useConsumed,
  })
  const useEditor = actionListField({
    ofItem: true,
    mayLeave: false,
    title: _('Then'),
    emptyText: _('Nothing happens yet. Add what should happen when someone uses this.'),
    ownerName: draft.name,
    refOptions: options.refOptions,
    fullView: options.fullView,
    actions: draft.useActions,
    onChange: (actions) => {
      draft.useActions = actions
      language.refreshAll()
    },
  })
  const showUse = (actions: readonly ActionData[]): void => {
    draft.useActions = [...actions]
    useEditor.setData({ type: 'actions', actions } as never)
  }
  useGroup.add(consumedRow)

  const name = textGroup(new Adw.PreferencesGroup(), () => {
    const field = localizedEntryRow({
      title: _('Name'),
      state: language,
      get: () => draftNameText(draft, language.languages),
      set: (text) => nameDraft(draft, text, language.languages),
    })
    signalsOf(field.row).connect(field.row, 'changed', () => {
      useEditor.setOwnerName(typedName())
      picture.nameChanged()
      sync()
    })
    return field
  })

  const { dialog, view, save, goneBanner } = formDialog(options.title, options.saveLabel, [
    name.widget,
    kindGroup,
    slotGroup,
    gear.effects,
    gear.swing,
    picture.widget,
    gear.seen,
    wearers.widget,
    words.widget,
    priceGroup,
    useGroup,
    useEditor,
  ])

  const sync = (): void => {
    gear.read()
    draft.price = Math.round(priceRow.get_value())
    draft.useConsumed = consumedRow.get_active()
    consumedRow.set_sensitive(canConsume({ kind: draft.kind }))
    const rows = itemDialogRows(draft)
    slotGroup.set_visible(rows.slot)
    gear.show(rows)
    wearers.widget.set_visible(rows.wearers && (options.wardrobe?.().wearers.length ?? 0) > 0)
    save.set_sensitive(itemDraftComplete({ ...draft, name: typedName() }) && !goneBanner.get_revealed())
  }
  /** Takes over what was typed and not finished yet. */
  const finish = (): void => {
    finishTyping(dialog)
    name.field.commit()
    words.field.commit()
    sync()
  }
  const setGone = (gone: boolean): void => {
    goneBanner.set_revealed(gone)
    sync()
  }
  signalsOf(priceRow).connect(priceRow, 'notify::value', sync)
  signalsOf(consumedRow).connect(consumedRow, 'notify::active', sync)
  signalsOf(save).connect(save, 'clicked', () => {
    finish()
    if (!save.get_sensitive()) return
    if (onSave({ ...draft })) dialog.close()
    else setGone(true)
  })
  sync()

  // Before `present`, which would otherwise choose "Cancel" for the first Enter. A
  // new item starts with its name; a finished one must not raise a phone's keyboard.
  canStartOn(view, options.title)
  dialog.set_focus(draft.name ? view : name.field.row)
  dialog.present(parent)
  return {
    dialog,
    setRefOptions: (next) => {
      const isOtherLanguages = !sameJsonValue(refOptions.languages, next.languages)
      refOptions = next
      showWearers()
      if (isOtherLanguages) {
        // What was typed is in the old languages.
        for (const text of [name, words]) text.takeOut()
        language.setLanguages(next.languages)
        for (const text of [name, words]) text.putIn()
        sync()
      }
      picture.refresh()
      useEditor.setRefOptions(next)
    },
    draft: () => {
      finish()
      return { ...draft }
    },
    setGone,
    setUseActions: (actions) => {
      showUse(actions)
      language.refreshAll()
    },
    revealAction: (place, then) => whenShown(useEditor, () => useEditor.reveal(place, then)),
  }
}

/** A text of the form in a group of its own. In another set of languages it is made anew. */
function textGroup(widget: Adw.PreferencesGroup, build: () => LocalizedEntryRow) {
  const made = (): LocalizedEntryRow => {
    const field = build()
    field.row.set_activates_default(true)
    widget.add(field.row)
    return field
  }
  const text = {
    widget,
    // No getter: the engine's cache for reading one keeps the last getter it met, and with it the closed form.
    field: made(),
    takeOut: (): void => {
      text.field.commit()
      text.field.dispose()
      discard(widget, text.field.row)
    },
    putIn: (): void => {
      text.field = made()
    },
  }
  return text
}

/** The dialog around `groups`, with its two buttons and the line that says that the item is gone. */
function formDialog(title: string, saveLabel: string, groups: readonly Gtk.Widget[]) {
  const box = new Gtk.Box({
    orientation: Gtk.Orientation.VERTICAL,
    spacing: 18,
    marginTop: 12,
    marginBottom: 24,
    marginStart: 12,
    marginEnd: 12,
  })
  for (const group of groups) box.append(group)

  const dialog = new Adw.Dialog({ title, contentWidth: DIALOG_WIDTH })
  const save = new Gtk.Button({ label: saveLabel })
  save.add_css_class('suggested-action')
  const cancel = new Gtk.Button({ label: _('Cancel') })
  signalsOf(cancel).connect(cancel, 'clicked', () => dialog.close())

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
  const goneBanner = new Adw.Banner({ title: _('This item is gone. Somebody removed it.') })
  view.add_top_bar(goneBanner)
  dialog.set_child(view)
  dialog.set_default_widget(save)
  enterPressesBlue(dialog)
  return { dialog, view, save, goneBanner }
}
