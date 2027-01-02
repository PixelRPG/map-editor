import type { ComponentData } from '@pixelrpg/engine'
import Adw from '@girs/adw-1'
import type Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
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
  type Picture,
  type PictureSetData,
  shownSpriteId,
  spriteIdAtCell,
} from './picture-picker.model.ts'
import { type OwnPictureButton, PickerRows } from './picture-picker-rows.ts'
import { PictureSearch } from './picture-search.model.ts'
import { picturesToLookFor, searchWords } from './picture-words.ts'
import { nothingFound, searchField } from './searchable-choices.ts'
import { FoundSteps } from './found-steps.ts'
import { readSheetAlpha } from './sheet-alpha.ts'
import { TileSheet } from './tile-sheet.ts'
import { type SheetGrid, sheetGridOf, spanOfIndex } from './tile-sheet.geometry.ts'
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
  readonly sets: ReadonlyArray<{ value: string; label: string }>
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
  const steps = new FoundSteps()

  const chooser = new Gtk.DropDown({
    model: Gtk.StringList.new(options.sets.map((s) => s.label)),
    heightRequest: TARGET_PX,
    hexpand: true,
  })
  chooser.update_property([Gtk.AccessibleProperty.LABEL], [_('Set of pictures')])
  shortenChosen(chooser)
  const start = { own: options.current.setId, isFor: options.isFor, last: lastSet }
  chooser.set_selected(
    startSetOf(
      options.sets.map(({ value }, i) => ({ id: value, data: searched[i] ?? null })),
      start,
    ),
  )
  const active = () => sheets[chooser.get_selected()] ?? null
  const activeSet = () => options.sets[chooser.get_selected()]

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

  const sheet = new TileSheet({ pickOne: true })
  // A function made here holds everything in here, and the sheet with it.
  signalsOf(sheet).onEnd(() => sheet.setPickable(null))
  // Scrolling to the focus would jump to the sheet's corner: it is one widget.
  const viewport = new Gtk.Viewport({ child: sheet, scrollToFocus: false })
  const scroller = new Gtk.ScrolledWindow({ child: viewport, vexpand: true, cssClasses: ['pictures'] })
  const empty = new Adw.StatusPage({
    iconName: 'image-x-generic-symbolic',
    title: _('This set has no pictures'),
    description: _('Choose another set above.'),
  })
  // Or the page in sight would be as high as the highest of them.
  const stack = new Gtk.Stack({ vhomogeneous: false })
  stack.add_named(scroller, 'sheet')
  stack.add_named(empty, 'empty')
  if (field) stack.add_named(nothingFound(picturesToLookFor(search.tags)), 'nothing')
  view.set_content(stack)

  const take = (spriteId: number) => {
    const [loaded, set] = [active(), activeSet()]
    if (!loaded || !set) return
    lastSet = set.value
    dialog.close()
    options.onPick({ spriteSetId: set.value, spriteId }, loaded)
  }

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
    const [loaded, data] = [active(), searched[chooser.get_selected()]]
    const things = options.isCarried && loaded && data ? carriedSprites(data) : []
    if (loaded) for (const sprite of things) carried.append(carriedButton(sprite, loaded, take))
    // What one can carry is among the pictures as well, so a low window does without the row.
    carriedRow.set_visible(things.length > 0 && !rows.isLow)
  }
  rows.follow(dialog, showCarried)

  /** Show on the open set what was searched for, from its first picture on. */
  const mark = () => {
    if (stack.get_visible_child_name() === 'empty') return
    if (!typed()) {
      stack.set_visible_child_name('sheet')
      sheet.setFound(null)
      steps.set(null)
      return
    }
    const found = search.foundIn(chooser.get_selected(), typed())
    steps.set([...found].sort((a, b) => a - b))
    stack.set_visible_child_name(found.size > 0 ? 'sheet' : 'nothing')
    if (found.size === 0) return
    sheet.setFound(found)
    scrollTo(scroller, sheet, steps.first ?? 0)
  }

  /** The cell to begin with: that of the picture the thing has now, or where the things to carry are. */
  let inView: number | null = null

  const show = () => {
    const loaded = active()
    const texture = loaded?.imageTexture?.texture ?? null
    const grid = loaded && texture ? sheetGridOf(loaded.data, texture.get_width(), texture.get_height()) : null
    const cells = loaded && texture && grid ? drawnCells(loaded.data, texture, grid) : new Set<number>()
    if (!loaded || cells.size === 0) {
      carriedRow.set_visible(false)
      stack.set_visible_child_name('empty')
      return
    }
    stack.set_visible_child_name('sheet')
    sheet.setSheet(texture, grid)
    // A thing with a see-through picture is not to be seen in the game.
    sheet.setPickable((cell) => cells.has(cell))
    sheet.update_property([Gtk.AccessibleProperty.LABEL], [activeSet()?.label ?? ''])
    const isOwn = activeSet()?.value === options.current.setId
    const chosen = isOwn ? cellOfSprite(loaded.data, shownSpriteId(options.current.data, loaded.data)) : null
    inView =
      chosen ?? (options.isFor === 'thing' ? carriedCellOf(searched[chooser.get_selected()] ?? loaded.data) : null)
    if (chosen !== null) sheet.selectTile(chosen)
    scroller.get_hadjustment().set_value(0)
    scroller.get_vadjustment().set_value(0)
    showCarried()
    mark()
  }
  show()

  /** The set the person was in: a search goes away from it, but half a word must not take them elsewhere for good. */
  let home = chooser.get_selected()
  signalsOf(chooser).connect(chooser, 'notify::selected', () => {
    home = chooser.get_selected()
    show()
  })
  if (field) {
    signalsOf(field).connect(field, 'search-changed', () => {
      const at = search.setFor(typed(), home)
      if (at === chooser.get_selected()) return mark()
      const stays = home
      chooser.set_selected(at)
      home = stays
    })
    signalsOf(field).connect(field, 'activate', () => {
      const cell = steps.next()
      if (cell === null) return
      sheet.selectTile(cell)
      scrollTo(scroller, sheet, cell)
      // The only one: the next Enter takes it. Else that goes on, and the arrow down leads to the pictures.
      if (steps.isAlone) sheet.grab_focus()
    })
  }

  signalsOf(sheet).connect(sheet, 'tile-selected', (_s: TileSheet, cell: number) => {
    const loaded = active()
    const spriteId = loaded ? spriteIdAtCell(loaded.data, cell) : null
    if (spriteId !== null) take(spriteId)
  })
  signalsOf(sheet).connect(sheet, 'cursor-moved', (_s: TileSheet, cell: number) => {
    const words = sheet.grid ? wordsForCell(activeSet()?.label ?? '', sheet.grid, cell) : ''
    sheet.update_property([Gtk.AccessibleProperty.LABEL], [words])
    sheet.announce(words, Gtk.AccessibleAnnouncementPriority.MEDIUM)
  })

  centreWhenSized(scroller, sheet, () => inView)
  dialog.set_focus(sheet)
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

