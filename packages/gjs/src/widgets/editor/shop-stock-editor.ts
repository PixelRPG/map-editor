import Adw from '@girs/adw-1'
import Gio from '@girs/gio-2.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import type { ComponentData, ShopStockEntry } from '@pixelrpg/engine'
import { gettext as _, ngettext } from 'gettext'
import { discard, signalsOf } from '../../utils/discard.ts'
import { quietTip } from '../../utils/quiet-tip.ts'
import { spinRow } from '../common/preference-rows.ts'
import { type ComponentRefOptions, sameFieldOptions } from './component-inspector.ts'
import { rememberFocus } from './keep-focus.ts'
import { itemDisplayName } from './item-picker.model.ts'
import { itemPickerRow } from './item-picker-row.ts'
import {
  addStockLine,
  moveStockLine,
  removeStockLine,
  setStockItem,
  setStockPrice,
  stockOf,
  stockPriceShown,
} from './shop-stock.model.ts'

const PRICE_MAX = 100000

/** Typed view of the signals {@link ShopStockEditor} registers; see `EventActionListEditorSignals`. */
export interface ShopStockEditorSignals extends Adw.PreferencesGroup.SignalSignatures {
  'data-changed': (dataJson: string) => void
  'remove-requested': () => void
}

/**
 * The bespoke editor of a shop's stock: one expander row per line (the
 * item's name as title, its price as subtitle so a narrow inspector never
 * truncates the value), the item picker and a price spin inside, a "⋯"
 * menu for Move up / Move down / Remove, and "Add something to sell" at
 * the end. Every structural or value edit emits ONE `data-changed` with
 * the whole `{ type: 'shop', stock }` data, so it is one undo step.
 */
