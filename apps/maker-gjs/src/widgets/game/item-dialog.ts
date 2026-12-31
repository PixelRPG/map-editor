import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import {
  type ActionData,
  canConsume,
  ITEM_KINDS,
  ITEM_SWINGS,
  type ItemKind,
  type LocalizedText,
  MODIFIER_LIMIT,
  ownText,
  sameJsonValue,
  type SwingId,
} from '@pixelrpg/engine'
import {
  type ActionPlace,
  calmNumberRow,
  canStartOn,
  collectActionIds,
  type ComponentRefOptions,
  discard,
  enterPressesBlue,
  fewCarriedPictures,
  finishTyping,
  type LocalizedEntryRow,
  localizedEntryRow,
  makeActionId,
  noPictureHasIt,
  type Picture,
  pictureFinder,
  pictureRow,
  signalsOf,
  TextLanguageState,
  whenShown,
  wholeChoices,
} from '@pixelrpg/gjs'
import { gettext as _, pgettext } from 'gettext'

import {
  type ItemDraft,
  itemDialogRows,
  itemDraftComplete,
  SLOT_CHOICES,
  type SlotChoice,
} from '../../services/items-edit.ts'
import type { Wardrobe } from '../../services/clothes.ts'
import type { ClothesWish } from '../../services/draw-clothes.ts'
import { withWordsOn, wordsOn } from '../../services/item-words.ts'
import { actionListField } from './action-list-field.ts'
import { itemKindLabels } from './items-list.ts'
import { wearerRows } from './wearer-rows.ts'

const DIALOG_WIDTH = 420
const PRICE_MAX = 999999
/** A game nobody is in yet. */
const NO_WARDROBE: Wardrobe = { wearers: [], fitting: () => [], canDraw: () => false }
const NO_PICTURE: Picture = { spriteSetId: '', spriteId: 0 }