const rectOf = (sheet: TileSheet, cell: number) => (sheet.grid ? sheet.rectOfSpan(spanOfIndex(sheet.grid, cell)) : null)

/** Scroll to `cell`, from its top left on. */
function scrollTo(scroller: Gtk.ScrolledWindow, sheet: TileSheet, cell: number): void {
  const rect = rectOf(sheet, cell)
  if (!rect) return
  for (const [way, from, size] of [
    [scroller.get_hadjustment(), rect.x, rect.width],
    [scroller.get_vadjustment(), rect.y, rect.height],
  ] as const) {
    // With some of what is around it, where there is room for that.
    way.set_value(from - Math.min(TARGET_PX, Math.max(0, (way.get_page_size() - size) / 2)))
  }
}

/** Bring the cell to the middle, in the first frame the sheet has its full size. `null`: there is none to go to. */
function centreWhenSized(scroller: Gtk.ScrolledWindow, sheet: TileSheet, cellInView: () => number | null): void {
  const scrolling = scroller.add_tick_callback(() => {
    const cell = cellInView()
    if (cell === null) return GLib.SOURCE_REMOVE
    const [width, height] = [sheet.get_width(), sheet.get_height()]
    const [h, v] = [scroller.get_hadjustment(), scroller.get_vadjustment()]
    if (width <= 0 || h.get_upper() < width || v.get_upper() < height) return GLib.SOURCE_CONTINUE
    const rect = rectOf(sheet, cell)
    if (rect) {
      h.set_value(rect.x + (rect.width - h.get_page_size()) / 2)
      v.set_value(rect.y + (rect.height - v.get_page_size()) / 2)
    }
    return GLib.SOURCE_REMOVE
  })
  // Closed before that frame, it would wait for ever and hold every set of pictures.
  signalsOf(scroller).onEnd(() => scroller.remove_tick_callback(scrolling))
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

/** The cells with a picture of the set in them. A sheet that cannot be read counts as full. */
function drawnCells(set: PictureSetData, texture: Gdk.Texture, grid: SheetGrid): ReadonlySet<number> {
  const alpha = readSheetAlpha(texture, grid)
  const cells = set.sprites.map((sprite) => sprite.row * set.columns + sprite.col)
  return new Set(cells.filter((cell) => !alpha?.isBlank(cell)))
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
