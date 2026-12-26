import Adw from '@girs/adw-1'
import type Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import { MODIFIER_LIMIT } from '@pixelrpg/engine'
import {
  addSearch,
  appendCard,
  calmNumberRow,
  type ComponentRefOptions,
  enterPressesBlue,
  fewCarriedPictures,
  forInput,
  type ItemChoice,
  itemPickerRow,
  itemPictureImage,
  type Picture,
  pictureRow,
  promptNewItem,
  signalsOf,
  type SpriteSetImportResult,
} from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'
import { CHEST_TEMPLATE_ID, LOCK_TEMPLATE_ID, type OfferedTemplate } from '../../services/entity-templates.ts'
import {
  givesItem,
  ITEM_TEMPLATE_ID,
  NEW_WEAPON_STRENGTH,
  type NewThingChoices,
  WEAPON_TEMPLATE_ID,
} from '../../services/new-thing.ts'
import { choicesFor } from '../../services/behaviour-choice.ts'
import { figureFor } from '../../services/figures.ts'
import { nextThingName, resolveThingName } from '../../services/new-thing-draft.ts'
import { BehaviourChoiceGroup } from './behaviour-choice.ts'
import { type AskOwnPicture, type FigureCard, FigureChoiceGroup } from './figure-choice.ts'

/**
 * The "New thing" dialog of REDESIGN.md § 6.6: page one a grid of
 * template cards (picture + name + one line), page two the name. A chest
 * asks what is inside between the two.
 *
 * Built imperatively like `door-target-dialog.ts` and
 * `add-component-dialog.ts` — a throwaway form with no state worth
 * keeping between presentations. The only part with a rule behind it is
 * the name it opens on, and that lives in `services/new-thing-draft.ts`
 * with its own spec.
 */

/** Smallest size the dialog gets; the grid scrolls inside it. */
const DIALOG_WIDTH = 440
const DIALOG_HEIGHT = 480

/** What the person settled on. The picture of their own is not in the project yet. */
export interface NewThingAnswers extends NewThingChoices {
  readonly ownPicture?: SpriteSetImportResult
}

/** What the dialog needs to know about the project it creates into. */
export interface NewThingOptions {
  /** The project's effective templates, already filtered for the tier. */
  readonly templates: readonly OfferedTemplate[]
  /** Every name the entity library already holds — one namespace. */
  readonly existingNames: readonly string[]
  /** Loads the sheet a template's picture is on. */
  readonly pictureSheet?: ComponentRefOptions['pictureSheet']
  /** The game's pictures, for whoever wants another one than the name suggests. */
  readonly pictures?: Pick<ComponentRefOptions, 'appearances' | 'pictureSheet' | 'searchedPictures' | 'spriteSets'>
  /** The picture that fits a name, if there is one. */
  readonly pictureForName?: (name: string) => Picture | null
  /** Every item of the project: any of them may open a new gate, be given by a new thing to pick up or lie in a chest. */
  readonly items: readonly ItemChoice[]
  /** The ids of those among them that are held in the hand: what a new weapon can give. */
  readonly weapons?: readonly string[]
  /** The key among them that opens no gate yet. */
  readonly freeKey?: string
  /** What a new thing of a template can look like; nothing to choose for most. */
  readonly figuresOf?: (templateId: string) => readonly FigureCard[]
  /** What a new thing of a template will look like where the game has no picture for it. */
  readonly pictureToCome?: (templateId: string) => Gdk.Paintable | null
  /** The way to a picture of one's own, for everything that is to be seen. */
  readonly askOwnPicture?: AskOwnPicture
}

/**
 * Present the two-page new-thing dialog. `onCreate` fires once, with the
 * template the person picked and what they settled on.
 *
 * The grid is flat rather than grouped per game system; a template whose
 * system is off says so on its own card.
 */
export function presentNewThingDialog(
  parent: Gtk.Widget,
  options: NewThingOptions,
  onCreate: (templateId: string, answers: NewThingAnswers) => void,
  /** Go straight on with this template, without the grid. */
  only?: OfferedTemplate,
): void {
  const dialog = new Adw.Dialog({
    title: _('New thing'),
    contentWidth: DIALOG_WIDTH,
    contentHeight: DIALOG_HEIGHT,
  })
  enterPressesBlue(dialog)
  const navigation = new Adw.NavigationView()
  dialog.set_child(navigation)

  // Built fresh per pick, so going Back and choosing another template
  // re-derives the suggested name instead of showing the first template's.
  const nameIt = (template: OfferedTemplate, inside?: Inside) =>
    namePage(template, options, inside, (answers) => {
      dialog.close()
      onCreate(template.id, answers)
    })
  const pageFor = (template: OfferedTemplate) =>
    asksWhatIsInside(template.id)
      ? insidePage(dialog, template, options, (inside) => navigation.push(nameIt(template, inside)))
      : nameIt(template)
  navigation.add(only ? pageFor(only) : templatePage(options, (template) => navigation.push(pageFor(template))))

  dialog.present(parent)
}

