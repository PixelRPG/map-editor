import Adw from '@girs/adw-1'
import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import Pango from '@girs/pango-1.0'
import { canStartOn, discard, discardWhenClosed, quietTip, sayGone, SignalScope, signalsOf } from '@pixelrpg/gjs'
import { gettext as _, ngettext } from 'gettext'

import { wordsOf } from '../../services/find-in-game.model.ts'
import type { CheckupLink } from '../../services/game-checkup.model.ts'
import type { TextRow, TextsFilter, TextsPageModel } from '../../services/texts-page.model.ts'
import { TextFieldRow, textOwnerTitle } from './text-field-row.ts'

const DIALOG_WIDTH = 600
const DIALOG_HEIGHT = 720
/** Texts built before the page opens: more than one screen holds. The rest follow while nothing else happens. */
const FIRST_ROWS = 24
const ROWS_AT_ONCE = 12
/** How long the lines settle after a change: a field learns its height some frames later. */
const SETTLE_MS = 300

export interface TextsPageCallbacks {
  /** Start the game in this language. */
  play(): void
  makeDefault(): void
  remove(): void
  /** Go to whose text it is; the page has closed by then. */
  open(link: CheckupLink): void
}

export interface TextsPageOptions {
  /** The language's own name for itself. */
  readonly label: string
  readonly isDefault: boolean
}

export function missingWords(count: number): string {
  if (count === 0) return _('Nothing missing')
  return ngettext('%d text missing', '%d texts missing', count).replace('%d', String(count))
}

/**
 * The texts of the game in one language, one below the other: who says it, the
 * words to translate, and a field. Every text is stored on its own when its
 * field is left, so there is no Save button and closing loses nothing.
 */
export class TextsPage {
  private readonly dialog: Adw.Dialog
  private readonly view: Adw.ToolbarView
  private readonly title: Adw.WindowTitle
  private readonly pages = new Gtk.Stack()
  private readonly filter: Adw.ToggleGroup
  private readonly nothing: Adw.StatusPage
  private readonly showAll: Gtk.Button
  private readonly scroller: Gtk.ScrolledWindow
  private readonly list: Gtk.Box
  private readonly signals = new SignalScope()
  private rows: TextFieldRow[] = []
  /** The heading above the row at the same place, or `null` where the owner is the one before. */
  private headings: (Gtk.Label | null)[] = []
  private building = 0
  private settling = 0
  private revealing = 0
  private isDiscarded = false
  private isEditing = false
  private isLeaving = false
  private isTakenAwayHere = false

  constructor(
    private readonly model: TextsPageModel,
    private readonly options: TextsPageOptions,
    private readonly callbacks: TextsPageCallbacks,
  ) {
    this.title = new Adw.WindowTitle({ title: options.label })
    this.list = new Gtk.Box({
      orientation: Gtk.Orientation.VERTICAL,
      marginTop: 12,
      marginBottom: 24,
      marginStart: 12,
      marginEnd: 12,
    })
    this.scroller = new Gtk.ScrolledWindow({
      hscrollbarPolicy: Gtk.PolicyType.NEVER,
      vexpand: true,
      child: new Adw.Clamp({ child: this.list, maximumSize: 560 }),
    })
    this.pages.add_named(this.scroller, 'texts')
    this.showAll = new Gtk.Button({ label: _('Show all texts'), cssClasses: ['pill'] })
    this.nothing = this.nothingToShow()
    this.pages.add_named(this.nothing, 'nothing')
    this.filter = this.filterToggles()

    this.view = new Adw.ToolbarView({ content: this.pages })
    this.view.add_top_bar(this.header())
    this.view.add_top_bar(this.filter)

    this.dialog = new Adw.Dialog({
      title: options.label,
      contentWidth: DIALOG_WIDTH,
      contentHeight: DIALOG_HEIGHT,
      child: this.view,
    })
    discardWhenClosed(this.dialog)
    this.dialog.insert_action_group('texts', this.actions())
    // A phone's keyboard takes half the page away: keep the field in what is left.
    this.signals.connect(this.scroller.vadjustment, 'notify::page-size', () => this.revealFocused())
    this.dialog.connect('closed', () => {
      this.isLeaving = true
      this.flush()
      this.stop()
      this.signals.disconnectAll()
    })
    this.build()
  }