/** The slot choices as the dialog says them: a plain name and one line under it. */
function slotChoiceTexts(): Record<SlotChoice, { title: string; note: string }> {
  return {
    none: { title: _('Nowhere'), note: _('Just something to keep') },
    hand: { title: _('In a hand'), note: _('Weapons like swords and spears, and tools') },
    head: { title: _('On the head'), note: _('Hats, helmets and crowns') },
    body: { title: _('On the body'), note: _('Clothes and armour') },
    charm: { title: _('A lucky charm'), note: _('Something small that brings luck') },
  }
}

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
  const nameGroup = new Adw.PreferencesGroup()
  const nameText = (): LocalizedText => ({ [language.fallback]: draft.name, ...draft.otherNames })
  const putName = (next: LocalizedText): void => {
    const { default: first, others } = language.languages
    const say = (code: string) => ownText(next, code, language.languages) ?? ''
    draft.name = say(first)
    // An emptied one stays as such: that takes it away from the item.
    const known = others.filter((code) => say(code) || Object.hasOwn(draft.otherNames, code))
    draft.otherNames = Object.fromEntries(known.map((code) => [code, say(code)]))
  }
  /** What the item is called with the letters typed so far. */
  const typedName = (): string => {
    const typed = nameField.row.get_text()
    return language.locale === language.fallback ? typed : draft.name
  }
  const buildName = (): LocalizedEntryRow => {
    const field = localizedEntryRow({ title: _('Name'), state: language, get: nameText, set: putName })
    field.row.set_activates_default(true)
    signalsOf(field.row).connect(field.row, 'changed', () => {
      useEditor.setOwnerName(typedName())
      dressAsNamed()
      sync()
    })
    nameGroup.add(field.row)
    return field
  }

  const kindGroup = new Adw.PreferencesGroup({ title: _('What kind') })
  const labels = itemKindLabels()
  let first: Gtk.CheckButton | null = null
  for (const kind of ITEM_KINDS) {
    const check = new Gtk.CheckButton({ active: kind === draft.kind })
    if (first) check.set_group(first)
    else first = check
    const row = new Adw.ActionRow({ title: labels[kind], activatableWidget: check })
    if (kind === 'gear') row.set_subtitle(_('A weapon, clothes or a lucky charm'))
    row.add_prefix(check)
    signalsOf(check).connect(check, 'toggled', () => {
      if (check.get_active()) {
        draft.kind = kind as ItemKind
        sync()
      }
    })
    kindGroup.add(row)
  }

  const slotGroup = new Adw.PreferencesGroup({ title: _('Where does it go?') })
  const slotTexts = slotChoiceTexts()
  let firstSlot: Gtk.CheckButton | null = null
  for (const choice of SLOT_CHOICES) {
    const check = new Gtk.CheckButton({ active: choice === draft.slot })
    if (firstSlot) check.set_group(firstSlot)
    else firstSlot = check
    const row = new Adw.ActionRow({
      title: slotTexts[choice].title,
      subtitle: slotTexts[choice].note,
      activatableWidget: check,
    })
    row.add_prefix(check)
    signalsOf(check).connect(check, 'toggled', () => {
      if (check.get_active()) {
        draft.slot = choice
        showWearers()
        sync()
      }
    })
    slotGroup.add(row)
  }

  const effectsGroup = new Adw.PreferencesGroup({
    // Translators: the heading over what an item changes in the one who carries it.
    title: pgettext('item', 'What it does'),
    description: _('Only while you are holding or wearing it.'),
  })
  const modifierRow = (title: string): Adw.SpinRow =>
    calmNumberRow(
      new Adw.SpinRow({
        title,
        adjustment: new Gtk.Adjustment({ lower: -MODIFIER_LIMIT, upper: MODIFIER_LIMIT, stepIncrement: 1, value: 0 }),
        digits: 0,
      }),
    )
  const attackRow = modifierRow(_('Stronger attacks'))
  const defenseRow = modifierRow(_('Better defence'))
  const heartsRow = modifierRow(_('More hearts'))
  attackRow.set_value(draft.attack)
  defenseRow.set_value(draft.defense)
  heartsRow.set_value(draft.maxHp)
  for (const row of [attackRow, defenseRow, heartsRow]) effectsGroup.add(row)

  const swings = swingTexts()
  const swingRow = new Adw.ComboRow({
    title: _('How does it swing?'),
    model: Gtk.StringList.new(ITEM_SWINGS.map((id) => swings[id].title)),
  })
  wholeChoices(swingRow)
  swingRow.set_selected(ITEM_SWINGS.indexOf(draft.swing))
  const swingGroup = new Adw.PreferencesGroup()
  const showSwingNote = (): void => {
    swingRow.set_subtitle(swings[draft.swing].title)
    swingGroup.set_description(swings[draft.swing].note)
  }
  showSwingNote()
  swingGroup.add(swingRow)

  const pictureGroup = new Adw.PreferencesGroup()
  const noPicture = new Gtk.Button({
    iconName: 'user-trash-symbolic',
    tooltipText: _('Take the picture away'),
    valign: Gtk.Align.CENTER,
  })
  noPicture.add_css_class('flat')
  const picture = pictureRow({
    refOptions: () => refOptions,
    setKey: 'spriteSetId',
    isCarried: true,
    isStored: ({ spriteSetId, spriteId }) =>
      !options.isNew && options.draft.spriteSetId === spriteSetId && options.draft.spriteId === spriteId,
    fullView: options.fullView,
    onPick: (pick) => takePicture(pick),
  })
  picture.row.add_suffix(noPicture)
  const showPicture = ({ spriteSetId, spriteId }: Picture, note?: string): void => {
    draft.spriteSetId = spriteSetId
    draft.spriteId = spriteId
    noPicture.set_visible(spriteSetId !== '')
    picture.show({ type: 'picture', spriteSetId, spriteId }, note)
  }
  // The picture somebody chose, or took away, stays whatever the name becomes.
  let find: ((name: string) => Picture | null) | null = null
  const takePicture = (pick: Picture): void => {
    find = null
    isChosen = true
    showPicture(pick)
  }
  let isChosen = false
  const dressAsNamed = (): void => {
    if (!find) return
    const name = typedName().trim()
    const named = find(name)
    showPicture(named ?? NO_PICTURE, name && !named ? noPictureHasIt(picture.row) : undefined)
  }
  signalsOf(noPicture).connect(noPicture, 'clicked', () => takePicture(NO_PICTURE))
  showPicture(draft)
  pictureGroup.add(picture.row)
  if (options.isNew || !draft.spriteSetId) pictureGroup.add(fewCarriedPictures(refOptions, takePicture))
  if (options.isNew) {
    void pictureFinder(refOptions).then((finder) => {
      // The form comes back from the map as it was: a picture that is not the name's was chosen.
      const named = finder(draft.name) ?? NO_PICTURE
      if (isChosen || !sameJsonValue(named, { spriteSetId: draft.spriteSetId, spriteId: draft.spriteId })) return
      find = finder
      dressAsNamed()
    })
  }

  const seenRow = new Adw.SwitchRow({
    active: draft.isSeen,
  })
  const nameSeen = (): void => {
    const isHeld = draft.slot === 'hand'
    const worn = draft.slot === 'head' ? _('Seen on the head') : _('Seen when somebody wears it')
    seenRow.set_title(isHeld ? _('Seen in the hand') : worn)
    seenRow.set_subtitle(isHeld ? _('Everybody can see who is holding it.') : _('Everybody can see who is wearing it.'))
  }
  const seenGroup = new Adw.PreferencesGroup()
  seenGroup.add(seenRow)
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
  const wordsGroup = new Adw.PreferencesGroup({
    title: _('What is written on it'),
    description: _('Players can read it in their bag.'),
  })
  const buildWords = (): LocalizedEntryRow => {
    const field = localizedEntryRow({
      title: _('Text'),
      state: language,
      get: () => wordsOn(draft.useActions),
      set: (text) => {
        const id = makeActionId('show-text', collectActionIds(draft.useActions))
        showUse(withWordsOn(draft.useActions, text, id))
      },
    })
    field.row.set_activates_default(true)
    wordsGroup.add(field.row)
    return field
  }
  let words = buildWords()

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

  const box = new Gtk.Box({
    orientation: Gtk.Orientation.VERTICAL,
    spacing: 18,
    marginTop: 12,
    marginBottom: 24,
    marginStart: 12,
    marginEnd: 12,
  })
  for (const group of [
    nameGroup,
    kindGroup,
    slotGroup,
    effectsGroup,
    swingGroup,
    pictureGroup,
    seenGroup,
    wearers.widget,
    wordsGroup,
    priceGroup,
    useGroup,
    useEditor,
  ])
    box.append(group)

  const dialog = new Adw.Dialog({ title: options.title, contentWidth: DIALOG_WIDTH })
  const save = new Gtk.Button({ label: options.saveLabel })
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

  const sync = (): void => {
    draft.price = Math.round(priceRow.get_value())
    draft.useConsumed = consumedRow.get_active()
    draft.attack = Math.round(attackRow.get_value())
    draft.defense = Math.round(defenseRow.get_value())
    draft.maxHp = Math.round(heartsRow.get_value())
    draft.isSeen = seenRow.get_active()
    draft.swing = ITEM_SWINGS[swingRow.get_selected()] ?? 'steady'
    showSwingNote()
    consumedRow.set_sensitive(canConsume({ kind: draft.kind }))
    const rows = itemDialogRows(draft)
    slotGroup.set_visible(rows.slot)
    effectsGroup.set_visible(rows.effects)
    swingGroup.set_visible(rows.swing)
    seenGroup.set_visible(rows.isSeen)
    wearers.widget.set_visible(rows.wearers && (options.wardrobe?.().wearers.length ?? 0) > 0)
    nameSeen()
    save.set_sensitive(itemDraftComplete({ ...draft, name: typedName() }) && !goneBanner.get_revealed())
  }
  const setGone = (gone: boolean): void => {
    goneBanner.set_revealed(gone)
    sync()
  }
  signalsOf(priceRow).connect(priceRow, 'notify::value', sync)
  signalsOf(consumedRow).connect(consumedRow, 'notify::active', sync)
  signalsOf(seenRow).connect(seenRow, 'notify::active', sync)
  for (const row of [attackRow, defenseRow, heartsRow]) signalsOf(row).connect(row, 'notify::value', sync)
  signalsOf(swingRow).connect(swingRow, 'notify::selected', sync)
  signalsOf(save).connect(save, 'clicked', () => {
    finishTyping(dialog)
    nameField.commit()
    words.commit()
    sync()
    if (!save.get_sensitive()) return
    if (onSave({ ...draft })) dialog.close()
    else setGone(true)
  })
  let nameField = buildName()
  sync()

  // Before `present`, which would otherwise choose "Cancel" for the first Enter. A
  // new item starts with its name; a finished one must not raise a phone's keyboard.
  canStartOn(view, options.title)
  dialog.set_focus(draft.name ? view : nameField.row)
  dialog.present(parent)
  return {
    dialog,
    setRefOptions: (next) => {
      const isOtherLanguages = !sameJsonValue(refOptions.languages, next.languages)
      refOptions = next
      showWearers()
      if (isOtherLanguages) {
        for (const field of [nameField, words]) {
          field.commit()
          field.dispose()
        }
        discard(nameGroup, nameField.row)
        discard(wordsGroup, words.row)
        language.setLanguages(next.languages)
        nameField = buildName()
        words = buildWords()
        sync()
      }
      if (find) dressAsNamed()
      else showPicture(draft)
      useEditor.setRefOptions(next)
    },
    draft: () => {
      finishTyping(dialog)
      nameField.commit()
      words.commit()
      sync()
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