/** Whether a new `templateId` first asks which item it holds. */
export function asksWhatIsInside(templateId: string): boolean {
  return templateId === CHEST_TEMPLATE_ID
}

/** What a chest holds: an item of the project, or the name of a new one. */
type Inside = Pick<NewThingAnswers, 'itemId' | 'newItem'> & { readonly label: string }

/** The page of a chest before its name: the row IS the choice. */
function insidePage(
  dialog: Adw.Dialog,
  template: OfferedTemplate,
  { items, pictureSheet }: NewThingOptions,
  onPick: (inside?: Inside) => void,
): Adw.NavigationPage {
  // A list of its own: among the items the search would put it last.
  const first = new Adw.PreferencesGroup({ title: _('What is inside?') })
  const group = new Adw.PreferencesGroup()
  const add = new Adw.ButtonRow({ title: _('New item…'), startIconName: 'list-add-symbolic' })
  signalsOf(add).connect(add, 'activated', () => {
    void promptNewItem(add).then((name) => {
      if (name) onPick({ newItem: name, label: name })
    })
  })
  first.add(add)
  const isPictured = items.some(({ picture }) => picture)
  const rows = items.map(({ value, label, picture }) => {
    const row = new Adw.ActionRow({ title: label, useMarkup: false, activatable: true })
    if (isPictured) row.add_prefix(itemPictureImage(picture, pictureSheet))
    row.add_suffix(new Gtk.Image({ iconName: 'go-next-symbolic' }))
    signalsOf(row).connect(row, 'activated', () => onPick({ itemId: value, label }))
    group.add(row)
    return { row, text: label }
  })

  const later = new Gtk.Button({ label: _('Decide later'), cssClasses: ['flat'] })
  signalsOf(later).connect(later, 'clicked', () => onPick())
  const header = new Adw.HeaderBar()
  header.pack_end(later)
  const page = new Adw.PreferencesPage()
  page.add(first)
  if (rows.length > 0) page.add(group)
  const view = new Adw.ToolbarView({ content: page })
  view.add_top_bar(header)
  const groups = [
    { widget: first, rows: [], stays: true },
    { widget: group, rows },
  ]
  const start = addSearch(dialog, view, page, groups, dialog)
  const navPage = new Adw.NavigationPage({ title: _(template.label), child: view })
  if (start) focusWhenShown(navPage, start)
  return navPage
}

function focusWhenShown(page: Adw.NavigationPage, widget: Gtk.Widget): void {
  signalsOf(page).connect(page, 'shown', () => {
    // The push animation is still running when `shown` fires, and a
    // grab during it lands nowhere.
    GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
      widget.grab_focus()
      return GLib.SOURCE_REMOVE
    })
  })
}

/** Page one: every offered template as a card. */
function templatePage(options: NewThingOptions, onPick: (template: OfferedTemplate) => void): Adw.NavigationPage {
  const grid = new Gtk.FlowBox({
    selectionMode: Gtk.SelectionMode.NONE,
    minChildrenPerLine: 2,
    maxChildrenPerLine: 2,
    columnSpacing: 12,
    rowSpacing: 12,
    homogeneous: true,
    marginTop: 12,
    marginBottom: 12,
    marginStart: 12,
    marginEnd: 12,
  })
  for (const template of options.templates) {
    // Characters are created on the Characters chip, with their own
    // dialog — offering the template here would make two front doors to
    // one thing.
    if (template.id === 'character') continue
    appendCard(
      grid,
      templateCard(template, options.pictureSheet, () => onPick(template)),
    )
  }

  const scroller = new Gtk.ScrolledWindow({ hscrollbarPolicy: Gtk.PolicyType.NEVER, child: grid, vexpand: true })
  const view = new Adw.ToolbarView({ content: scroller })
  view.add_top_bar(new Adw.HeaderBar())
  return new Adw.NavigationPage({ title: _('New thing'), child: view })
}

/**
 * One template as a card — the welcome view's pattern (a `card` button
 * holding a vertical box), so the two places that offer "start from a
 * template" look like one idea.
 */
