import type { ComponentData } from '@pixelrpg/engine'
import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import Pango from '@girs/pango-1.0'
import { gettext as _ } from 'gettext'

import type { GdkSpriteSetResource } from '../../sprite/resource/GdkSpriteSetResource.ts'
import { carriedCellOf, carriedSprites, type PictureFor, startSetOf } from './picture-for-name.model.ts'
import { discardChildren, discardWhenClosed, signalsOf } from '../../utils/discard.ts'
import { carriedButton } from './carried-pictures.ts'
import { TARGET_PX } from './choice-picker-row.ts'
import type { ComponentRefOptions } from './component-inspector.ts'
import {
  cellOfSprite,
  entriesOf,
  type Picture,
  type PictureCell,
  type PictureSetChoice,
  type PictureSetData,
  shownSpriteId,
} from './picture-picker.model.ts'
import { type OwnPictureButton, PickerRows } from './picture-picker-rows.ts'
import { PictureSearch } from './picture-search.model.ts'
import { PictureShelf } from './picture-shelf.ts'
import { picturesToLookFor, searchWords } from './picture-words.ts'
import { nothingFound, searchField } from './searchable-choices.ts'
import { FoundSteps } from './found-steps.ts'
import type { SheetGrid } from './tile-sheet.geometry.ts'
import { fillPlaceholders } from '../../utils/placeholders.ts'

const DIALOG_WIDTH = 720
const DIALOG_HEIGHT = 640
/** A dialog with breakpoints has to say how small it gets. */
const LEAST = { widthRequest: 300, heightRequest: 150 }
/** What the name of a set asks for, in characters; it gets more where there is room. */
const SET_CHARS = 14

/** The set the last picture was taken from, in whichever picker. */
let lastSet: string | null = null

export interface PicturePickerOptions {
  readonly sets: readonly PictureSetChoice[]
  load(setId: string): Promise<GdkSpriteSetResource | null>
  /** The set with the names the search goes by, where they are not all on the set itself. */
  searched?(sheet: GdkSpriteSetResource): PictureSetData
  readonly current: { readonly setId: string; readonly data: ComponentData }
  readonly isFor: PictureFor
  /** Begin with a row of what one can carry. */
  readonly isCarried?: boolean
  /** Bring a picture file of one's own; without it there is no button for that. */
  readonly importPicture?: ComponentRefOptions['importPicture']
  /** Draw one; likewise. */
  readonly drawPicture?: ComponentRefOptions['drawPicture']
  /** Draw on the one that is chosen now; likewise. */
  readonly drawOnPicture?: ComponentRefOptions['drawOnPicture']
  onPick(pick: Picture, sheet: GdkSpriteSetResource): void
}

/**
 * Every picture of the project: the sets to choose between, the chosen one
 * drawn whole. A search leaves what it found in colour. A tap takes the picture and closes. A dialog, so a phone gets
 * it as a bottom sheet (see `reference-picker.ts`).
 */