export class ShopStockEditor extends Adw.PreferencesGroup {
  private _stock: ShopStockEntry[] = []
  private _refOptions: ComponentRefOptions = {}
  private _rows: Gtk.Widget[] = []
  private _expanded = new Set<number>()
  private _headerMenu: Gtk.MenuButton | null = null
  private _data: ComponentData = { type: 'shop' }

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgShopStockEditor',
        Signals: {
          'data-changed': { param_types: [GObject.TYPE_STRING] },
          'remove-requested': {},
        },
      },
      ShopStockEditor,
    )
  }

  declare connect: GObject.SignalMethods<this, ShopStockEditorSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, ShopStockEditorSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, ShopStockEditorSignals>['emit']

  constructor() {
    super({
      title: _('For sale'),
      description: _('A price of 0 uses the item’s own price.'),
    })
    this._rebuild()
  }

  setData(data: ComponentData): void {
    const stock = stockOf(data)
    this._data = { ...data }
    if (JSON.stringify(stock) === JSON.stringify(this._stock)) return
    this._stock = stock
    this._rebuild()
  }

  setRefOptions(options: ComponentRefOptions): void {
    if (sameFieldOptions(options, this._refOptions)) return
    this._refOptions = options
    this._rebuild()
  }

  setRemovable(removable: boolean): void {
    if (removable && !this._headerMenu) {
      const actions = new Gio.SimpleActionGroup()
      const remove = new Gio.SimpleAction({ name: 'remove' })
      signalsOf(this).connect(remove, 'activate', () => this.emit('remove-requested'))
      actions.add_action(remove)
      this.insert_action_group('component', actions)
      const menu = new Gio.Menu()
      menu.append(_('Remove'), 'component.remove')
      this._headerMenu = new Gtk.MenuButton({
        iconName: 'view-more-symbolic',
        menuModel: menu,
        tooltipText: _('More'),
        cssClasses: ['flat'],
        valign: Gtk.Align.CENTER,
      })
      quietTip(this._headerMenu)
      this.set_header_suffix(this._headerMenu)
    } else if (!removable && this._headerMenu) {
      this.set_header_suffix(null)
      this._headerMenu = null
    }
  }

  private _commit(next: ShopStockEntry[], rebuild = true): void {
    this._stock = next
    this._data = { ...this._data, type: 'shop', stock: next.map((l) => ({ ...l })) }
    if (rebuild) this._rebuild()
    this.emit('data-changed', JSON.stringify(this._data))
  }

  private _priceText(line: ShopStockEntry): string {
    const price = stockPriceShown(line)
    if (price === 0) return _('Uses the item’s own price')
    return ngettext('%d gold', '%d gold', price).replace('%d', String(price))
  }

  private _rebuild(): void {
    const restoreFocus = rememberFocus(this, () => this._rows)
    this._redraw()
    restoreFocus()
  }

  /** See {@link PlaceKeeper}. */
  holdPlace(widget: Gtk.Widget): () => void {
    return rememberFocus(this, () => this._rows, undefined, widget)
  }

  private _redraw(): void {
    for (const row of this._rows) discard(this, row)
    this._rows = []
    const items = this._refOptions.items ?? []
    this._stock.forEach((line, index) => {
      const row = new Adw.ExpanderRow({
        title: line.itemId ? itemDisplayName(items, line.itemId, _('Missing item')) : _('Choose what to sell'),
        subtitle: this._priceText(line),
        expanded: this._expanded.has(index),
      })
      signalsOf(row).connect(row, 'notify::expanded', () => {
        if (row.get_expanded()) this._expanded.add(index)
        else this._expanded.delete(index)
      })
      row.add_suffix(this._lineMenu(index))
      row.add_row(
        itemPickerRow(this._refOptions, line.itemId, _('Item'), (id) => {
          this._expanded.add(index)
          this._commit(setStockItem(this._stock, index, id))
        }),
      )
      row.add_row(
        spinRow(_('Price'), stockPriceShown(line), { min: 0, max: PRICE_MAX, step: 1 }, (price) => {
          if (price === stockPriceShown(this._stock[index])) return
          const next = setStockPrice(this._stock, index, price)
          row.set_subtitle(this._priceText(next[index]))
          this._commit(next, false)
        }),
      )
      this._append(row)
    })
    const add = new Adw.ButtonRow({ title: _('Add something to sell'), startIconName: 'list-add-symbolic' })
    signalsOf(add).connect(add, 'activated', () => {
      this._expanded.add(this._stock.length)
      this._commit(addStockLine(this._stock))
    })
    this._append(add)
  }

  private _lineMenu(index: number): Gtk.MenuButton {
    const button = new Gtk.MenuButton({
      iconName: 'view-more-symbolic',
      tooltipText: _('Line options'),
      cssClasses: ['flat'],
      valign: Gtk.Align.CENTER,
    })
    const group = new Gio.SimpleActionGroup()
    const entries: [string, boolean, () => void][] = [
      ['up', index > 0, () => this._commit(moveStockLine(this._stock, index, index - 1))],
      ['down', index < this._stock.length - 1, () => this._commit(moveStockLine(this._stock, index, index + 1))],
      ['remove', true, () => this._commit(removeStockLine(this._stock, index))],
    ]
    for (const [name, enabled, run] of entries) {
      const action = new Gio.SimpleAction({ name, enabled })
      signalsOf(button).connect(action, 'activate', run)
      group.add_action(action)
    }
    const menu = Gio.Menu.new()
    const move = Gio.Menu.new()
    move.append(_('Move up'), 'line.up')
    move.append(_('Move down'), 'line.down')
    menu.append_section(null, move)
    const remove = Gio.Menu.new()
    remove.append(_('Remove'), 'line.remove')
    menu.append_section(null, remove)
    button.set_menu_model(menu)
    quietTip(button)
    button.insert_action_group('line', group)
    return button
  }

  private _append(row: Gtk.Widget): void {
    this.add(row)
    this._rows.push(row)
  }
}

GObject.type_ensure(ShopStockEditor.$gtype)
