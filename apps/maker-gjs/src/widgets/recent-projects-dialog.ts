import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import type Gtk from '@girs/gtk-4.0'
import { discard, discardWhenClosed, searchField, searchRows, SignalScope, signalsOf, usesFinger } from '@pixelrpg/gjs'

import type { RecentProjectEntry } from '../services/recent-projects.ts'
import { markNamesakes } from '../services/welcome-model.ts'
import { buildRecentProjectRow, recentTitle } from './recent-project-row.ts'
import Template from './recent-projects-dialog.blp'

/**
 * Typed view of the signals {@link RecentProjectsDialog} registers, layered on the parent's
 * own so inherited signals keep their argument lists.
 *
 * `@girs` 5 dropped the permissive `connect(signal: string, …)` overload
 * every generated class carried, so a class that registers its own signals
 * now has to spell them out — `SignalMethods` refines the inherited method
 * rather than replacing it at run time.
 */
export interface RecentProjectsDialogSignals extends Adw.Dialog.SignalSignatures {
  'recent-selected': (projectPath: string) => void
  'new-game': () => void
}

/** This many are seen at a glance; a longer list gets a search field. */
const AT_A_GLANCE = 6

/**
 * All games of the person as a dialog, the last one changed first. The first
 * screen leads here when it has no room for all of them, and so does the
 * primary menu while a game is open. The rows are those of the welcome view's
 * recents ({@link buildRecentProjectRow}), without a menu: nothing can be
 * copied or deleted from here.
 *
 * Emits `recent-selected` with the project path, or `new-game`; the host
 * opens that game and closes the dialog. `win.open-recent-projects` presents one.
 */
export class RecentProjectsDialog extends Adw.Dialog {
  declare _scroller: Gtk.ScrolledWindow
  declare _recents_list: Gtk.ListBox
  declare _empty_recents_row: Adw.ActionRow
  declare _new_game_row: Adw.ButtonRow

  declare _view: Adw.ToolbarView
  declare _nothing_row: Adw.ActionRow

  /** Read by the display spec, like {@link _search}. */
  _rows: Gtk.Widget[] = []
  private _find: ((typed: string) => Gtk.Widget[]) | null = null
  private _found: readonly Gtk.Widget[] = []
  _search: Gtk.SearchEntry | null = null
  /** What loads the picture of a row that was not in sight yet. */
  private _unseen = new Map<Gtk.Widget, () => void>()
  private _lookQueued = false
  private signals = new SignalScope()

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgRecentProjectsDialog',
        Template,
        InternalChildren: ['view', 'scroller', 'new_game_row', 'recents_list', 'empty_recents_row', 'nothing_row'],
        Signals: {
          // Absolute path of the chosen `game-project.json`.
          'recent-selected': { param_types: [GObject.TYPE_STRING] },
          'new-game': { param_types: [] },
        },
      },
      RecentProjectsDialog,
    )
  }

  declare connect: GObject.SignalMethods<this, RecentProjectsDialogSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, RecentProjectsDialogSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, RecentProjectsDialogSignals>['emit']

  constructor() {
    super()
    discardWhenClosed(this)
  }

  vfunc_map(): void {
    super.vfunc_map()
    const way = this._scroller.get_vadjustment()
    this.signals.connect(way, 'value-changed', () => this._lookSoon())
    // The height of the list and of the window, once they are known.
    this.signals.connect(way, 'changed', () => this._lookSoon())
    this._lookSoon()
  }

  vfunc_unmap(): void {
    this.signals.disconnectAll()
    super.vfunc_unmap()
  }

  vfunc_closed(): void {
    super.vfunc_closed()
    this._clear()
  }

  /** The template's handler. */
  _onNewGame(): void {
    this.emit('new-game')
  }

  /** Replace the list; an empty array keeps the built-in placeholder row. */
  setRecentProjects(recents: RecentProjectEntry[]): void {
    this._clear()
    this._empty_recents_row.set_visible(recents.length === 0)
    const named: { row: Adw.ActionRow; text: string }[] = []
    for (const recent of markNamesakes(recents)) {
      let picture: (() => void) | null = null
      const row = buildRecentProjectRow(
        recent,
        (path) => this.emit('recent-selected', path),
        undefined,
        (load) => {
          picture = load
        },
      )
      if (picture) this._unseen.set(row, picture)
      this._recents_list.append(row)
      this._rows.push(row)
      named.push({ row, text: `${recentTitle(recent)} ${recent.caption}` })
    }
    this._find = searchRows(named)
    if (recents.length > AT_A_GLANCE) this._addSearch()
    this._filter()
  }

  private _addSearch(): void {
    if (this._search) return
    const entry = searchField(() => this.close())
    this._search = entry
    signalsOf(entry).connect(entry, 'search-changed', () => this._filter())
    signalsOf(entry).connect(entry, 'activate', () => {
      const first = this._found.find((row) => row.get_sensitive())
      if (entry.get_text().trim()) first?.activate()
    })
    this._view.add_top_bar(new Adw.Clamp({ child: entry, marginStart: 12, marginEnd: 12, marginBottom: 6 }))
    // For a finger the list comes first: the field would raise the keyboard over it.
    this.set_focus(usesFinger(this) ? (this._rows[0] ?? null) : entry)
  }

  /** Only the games called like what was typed. */
  private _filter(): void {
    const typed = this._search?.get_text().trim() ?? ''
    this._found = this._find?.(typed) ?? []
    this._nothing_row.set_visible(this._rows.length > 0 && this._found.length === 0)
    this._lookSoon()
  }

  private _clear(): void {
    for (const row of this._rows) discard(this._recents_list, row)
    this._rows = []
    this._find = null
    this._found = []
    this._unseen.clear()
  }

  /** On idle, so after the rows have their places, and once for a whole flick of the wheel. */
  private _lookSoon(): void {
    if (this._lookQueued || this._unseen.size === 0) return
    this._lookQueued = true
    GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
      this._lookQueued = false
      if (this.get_mapped()) this._loadSeenPictures()
      return GLib.SOURCE_REMOVE
    })
  }

  /** Each picture reads a whole game: only those in sight, and one screen further for who scrolls on. */
  private _loadSeenPictures(): void {
    const way = this._scroller.get_vadjustment()
    const screen = way.get_page_size()
    if (screen <= 0) return
    for (const [row, load] of [...this._unseen]) {
      const [placed, bounds] = row.compute_bounds(this._scroller)
      if (!placed || bounds.get_height() <= 0) continue
      const y = bounds.get_y()
      if (y > 2 * screen || y + bounds.get_height() < 0) continue
      this._unseen.delete(row)
      load()
    }
  }
}

GObject.type_ensure(RecentProjectsDialog.$gtype)