export async function presentPicturePicker(parent: Gtk.Widget, options: PicturePickerOptions): Promise<void> {
  const sheets = await Promise.all(options.sets.map((set) => options.load(set.value)))

  const dialog = discardWhenClosed(
    new Adw.Dialog({ title: _('Picture'), contentWidth: DIALOG_WIDTH, contentHeight: DIALOG_HEIGHT, ...LEAST }),
  )
  const view = new Adw.ToolbarView()
  dialog.set_child(view)

  if (options.sets.length === 0) {
    view.add_top_bar(new Adw.HeaderBar())
    view.set_content(noPictures(dialog, options))
    dialog.present(parent)
    return
  }

  /** The sets as the search reads them. */
  const searched = sheets.map((s) => s && (options.searched?.(s) ?? s.data))
  const search = new PictureSearch(
    options.sets.map(({ value, label }, at) => {
      const data = searched[at]
      return data ? { id: value, label, data } : null
    }),
    searchWords,
  )
  const field = search.tags.size > 0 ? searchField(() => dialog.close()) : null
  field?.set_key_capture_widget(dialog)
  const typed = () => field?.get_text().trim() ?? ''
  const steps = new FoundSteps<PictureCell>((a, b) => a.at === b.at && a.cell === b.cell)
  const entries = entriesOf(options.sets)
  const entryWith = (at: number) => entries.findIndex(({ sets }) => sets.includes(at))

  const chooser = new Gtk.DropDown({
    model: Gtk.StringList.new(entries.map(({ name }) => name)),
    heightRequest: TARGET_PX,
    hexpand: true,
  })
  chooser.update_property([Gtk.AccessibleProperty.LABEL], [_('Set of pictures')])
  shortenChosen(chooser)
  const start = { own: options.current.setId, isFor: options.isFor, last: lastSet }
  const first = startSetOf(
    options.sets.map(({ value }, i) => ({ id: value, data: searched[i] ?? null })),
    start,
  )
  chooser.set_selected(entryWith(first))
  /** The sets of the chosen entry. */
  const open = () => entries[chooser.get_selected()]?.sets ?? []

  const ofSet = new Gtk.Box({ spacing: 6 })
  ofSet.append(chooser)
  const now = options.sets.findIndex(({ value }) => value === options.current.setId)
  const drawOn = drawOnButton(sheets[now] ?? null, options, (picture) => {
    // Back from the page one is where the picture is wanted.
    dialog.close()
    const place = { isStored: true, onCopied: options.onPick }
    options.drawOnPicture?.open(parent, picture, { place, onClosed: () => {} })
  })
  if (drawOn) ofSet.append(drawOn)
  const rows = new PickerRows(view, {
    own: ownPictureButtons(dialog, options),
    ofSet,
    search: field ? [field, steps.label] : [],
  })

  const take = (at: number, spriteId: number) => {
    const [loaded, set] = [sheets[at], options.sets[at]]
    if (!loaded || !set) return
    lastSet = set.value
    dialog.close()
    options.onPick({ spriteSetId: set.value, spriteId }, loaded)
  }
  const shelf = new PictureShelf({
    onTaken: ({ at }, spriteId) => take(at, spriteId),
    onCursor: ({ label }, sheet, cell) => {
      const words = sheet.grid ? wordsForCell(label, sheet.grid, cell) : ''
      sheet.update_property([Gtk.AccessibleProperty.LABEL], [words])
      sheet.announce(words, Gtk.AccessibleAnnouncementPriority.MEDIUM)
    },
  })
  const empty = new Adw.StatusPage({
    iconName: 'image-x-generic-symbolic',
    title: _('This set has no pictures'),
    description: _('Choose another set above.'),
  })
  // Or the page in sight would be as high as the highest of them.
  const stack = new Gtk.Stack({ vhomogeneous: false })
  stack.add_named(shelf.widget, 'sheet')
  stack.add_named(empty, 'empty')
  if (field) stack.add_named(nothingFound(picturesToLookFor(search.tags)), 'nothing')
  view.set_content(stack)

  const carried = new Gtk.Box({ spacing: 6, marginStart: 12, marginEnd: 12, marginBottom: 6 })
  const carriedRow = new Gtk.ScrolledWindow({
    child: carried,
    vscrollbarPolicy: Gtk.PolicyType.NEVER,
    hscrollbarPolicy: Gtk.PolicyType.EXTERNAL,
    visible: false,
  })
  view.add_top_bar(carriedRow)
  const showCarried = () => {
    discardChildren(carried)
    for (const at of options.isCarried ? open() : []) {
      const [loaded, data] = [sheets[at], searched[at]]
      if (!loaded || !data) continue
      for (const sprite of carriedSprites(data)) {
        carried.append(carriedButton(sprite, loaded, (spriteId) => take(at, spriteId)))
      }
    }
    // What one can carry is among the pictures as well, so a low window does without the row.
    carriedRow.set_visible(carried.get_first_child() !== null && !rows.isLow)
  }
  rows.follow(dialog, showCarried)

  /** Show among the open sets what was searched for, from its first picture on. */
  const mark = () => {
    if (stack.get_visible_child_name() === 'empty') return
    if (!typed()) {
      stack.set_visible_child_name('sheet')
      shelf.setFound(null)
      steps.set(null)
      return
    }
    const found = open().flatMap((at) =>
      [...search.foundIn(at, typed())].sort((a, b) => a - b).map((cell) => ({ at, cell })),
    )
    steps.set(found)
    stack.set_visible_child_name(found.length > 0 ? 'sheet' : 'nothing')
    if (!steps.first) return
    shelf.setFound(found)
    shelf.scrollTo(steps.first)
  }

  /** The picture to begin with: the one the thing has now, or where the things to carry are. */
  let inView: PictureCell | null = null
  const pictureNow = (): PictureCell | null => {
    const data = open().includes(now) ? sheets[now]?.data : null
    const cell = data ? cellOfSprite(data, shownSpriteId(options.current.data, data)) : null
    return cell === null ? null : { at: now, cell }
  }
  const firstCarried = (): PictureCell | null => {
    for (const at of options.isFor === 'thing' ? open() : []) {
      const data = searched[at]
      const cell = data ? carriedCellOf(data) : null
      if (cell !== null) return { at, cell }
    }
    return null
  }

  const show = () => {
    const sets = open().flatMap((at) => {
      const loaded = sheets[at]
      return loaded ? [{ at, label: options.sets[at].label, loaded }] : []
    })
    if (!shelf.show(sets)) {
      carriedRow.set_visible(false)
      stack.set_visible_child_name('empty')
      return
    }
    stack.set_visible_child_name('sheet')
    const chosen = pictureNow()
    inView = chosen ?? firstCarried()
    if (chosen) shelf.select(chosen)
    showCarried()
    mark()
  }
  show()

  /** The entry the person was in: a search goes away from it, but half a word must not take them elsewhere for good. */
  let home = chooser.get_selected()
  signalsOf(chooser).connect(chooser, 'notify::selected', () => {
    home = chooser.get_selected()
    show()
  })
  if (field) {
    signalsOf(field).connect(field, 'search-changed', () => {
      const at = entryWith(search.setFor(typed(), entries[home]?.sets ?? []))
      if (at === chooser.get_selected()) return mark()
      const stays = home
      chooser.set_selected(at)
      home = stays
    })
    signalsOf(field).connect(field, 'activate', () => {
      const picture = steps.next()
      if (!picture) return
      shelf.select(picture)
      shelf.scrollTo(picture)
      // The only one: the next Enter takes it. Else that goes on, and the arrow down leads to the pictures.
      if (steps.isAlone) shelf.focus(picture)
    })
  }

  shelf.centreWhenSized(() => inView)
  dialog.set_focus(shelf.first)
  dialog.present(parent)
}

