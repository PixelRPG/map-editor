import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import { discard, discardWhenClosed, signalsOf, type StarterPackCard, StarterPackShelf } from '@pixelrpg/gjs'
import { gettext as _, ngettext } from 'gettext'

import type { MapSheet } from '../../services/map-sheets.ts'
import Template from './add-graphics-dialog.blp'

GObject.type_ensure(StarterPackShelf.$gtype)

export interface AddGraphicsDialogSignals extends Adw.Dialog.SignalSignatures {
  'pack-selected': (packId: string) => void
  /** A sheet of the game that the open map does not have yet. */
  'sheet-selected': (spriteSetId: string) => void
  /** Take off a sheet that the map draws nothing with. Close the dialog then, or call {@link AddGraphicsDialog.keepOnMap}. */
  'sheet-taken-off': (spriteSetId: string) => void
  /** Somebody wants to see where the tiles of a sheet lie. */
  'tiles-shown': (spriteSetId: string) => void
  'import-requested': () => void
  'draw-requested': () => void
}

function useText(tiles: number, isFloor: boolean): string {
  if (tiles > 0) return ngettext('%d tile', '%d tiles', tiles).replace('%d', String(tiles))
  // Translators: below the name of a sheet of tiles: the eraser puts a tile of it down.
  return isFloor ? _('The floor of this map') : _('Not used')
}

/**
 * The choice behind the Tilesets "+" and the "+" beside a map's tilesets: a
 * sheet the game has already, a starter pack, the child's own image
 * or a picture they draw now.
 * Presentation only — it names the pick and closes itself; the
 * host runs `win.add-starter-pack` or the import dialog.
 */
export class AddGraphicsDialog extends Adw.Dialog {
  declare _own_shelf: StarterPackShelf
  declare _shelf: StarterPackShelf
  declare _import_row: Adw.ButtonRow
  declare _draw_row: Adw.ButtonRow
  declare _on_map_group: Adw.PreferencesGroup
  declare _scroller: Gtk.ScrolledWindow

  static {
    GObject.registerClass(
      {
        GTypeName: 'AddGraphicsDialog',
        Template,
        InternalChildren: ['own_shelf', 'shelf', 'import_row', 'draw_row', 'on_map_group', 'scroller'],
        Signals: {
          'pack-selected': { param_types: [GObject.TYPE_STRING] },
          'sheet-selected': { param_types: [GObject.TYPE_STRING] },
          'sheet-taken-off': { param_types: [GObject.TYPE_STRING] },
          'tiles-shown': { param_types: [GObject.TYPE_STRING] },
          'import-requested': {},
          'draw-requested': {},
        },
      },
      AddGraphicsDialog,
    )
  }

  declare connect: GObject.SignalMethods<this, AddGraphicsDialogSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, AddGraphicsDialogSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, AddGraphicsDialogSignals>['emit']

  constructor() {
    super()
    this._shelf.lockAdded = true
    signalsOf(this._shelf).connect(this._shelf, 'pack-selected', (_s: StarterPackShelf, packId: string) => {
      this.emit('pack-selected', packId)
      this.close()
    })
    signalsOf(this._own_shelf).connect(
      this._own_shelf,
      'pack-selected',
      (_s: StarterPackShelf, spriteSetId: string) => {
        this.emit('sheet-selected', spriteSetId)
        this.close()
      },
    )
    signalsOf(this._import_row).connect(this._import_row, 'activated', () => {
      this.emit('import-requested')
      this.close()
    })
    signalsOf(this._draw_row).connect(this._draw_row, 'activated', () => {
      this.emit('draw-requested')
      this.close()
    })
    discardWhenClosed(this)
  }

  /**
   * Offer what the open map can still get: the game's own sheets, and packs to
   * paint with. Below them the sheets it has.
   */
  offerForMap(sheets: readonly StarterPackCard[], packs: readonly StarterPackCard[], onMap: readonly MapSheet[]): void {
    this.set_title(_('More tiles'))
    this._own_shelf.setCards(sheets)
    this._shelf.lockAdded = false
    this._shelf.setCards(packs)
    this._showOnMap(onMap)
  }

  /** It does not go: somebody painted with it since the list was made. `onMap` is how it is now. */
  keepOnMap(spriteSetId: string, onMap: readonly MapSheet[]): void {
    this._showOnMap(onMap)
    const row = this._rows.get(spriteSetId)
    if (!row) return
    // Translators: %s is a sheet of tiles that somebody wants to take off the open map.
    const why = _('“%s” stays: somebody has just painted with it.').replace('%s', () => row.title)
    row.set_subtitle(`${row.subtitle}\n${why}`)
    this._buttons.get(spriteSetId)?.grab_focus()
    this._reveal(row)
    row.announce(why, Gtk.AccessibleAnnouncementPriority.MEDIUM)
  }

  /** The focus brings only the button into view, and what the row says may still lie below the edge. */
  private _reveal(row: Gtk.Widget): void {
    let last = ''
    let tries = 3
    this._scroller.add_tick_callback(() => {
      if (!row.get_parent()) return GLib.SOURCE_REMOVE
      const { value, pageSize } = this._scroller.vadjustment
      // A new row has its place only after the next layout, the focus scrolls once more after that, and the dialog may
      // still be growing.
      const now = `${value} ${pageSize}`
      const isAtRest = row.get_height() > 0 && now === last
      last = now
      if (!isAtRest) return GLib.SOURCE_CONTINUE
      const [, at] = row.compute_bounds(this._scroller)
      const isInSight = at.get_y() >= 0 && at.get_y() + at.get_height() <= pageSize
      if (isInSight || tries-- === 0) return GLib.SOURCE_REMOVE
      ;(this._scroller.child as Gtk.Viewport).scroll_to(row, null)
      last = ''
      return GLib.SOURCE_CONTINUE
    })
  }

  private readonly _rows = new Map<string, Adw.ActionRow>()
  private readonly _buttons = new Map<string, Gtk.Button>()

  private _showOnMap(onMap: readonly MapSheet[]): void {
    for (const row of this._rows.values()) discard(this._on_map_group, row)
    this._rows.clear()
    this._buttons.clear()
    for (const sheet of onMap) {
      const row = this._sheetRow(sheet)
      this._on_map_group.add(row)
      this._rows.set(sheet.id, row)
    }
    this._on_map_group.set_visible(onMap.length > 0)
  }

  private _sheetRow({ id, name, tiles, isFloor }: MapSheet): Adw.ActionRow {
    const row = new Adw.ActionRow({ title: name, subtitle: useText(tiles, isFloor), useMarkup: false })
    if (tiles === 0 && isFloor) return row
    const button = new Gtk.Button({ label: tiles > 0 ? _('Show me') : _('Remove'), valign: Gtk.Align.CENTER })
    signalsOf(row).connect(button, 'clicked', () => {
      if (tiles === 0) {
        this.emit('sheet-taken-off', id)
        return
      }
      this.emit('tiles-shown', id)
      this.close()
    })
    row.add_suffix(button)
    this._buttons.set(id, button)
    return row
  }

  /** The packs to offer; one the project already holds shows as added. */
  setPacks(cards: readonly StarterPackCard[]): void {
    this._shelf.setCards(cards)
  }
}