  get locale(): string {
    return this.model.locale
  }

  present(parent: Gtk.Widget): void {
    this.dialog.present(parent)
    // On the page, not in a field, which would raise a phone's keyboard unasked.
    canStartOn(this.view, this.options.label)
    this.view.grab_focus()
  }

  onClosed(handler: () => void): void {
    this.dialog.connect('closed', handler)
  }

  /** Store the words of a field nobody left yet. */
  flush(): void {
    if (this.isDiscarded) return
    for (const row of this.rows) row.commit()
  }

  /** Close it as the person would: what is typed is stored. */
  close(): void {
    // Storing tells the page of the change, which must not close it a second time.
    if (this.isLeaving) return
    this.isLeaving = true
    this.flush()
    this.dialog.force_close()
  }

  /** Remove the language with `remove`, which closes the page without a word. */
  takeAway(remove: () => void): void {
    this.isTakenAwayHere = true
    remove()
    this.isTakenAwayHere = false
  }

  /** The project is gone: close, and store nothing into the next one. */
  discard(): void {
    this.isDiscarded = true
    if (!this.isLeaving) this.dialog.force_close()
  }

  /** The project changed, here or at a friend's: show it, with every row where it is. */
  update(): void {
    if (this.isDiscarded || this.isLeaving || this.isEditing) return
    this.model.refresh()
    // A friend took the language away. What was typed stays in the files, like all its words.
    if (!this.model.isListed) {
      const isNews = !this.isTakenAwayHere
      this.isLeaving = true
      this.flush()
      if (isNews) sayGone(this.dialog, this.options.label)
      this.dialog.force_close()
      return
    }
    this.holdStill(() => this.showRows())
  }

  // ── The parts ──

  private header(): Adw.HeaderBar {
    const menu = new Gio.Menu()
    menu.append(this.playLabel(), 'texts.play')
    if (!this.options.isDefault) {
      const language = new Gio.Menu()
      language.append(_('Make default'), 'texts.make-default')
      language.append(_('Remove'), 'texts.remove')
      menu.append_section(null, language)
    }
    const header = new Adw.HeaderBar({ titleWidget: this.title })
    header.pack_end(
      quietTip(
        new Gtk.MenuButton({ iconName: 'view-more-symbolic', menuModel: menu, tooltipText: _('Language options') }),
      ),
    )
    return header
  }

  private playLabel(): string {
    // Translators: starts the game in a language; %s is the language's name.
    return _('Play in %s').replace('%s', () => this.options.label)
  }

  private filterToggles(): Adw.ToggleGroup {
    const group = new Adw.ToggleGroup({ halign: Gtk.Align.CENTER, homogeneous: true, marginBottom: 6 })
    group.add(new Adw.Toggle({ name: 'missing', label: _('Only missing') }))
    group.add(new Adw.Toggle({ name: 'all', label: _('All') }))
    group.set_active_name(this.model.filter)
    this.signals.connect(group, 'notify::active-name', () =>
      this.showFilter(group.get_active_name() === 'all' ? 'all' : 'missing'),
    )
    return group
  }