/** What a screen reader says for the picture in `cell`. */
function wordsForCell(label: string, grid: SheetGrid, cell: number): string {
  return fillPlaceholders(
    // Translators: what a screen reader says for one picture: %1$s is the set, %2$s of %3$s the row, %4$s of %5$s the column.
    _('%1$s, row %2$s of %3$s, column %4$s of %5$s'),
    label,
    Math.floor(cell / grid.columns) + 1,
    grid.rows,
    (cell % grid.columns) + 1,
    grid.columns,
  )
}

/** A set may have a long name, and the search beside it needs its room. The opened list still says all of it. */
function shortenChosen(chooser: Gtk.DropDown): void {
  chooser.set_list_factory(chooser.get_factory())
  const factory = new Gtk.SignalListItemFactory()
  const signals = signalsOf(chooser)
  signals.connect(factory, 'setup', (_factory: Gtk.SignalListItemFactory, item: Gtk.ListItem) => {
    item.set_child(new Gtk.Label({ xalign: 0, ellipsize: Pango.EllipsizeMode.END, maxWidthChars: SET_CHARS }))
  })
  signals.connect(factory, 'bind', (_factory: Gtk.SignalListItemFactory, item: Gtk.ListItem) => {
    ;(item.get_child() as Gtk.Label).set_label((item.get_item() as Gtk.StringObject).get_string())
  })
  chooser.set_factory(factory)
}