function templateCard(
  template: OfferedTemplate,
  pictureSheet: NewThingOptions['pictureSheet'],
  onClick: () => void,
): Gtk.Button {
  const button = new Gtk.Button({ cssClasses: ['card'] })
  const box = new Gtk.Box({
    orientation: Gtk.Orientation.VERTICAL,
    spacing: 6,
    marginTop: 12,
    marginBottom: 12,
    marginStart: 12,
    marginEnd: 12,
  })
  box.append(templateImage(template, pictureSheet))
  // The template data keeps its msgids literal English (the
  // `thing-categories.ts` precedent); they are translated at the widget.
  box.append(new Gtk.Label({ label: _(template.label), halign: Gtk.Align.START, cssClasses: ['heading'] }))
  box.append(
    new Gtk.Label({
      label: _(template.description),
      halign: Gtk.Align.START,
      xalign: 0,
      wrap: true,
      cssClasses: ['caption', 'dim-label'],
    }),
  )
  if (template.turnsOn) {
    box.append(
      new Gtk.Label({
        // Translators: %s is the name of a part of the game, such as "Shops and inns".
        label: _('Turns on: %s').replace('%s', _(template.turnsOn.editor.label)),
        halign: Gtk.Align.START,
        xalign: 0,
        wrap: true,
        cssClasses: ['caption', 'accent'],
      }),
    )
  }
  button.set_child(box)
  signalsOf(button).connect(button, 'clicked', onClick)
  return button
}

/** The picture a new thing would get, or the template's icon until and unless there is one. */
function templateImage(template: OfferedTemplate, pictureSheet: NewThingOptions['pictureSheet']): Gtk.Image {
  const image = new Gtk.Image({ iconName: template.icon, pixelSize: 32, halign: Gtk.Align.START })
  const picture = template.picture
  if (picture) {
    void pictureSheet?.(picture.spriteSetId).then((sheet) => {
      const sprite = sheet?.getSprite(picture.spriteId)
      if (sprite) image.set_from_paintable(sprite.createPaintable({ keepAspectRatio: true }))
    })
  }
  return image
}

const asThingPicture = (picture: Picture | null): NewThingChoices['picture'] =>
  picture ? { spriteSetId: picture.spriteSetId, ids: [picture.spriteId] } : undefined

/** Said of a name somebody typed that no picture has. */
function noPictureHasIt(entry: Gtk.Widget): string {
  return forInput(entry, {
    mouse: _('No picture has this name. Click to choose one.'),
    finger: _('No picture has this name. Tap to choose one.'),
  })
}

/** How much a new weapon adds to every hit. */
function strengthRow(): Adw.SpinRow {
  return calmNumberRow(
    new Adw.SpinRow({
      title: _('Stronger attacks'),
      subtitle: _('So many hearts more with every hit'),
      adjustment: new Gtk.Adjustment({
        lower: 1,
        upper: MODIFIER_LIMIT,
        stepIncrement: 1,
        value: NEW_WEAPON_STRENGTH,
      }),
    }),
  )
}

