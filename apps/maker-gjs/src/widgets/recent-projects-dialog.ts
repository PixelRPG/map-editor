import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import type Gtk from '@girs/gtk-4.0'
import { discard, SignalScope } from '@pixelrpg/gjs'

import type { RecentProjectEntry } from '../services/recent-projects.ts'
import { markNamesakes } from '../services/welcome-model.ts'
import { buildRecentProjectRow } from './recent-project-row.ts'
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
}

/**
 * All games of the person as a dialog, the last one changed first. The first
 * screen leads here when it has no room for all of them, and so does the
 * primary menu while a game is open. The rows are those of the welcome view's
 * recents ({@link buildRecentProjectRow}), without a menu: nothing can be
 * copied or deleted from here.
 *
 * Emits `recent-selected` with the project path; the host loads it and
 * closes the dialog. `win.open-recent-projects` presents one.
 */
export class RecentProjectsDialog extends Adw.Dialog {
  declare _scroller: Gtk.ScrolledWindow
  declare _recents_list: Gtk.ListBox
  declare _empty_recents_row: Adw.ActionRow

  private _rows: Gtk.Widget[] = []
  /** What loads the picture of a row that was not in sight yet. */
  private _unseen = new Map<Gtk.Widget, () => void>()
  private _lookQueued = false
  private signals = new SignalScope()

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgRecentProjectsDialog',
        Template,
        InternalChildren: ['scroller', 'recents_list', 'empty_recents_row'],
        Signals: {
          // Absolute path of the chosen `game-project.json`.
          'recent-selected': { param_types: [GObject.TYPE_STRING] },
        },
      },
      RecentProjectsDialog,
    )
  }

  declare connect: GObject.SignalMethods<this, RecentProjectsDialogSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, RecentProjectsDialogSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, RecentProjectsDialogSignals>['emit']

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

  /** Replace the list; an empty array keeps the built-in placeholder row. */
  setRecentProjects(recents: RecentProjectEntry[]): void {
    this._clear()
    this._empty_recents_row.set_visible(recents.length === 0)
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
    }
    this._lookSoon()
  }

  private _clear(): void {
    for (const row of this._rows) discard(this._recents_list, row)
    this._rows = []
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