/** The ways to a picture of one's own: drawn here, or from a file. It is the pick then, and the dialog closes. */
function ownPictureButtons(dialog: Adw.Dialog, options: PicturePickerOptions): OwnPictureButton[] {
  const button = (label: string, iconName: string, bring: ComponentRefOptions['importPicture']) => {
    if (!bring) return []
    const content = new Adw.ButtonContent({ label, iconName, canShrink: true })
    const made = new Gtk.Button({ child: content, heightRequest: TARGET_PX })
    signalsOf(made).connect(made, 'clicked', () => {
      bring(dialog, (pick, sheet) => {
        lastSet = pick.spriteSetId
        dialog.close()
        options.onPick(pick, sheet)
      })
    })
    return [{ button: made, content, label }]
  }
  return [
    ...button(_('Draw it yourself'), 'pencil-symbolic', options.drawPicture),
    ...button(_('Picture from a file…'), 'document-open-symbolic', options.importPicture),
  ]
}

/** The picture the thing has now, with a pencil: draw on it. `null` where there is none to draw on. */
function drawOnButton(
  sheet: GdkSpriteSetResource | null,
  { drawOnPicture, current }: PicturePickerOptions,
  open: (picture: Picture) => void,
): Gtk.Button | null {
  if (!sheet || !drawOnPicture?.fits(sheet.data)) return null
  const spriteId = shownSpriteId(current.data, sheet.data)
  const sprite = sheet.getSprite(spriteId)
  if (!sprite) return null
  const child = new Gtk.Box({ spacing: 6 })
  const image = new Gtk.Image({ pixelSize: 24 })
  image.set_from_paintable(sprite.createPaintable({ keepAspectRatio: true }))
  child.append(image)
  child.append(new Gtk.Image({ iconName: 'pencil-symbolic' }))
  const button = new Gtk.Button({ child, heightRequest: TARGET_PX, tooltipText: _('Draw on this picture') })
  signalsOf(button).connect(button, 'clicked', () => open({ spriteSetId: current.setId, spriteId }))
  return button
}

/** A project without pictures: what to do, and the way there. */
function noPictures(dialog: Adw.Dialog, options: PicturePickerOptions): Gtk.Widget {
  const own = ownPictureButtons(dialog, options)
  if (own.length > 0) {
    const ways = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 12, halign: Gtk.Align.CENTER })
    for (const [at, { button }] of own.entries()) {
      button.set_css_classes(at === 0 ? ['suggested-action', 'pill'] : ['pill'])
      ways.append(button)
    }
    return new Adw.StatusPage({
      iconName: 'image-x-generic-symbolic',
      title: _('No pictures yet'),
      description: options.drawPicture ? _('Draw one, or bring one of your own.') : _('Bring one of your own.'),
      child: ways,
    })
  }
  const add = new Gtk.Button({
    label: _('Add pictures'),
    halign: Gtk.Align.CENTER,
    heightRequest: TARGET_PX,
    cssClasses: ['suggested-action', 'pill'],
    actionName: 'win.new-spriteset',
  })
  signalsOf(add).connect(add, 'clicked', () => dialog.close())
  return new Adw.StatusPage({
    iconName: 'image-x-generic-symbolic',
    title: _('No pictures yet'),
    description: _('Add a set of pictures to the project, then choose one here.'),
    child: add,
  })
}