/** The last page: the name, opening on the suggestion for that template. */
function namePage(
  template: OfferedTemplate,
  options: NewThingOptions,
  inside: Inside | undefined,
  onCreate: (answers: NewThingAnswers) => void,
): Adw.NavigationPage {
  const {
    existingNames,
    freeKey = '',
    weapons = [],
    figuresOf,
    askOwnPicture,
    pictures,
    pictureForName,
    pictureSheet,
  } = options
  const isWeapon = template.id === WEAPON_TEMPLATE_ID
  const items = isWeapon ? options.items.filter(({ value }) => weapons.includes(value)) : options.items
  // A name that a picture fits, not the word for all of them.
  const suggestion = nextThingName(isWeapon ? _('Sword') : _(template.label), existingNames)
  const entry = new Adw.EntryRow({ title: _('Name'), text: suggestion })
  const group = new Adw.PreferencesGroup()
  group.add(entry)
  if (inside) {
    const row = new Adw.ActionRow({ title: _('What is inside?'), subtitle: inside.label, useMarkup: false })
    row.add_css_class('property')
    group.add(row)
  }

  // A key that waits for its gate comes first. Without one the gate gets a key of its own.
  let itemId = template.id === LOCK_TEMPLATE_ID ? freeKey : (inside?.itemId ?? '')
  if (template.id === LOCK_TEMPLATE_ID) {
    const onPick = (value: string) => {
      itemId = value
    }
    group.add(itemPickerRow({ items, pictureSheet }, itemId, _('What opens it?'), onPick, _('A new key')))
  }

  // The item and the thing that gives it share a name, so one answer fills both.
  if (givesItem(template.id) && items.length > 0) {
    let filled = suggestion
    const onPick = (value: string) => {
      itemId = value
      // A name somebody typed stays.
      if (entry.get_text() === filled) {
        filled = items.find((item) => item.value === value)?.label ?? suggestion
        entry.set_text(filled)
      }
      showPicture()
    }
    group.add(itemPickerRow({ items, pictureSheet }, itemId, _('Which item is it?'), onPick, _('A new one')))
  }

  // What one picks up is seen before it is made: by its name, until somebody picks a picture.
  let picked: Picture | null = null
  const sameName = (label: string) => label.trim().toLocaleLowerCase() === entry.get_text().trim().toLocaleLowerCase()
  const known = () => items.find(({ value, label }) => (itemId ? value === itemId : sameName(label)))
  const chosenPicture = () => picked ?? (known() ? null : (pictureForName?.(entry.get_text()) ?? null))
  const look =
    givesItem(template.id) && pictures
      ? pictureRow({
          refOptions: () => pictures,
          setKey: 'spriteSetId',
          isCarried: true,
          fullView: false,
          onPick: (pick) => takePicture(pick),
        })
      : null
  function takePicture(pick: Picture): void {
    picked = pick
    figure?.dropOwnPicture()
    showPicture()
  }
  // Without these every thing that no picture is called like would look the same.
  const few = look && template.id === ITEM_TEMPLATE_ID ? fewCarriedPictures(pictures ?? {}, takePicture) : null
  const strength = isWeapon ? strengthRow() : null
  function showPicture(): void {
    const own = chosenPicture() ?? known()?.picture
    // Said only of a name somebody typed: the one it opens with asks for nothing yet.
    const isUnknown = !own && !known() && ![suggestion, ''].includes(entry.get_text().trim())
    const note = isUnknown ? noPictureHasIt(entry) : undefined
    const comes = (!own && !template.picture && options.pictureToCome?.(template.id)) || undefined
    // Translators: said of a picture that comes with a new thing, below the word "Picture".
    const comesNote = _('Comes with it')
    look?.show({ type: 'visual', ...(own ?? template.picture) }, note ?? (comes && comesNote), comes)
    // An item there is already has its picture and its strength.
    fewBox?.set_visible(!known())
    strength?.set_visible(!known())
  }
  if (look) group.add(look.row)
  if (strength) group.add(strength)
  const fewBox = few && new Adw.Bin({ child: few })
  if (fewBox) group.add(fewBox)
  signalsOf(entry).connect(entry, 'changed', showPicture)

  // Asked right here, so a new person or enemy never starts out unexplained.
  const offered = choicesFor(template)
  const choice = offered && new BehaviourChoiceGroup({}, offered.choices)
  if (offered) choice?.setBehaviour(offered.picked)
  choice?.setNote(offered?.note)

  // A look that fits what it does at first. From then on only the person changes it.
  const figures = figuresOf?.(template.id) ?? []
  const isSeen = template.components.some(({ type }) => type === 'visual')
  const askOwn = isSeen ? askOwnPicture : undefined
  const figure = figures.length > 0 || askOwn ? new FigureChoiceGroup({}, figures, askOwn) : null
  if (offered) figure?.suggest(figureFor(offered.picked))

  const create = new Gtk.Button({ label: _('Create'), cssClasses: ['suggested-action'] })
  const commit = () =>
    onCreate({
      name: resolveThingName(entry.get_text(), suggestion),
      behaviour: choice?.getBehaviour(),
      itemId,
      ...(strength && { strength: Math.round(strength.get_value()) }),
      newItem: inside?.newItem,
      figure: figure?.getFigure(),
      ownPicture: figure?.getOwnPicture(),
      picture: look ? asThingPicture(chosenPicture()) : undefined,
    })
  showPicture()
  signalsOf(create).connect(create, 'clicked', commit)
  signalsOf(entry).connect(entry, 'entry-activated', commit)

  const header = new Adw.HeaderBar()
  header.pack_end(create)

  const page = new Adw.PreferencesPage()
  page.add(group)
  // The looks first: under a person's four rows a phone would not show them.
  if (figure) page.add(figure)
  if (choice) page.add(choice)
  const view = new Adw.ToolbarView({ content: page })
  view.add_top_bar(header)

  const navPage = new Adw.NavigationPage({ title: _(template.label), child: view })
  focusWhenShown(navPage, entry)
  return navPage
}