  private nothingToShow(): Adw.StatusPage {
    const play = new Gtk.Button({ label: this.playLabel(), actionName: 'texts.play' })
    play.set_css_classes(['pill', 'suggested-action'])
    signalsOf(this.showAll).connect(this.showAll, 'clicked', () => this.filter.set_active_name('all'))
    const buttons = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 12, halign: Gtk.Align.CENTER })
    buttons.append(play)
    buttons.append(this.showAll)
    return new Adw.StatusPage({
      iconName: 'object-select-symbolic',
      child: buttons,
      vexpand: true,
    })
  }

  private actions(): Gio.SimpleActionGroup {
    const group = new Gio.SimpleActionGroup()
    const add = (name: string, run: () => void) => {
      const action = new Gio.SimpleAction({ name })
      signalsOf(this.dialog).connect(action, 'activate', () => {
        this.flush()
        run()
      })
      group.add_action(action)
    }
    add('play', () => {
      this.close()
      this.callbacks.play()
    })
    add('make-default', () => {
      this.close()
      this.callbacks.makeDefault()
    })
    add('remove', () => this.callbacks.remove())
    return group
  }

  // ── The rows ──

  /** The store tells the page of its own edit too, in the middle of it: showing it once is enough. */
  private edit(change: () => void): void {
    this.isEditing = true
    try {
      change()
    } finally {
      this.isEditing = false
    }
    this.update()
  }

  private showFilter(filter: TextsFilter): void {
    if (filter === this.model.filter) return
    this.flush()
    this.model.show(filter)
    this.build()
    this.scroller.vadjustment.set_value(0)
  }

  /** Make the list anew. */
  private build(): void {
    this.stop()
    for (let child = this.list.get_first_child(); child; child = this.list.get_first_child()) discard(this.list, child)
    this.rows = []
    this.headings = []
    this.appendRows(FIRST_ROWS)
    this.showRows()
  }

  /** Bring what is built up to the model, and build what is not there yet. */
  private showRows(): void {
    for (const [at, row] of this.rows.entries()) {
      row.update()
      this.headings[at]?.set_label(textOwnerTitle(row.row))
    }
    this.title.set_subtitle(missingWords(this.model.missing))
    const isWordless = this.model.filter === 'all'
    this.nothing.set_title(isWordless ? _('No texts yet') : _('Nothing missing'))
    this.nothing.set_description(
      isWordless ? _('Nobody in the game says anything yet.') : _('Every text has words in this language.'),
    )
    this.showAll.set_visible(!isWordless)
    // Filled-in rows stay: the word for "done" comes when the page is opened again.
    this.pages.set_visible_child_name(this.model.rows.length > 0 ? 'texts' : 'nothing')
    if (this.building || this.rows.length === this.model.rows.length) return
    this.building = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
      this.appendRows(ROWS_AT_ONCE)
      if (this.rows.length < this.model.rows.length) return GLib.SOURCE_CONTINUE
      this.building = 0
      return GLib.SOURCE_REMOVE
    })
  }

  private appendRows(count: number): void {
    if (count <= 0) return
    const from = this.rows.length
    for (const row of this.model.rows.slice(from, from + count)) this.appendRow(row)
  }

  private appendRow(row: TextRow): void {
    const at = this.rows.length
    const title = textOwnerTitle(row)
    const before = this.rows[at - 1]
    // Two signs on one map have the same title: the link tells them apart.
    const ownerOf = (one: TextRow) => JSON.stringify([textOwnerTitle(one), one.owner.link])
    const isSameOwner = before !== undefined && ownerOf(before.row) === ownerOf(row)
    const heading = isSameOwner ? null : this.heading(row, title)
    if (heading) this.list.append(heading.widget)
    const shown = new TextFieldRow(row, {
      write: (words) => {
        // The fields go off screen only after the page has slid away, and by then the store has the next project.
        if (!this.isDiscarded) this.edit(() => this.model.write(row, words))
      },
      undo: () => this.edit(() => this.model.undo(row)),
      next: () => this.focusRowAfter(at),
      step: (by) => this.focusRowBeside(at, by),
      typed: () => this.revealFocused(),
    })
    shown.widget.add_css_class('text-row')
    this.headings.push(heading?.label ?? null)
    this.rows.push(shown)
    this.list.append(shown.widget)
  }

  /** Whose texts come next; a tap leads there. */
  private heading(row: TextRow, title: string): { widget: Gtk.Widget; label: Gtk.Label } {
    const label = new Gtk.Label({ label: title, xalign: 0, wrap: true, cssClasses: ['heading'] })
    label.set_wrap_mode(Pango.WrapMode.WORD_CHAR)
    if (!row.owner.link) {
      label.add_css_class('text-owner')
      return { widget: label, label }
    }
    const content = new Gtk.Box({ spacing: 6 })
    content.append(label)
    content.append(new Gtk.Image({ iconName: 'go-next-symbolic', valign: Gtk.Align.CENTER }))
    const widget = new Gtk.Button({ child: content, halign: Gtk.Align.START, cssClasses: ['flat', 'text-owner'] })
    signalsOf(widget).connect(widget, 'clicked', () => {
      // Read now: the thing may have moved since the row was built.
      const { link } = row.owner
      if (!link || row.isGone) return
      this.close()
      const { path, text } = row.place
      this.callbacks.open({ ...link, row: { kind: 'text', path, words: wordsOf(text) } })
    })
    return { widget, label }
  }

  /** The next text; among the missing ones the next that is still missing, from the top again after the last. */
  private focusRowAfter(at: number): void {
    const isNext = ({ isGone, words }: TextRow) => !isGone && (this.model.filter === 'all' || !words)
    const { rows } = this.model
    const later = rows.findIndex((row, place) => place > at && isNext(row))
    const next = later < 0 && this.model.filter === 'missing' ? rows.findIndex(isNext) : later
    if (next < 0) return
    this.appendRows(next + 1 - this.rows.length)
    this.rows[next].field.grab_focus()
  }

  private focusRowBeside(at: number, by: 1 | -1): boolean {
    const { rows } = this.model
    let to = at + by
    while (rows[to]?.isGone) to += by
    if (!rows[to]) return false
    this.appendRows(to + 1 - this.rows.length)
    this.rows[to].field.grab_focus()
    return true
  }

  // ── What the person looks at stays where it is ──

  private focusedRow(): TextFieldRow | undefined {
    return this.rows.find(({ field }) => field.has_focus)
  }

  /** Scroll as little as it takes to see the field being typed in. */
  private revealFocused(): void {
    if (this.revealing) return
    this.revealing = this.scroller.add_tick_callback(() => {
      this.revealing = 0
      const field = this.focusedRow()?.field
      if (field) (this.scroller.child as Gtk.Viewport).scroll_to(field, null)
      return GLib.SOURCE_REMOVE
    })
  }

  /** Run `change`, and undo in the scroll position what it adds above the row the person is at. */
  private holdStill(change: () => void): void {
    const anchor = (this.focusedRow() ?? this.firstVisibleRow())?.widget
    let before = anchor ? this.topOf(anchor) : null
    change()
    if (!anchor || before === null || this.settling) return
    const until = GLib.get_monotonic_time() + SETTLE_MS * 1000
    this.settling = this.scroller.add_tick_callback(() => {
      const now = this.topOf(anchor)
      if (now !== null && before !== null && now !== before) {
        const { vadjustment } = this.scroller
        vadjustment.set_value(vadjustment.value + now - before)
        before = now
      }
      if (GLib.get_monotonic_time() < until) return GLib.SOURCE_CONTINUE
      this.settling = 0
      return GLib.SOURCE_REMOVE
    })
  }

  private firstVisibleRow(): TextFieldRow | undefined {
    const { value } = this.scroller.vadjustment
    return this.rows.find(({ widget }) => (this.topOf(widget) ?? 0) >= value)
  }

  /** Where a row starts on the whole page, however far it is scrolled. */
  private topOf(widget: Gtk.Widget): number | null {
    const [isPlaced, bounds] = widget.compute_bounds(this.list)
    return isPlaced ? bounds.get_y() : null
  }

  private stop(): void {
    if (this.building) GLib.source_remove(this.building)
    if (this.settling) this.scroller.remove_tick_callback(this.settling)
    if (this.revealing) this.scroller.remove_tick_callback(this.revealing)
    this.building = 0
    this.settling = 0
    this.revealing = 0
  }
}
