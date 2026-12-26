import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import { discardWhenClosed, searchField, signalsOf, usesFinger } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import { type FoundEntry, type GameIndex, linkOf } from '../../services/find-in-game.model.ts'
import type { CheckupLink } from '../../services/game-checkup.model.ts'
import { KeptRows } from '../game/kept-rows.ts'
import { type FoundPictures, FoundRow } from './found-row.ts'

const DIALOG_WIDTH = 440
const DIALOG_HEIGHT = 640
/** More rows than anybody reads: one more letter is quicker than scrolling on. */
const MAX_ROWS = 60

export interface FindHost {
  /** Everything there is to find, as the game is now. */
  index(): GameIndex
  /** The maps, the one worked on last first. */
  mapOrder(): readonly string[]
  /** The thing that is chosen on the map right now. */
  selected(): string | null
  readonly pictures: FoundPictures
  /** Lead to what was tapped. The dialog is closed by then. */
  go(link: CheckupLink): void
}

/** "Find": one field and one list for everything in the game. */
export class FindInGame {
  readonly dialog: Adw.Dialog
  private readonly _entry: Gtk.SearchEntry
  private readonly _list = new Gtk.ListBox({
    selectionMode: Gtk.SelectionMode.NONE,
    valign: Gtk.Align.START,
    cssClasses: ['boxed-list'],
  })
  private readonly _guess = new Gtk.Label({
    wrap: true,
    xalign: 0,
    cssClasses: ['dim-label'],
    marginBottom: 12,
    accessibleRole: Gtk.AccessibleRole.STATUS,
  })
  private readonly _more = new Gtk.Label({ wrap: true, cssClasses: ['dim-label', 'caption'], marginTop: 12 })
  private readonly _nothing = new Adw.StatusPage({
    iconName: 'system-search-symbolic',
    title: _('Nothing found'),
    description: _('Look for a name, or for a word somebody says.'),
  })
  private readonly _pages = new Gtk.Stack({ hhomogeneous: false, vhomogeneous: false })
  private readonly _toasts = new Adw.ToastOverlay()
  private readonly _rows: KeptRows<FoundEntry>
  private _index: GameIndex
  private _shown: readonly FoundEntry[] = []

  /** `typed` is what was looked for last: marked, so the next letter replaces it. */
  constructor(
    private readonly _host: FindHost,
    typed = '',
  ) {
    this._index = _host.index()
    this.dialog = new Adw.Dialog({ title: _('Find'), contentWidth: DIALOG_WIDTH, contentHeight: DIALOG_HEIGHT })
    this._entry = searchField(() => this.dialog.close())
    this._entry.set_text(typed)
    this._rows = new KeptRows(
      () => this._list,
      ({ key }) => key,
      (entry) => new FoundRow(entry, _host.pictures, (tapped) => this._open(tapped)),
    )
    this._build()
    this._show()
    signalsOf(this._entry).connect(this._entry, 'search-changed', () => {
      this._show()
      this._scroller.get_vadjustment().set_value(0)
    })
    signalsOf(this._entry).connect(this._entry, 'activate', () => {
      if (this.typed && this._shown[0]) this._open(this._shown[0])
    })
    discardWhenClosed(this.dialog)
  }

  get typed(): string {
    return this._entry.get_text().trim()
  }

  present(parent: Gtk.Widget): void {
    this.dialog.present(parent)
    // For a finger the list comes first: a field with the focus raises the keyboard over it.
    const first = this._list.get_row_at_index(0)
    if (usesFinger(parent) && first) {
      this.dialog.set_focus(first)
      this._markOnFirstTap()
    } else {
      this.dialog.set_focus(this._entry)
      this._entry.select_region(0, -1)
    }
  }

  /** The tap that gives the field the focus puts the cursor behind the old word: mark it after that. */
  private _markOnFirstTap(): void {
    const old = this._entry.get_text()
    if (!old) return
    const focus = new Gtk.EventControllerFocus()
    this._entry.add_controller(focus)
    signalsOf(this._entry).connectUntil(focus, 'enter', () => {
      GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
        if (this._entry.get_text() === old) this._entry.select_region(0, -1)
        return GLib.SOURCE_REMOVE
      })
      return true
    })
  }

  /** The game changed, here or at a friend's. */
  refresh(): void {
    this._index = this._host.index()
    this._show()
  }

  private readonly _scroller = new Gtk.ScrolledWindow({ hscrollbarPolicy: Gtk.PolicyType.NEVER, vexpand: true })

  private _build(): void {
    const box = new Gtk.Box({
      orientation: Gtk.Orientation.VERTICAL,
      marginTop: 6,
      marginBottom: 12,
      marginStart: 12,
      marginEnd: 12,
    })
    box.append(this._guess)
    box.append(this._list)
    box.append(this._more)
    this._scroller.set_child(new Adw.Clamp({ child: box }))
    this._pages.add_named(this._scroller, 'found')
    this._pages.add_named(this._nothing, 'nothing')
    this._toasts.set_child(this._pages)
    const view = new Adw.ToolbarView({ content: this._toasts })
    view.add_top_bar(new Adw.HeaderBar())
    view.add_top_bar(new Adw.Clamp({ child: this._entry, marginStart: 12, marginEnd: 12, marginBottom: 6 }))
    this.dialog.set_child(view)
  }

  private _show(): void {
    const { typed } = this
    const {
      entries,
      more,
      isGuess = false,
    } = typed ? this._index.search(typed, MAX_ROWS) : this._index.browse(this._host.mapOrder(), MAX_ROWS)
    this._shown = entries
    this._rows.show(entries)
    this._guess.set_visible(isGuess)
    this._guess.set_label(_('Nothing found for “%s”. Did you mean this?').replace('%s', () => typed))
    this._more.set_visible(more > 0)
    // Translators: %s is a number; below a list that shows only the first rows.
    this._more.set_label(_('And %s more. Type a word to find them.').replace('%s', String(more)))
    this._pages.set_visible_child_name(entries.length > 0 ? 'found' : 'nothing')
  }

  private _open(entry: FoundEntry): void {
    // A friend may have deleted it a moment ago.
    this.refresh()
    const now = this._index.now(entry)
    const link = now && linkOf(now, this._host.selected())
    if (!link) {
      this._toasts.add_toast(
        new Adw.Toast({ title: _('“%s” is gone.').replace('%s', () => entry.title), useMarkup: false }),
      )
      return
    }
    this.dialog.close()
    this._host.go(link)
  }
}
