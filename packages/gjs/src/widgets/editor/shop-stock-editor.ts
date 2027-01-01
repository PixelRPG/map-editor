import Adw from '@girs/adw-1'
import Gio from '@girs/gio-2.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import { type ComponentData, type EntityDefinition, isLocalizedText, type ShopStockEntry } from '@pixelrpg/engine'
import { gettext as _, ngettext } from 'gettext'
import { discard, signalsOf } from '../../utils/discard.ts'
import { quietTip } from '../../utils/quiet-tip.ts'
import { spinRow } from '../common/preference-rows.ts'
import { type ComponentRefOptions, sameFieldOptions } from './component-inspector.ts'
import { presentChoices } from './choice-picker-row.ts'
import { putKeyboard, rememberFocus, returnTo } from './keep-focus.ts'
import { moveItemTo, removeItem } from './event-action-model.ts'
import { itemDisplayName } from './item-picker.model.ts'
import { itemPickerRow } from './item-picker-row.ts'
import { itemPicturesImage } from './item-picture.ts'
import { type LocalizedEntryRow, localizedEntryRow } from './language-text-row.ts'
import { attachReorder, type DragState, rowMenu } from './list-row-edits.ts'
import {
  addStockLine,
  goodsToTake,
  hasGoods,
  moveStockLine,
  removeStockLine,
  setStockItem,
  type ShopChoice,
  setStockPrice,
  stockOf,
  stockPriceShown,
  withoutGoods,
} from './shop-stock.model.ts'
import { TextLanguageState } from './text-language.model.ts'

const PRICE_MAX = 100000

const shopIn = (thing: EntityDefinition | null) => thing?.components.find(({ type }) => type === 'shop')

/** Typed view of the signals {@link ShopStockEditor} registers; see `EventActionListEditorSignals`. */
export interface ShopStockEditorSignals extends Adw.PreferencesGroup.SignalSignatures {
  'data-changed': (dataJson: string) => void
  'remove-requested': () => void
}

/**
 * The bespoke editor of a shop: what the shopkeeper says first, then one expander row per line (the
 * item's name as title, its price as subtitle so a narrow inspector never
 * truncates the value), the item picker and a price spin inside, a handle to drag it and a "⋯"
 * menu for Move up / Move down / Remove, and "Add something to sell" at
 * the end, with "Take the goods of another shop…" below it while another one
 * sells something that is missing here. Every structural or value edit emits ONE `data-changed` with
 * the whole `{ type: 'shop', stock, line }` data, so it is one undo step.
 */
export class ShopStockEditor extends Adw.PreferencesGroup {
  private _stock: ShopStockEntry[] = []
  private _refOptions: ComponentRefOptions = {}
  private _rows: Gtk.Widget[] = []
  /** Which line is open; a line takes it along where it goes. */
  private _open: boolean[] = []
  private _menus: Gtk.MenuButton[] = []
  private readonly _drag: DragState = { drag: null }
  private _headerMenu: Gtk.MenuButton | null = null
  private _data: ComponentData = { type: 'shop' }
  private readonly _textLanguage = new TextLanguageState()
  private _greeting: LocalizedEntryRow | null = null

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
    this._greeting?.refresh()
    if (JSON.stringify(stock) === JSON.stringify(this._stock)) {
      this._lookForShops()
      return
    }
    this._stock = stock
    this._rebuild()
  }

  setRefOptions(options: ComponentRefOptions): void {
    if (sameFieldOptions(options, this._refOptions)) {
      this._lookForShops()
      return
    }
    this._refOptions = options
    this._textLanguage.setLanguages(options.languages)
    this._rebuild()
  }

  /** The id of the thing that sells this, for the Undo. */
  setOwner(id: string): void {
    this._ownerId = id
  }

  private _ownerId = ''
  private _add: Adw.ButtonRow | null = null
  private _take: Adw.ButtonRow | null = null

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
    return ngettext('%d coin', '%d coins', price).replace('%d', String(price))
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
    this._menus = []
    this._greeting?.dispose()
    this._greeting = this._greetingRow()
    this._append(this._greeting.row)
    const items = this._refOptions.items ?? []
    this._stock.forEach((line, index) => {
      const row = new Adw.ExpanderRow({
        title: line.itemId ? itemDisplayName(items, line.itemId, _('Missing item')) : _('Choose what to sell'),
        subtitle: this._priceText(line),
        expanded: this._open[index] ?? false,
      })
      signalsOf(row).connect(row, 'notify::expanded', () => {
        this._open[index] = row.get_expanded()
      })
      attachReorder(row, this._drag, this, index, (from, to) => this._move(from, to))
      row.add_suffix(this._lineMenu(index))
      row.add_row(
        itemPickerRow(this._refOptions, line.itemId, _('Item'), (id) => {
          this._open[index] = true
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
      this._open[this._stock.length] = true
      this._commit(addStockLine(this._stock))
    })
    this._add = add
    this._append(add)
    const take = new Adw.ButtonRow({ title: _('Take the goods of another shop…') })
    signalsOf(take).connect(take, 'activated', () => this._chooseShop(take))
    this._take = take
    this._append(take)
    this._lookForShops()
  }

  /** The other shops with what each sells that is missing here. One on a map is no other shop than in the Library. */
  private _shops(): { shop: ShopChoice; goods: ShopStockEntry[] }[] {
    const known = new Set((this._refOptions.items ?? []).map(({ value }) => value))
    return (this._refOptions.shops?.() ?? [])
      .filter(({ of, mapName }) => of !== this._ownerId || mapName)
      .map((shop) => ({ shop, goods: goodsToTake(this._stock, shop.stock, (id) => known.has(id)) }))
      .filter(({ goods }) => goods.length > 0)
  }

  private _lookForShops(): void {
    this._take?.set_visible(this._shops().length > 0)
  }

  private _chooseShop(row: Adw.ButtonRow): void {
    const { items = [], pictureSheet } = this._refOptions
    const shops = this._shops()
    const pictures = ({ goods }: (typeof shops)[number]) =>
      goods.flatMap(({ itemId }) => items.find(({ value }) => value === itemId)?.picture ?? [])
    const isPictured = shops.some((shop) => pictures(shop).length > 0)
    const back = returnTo(row)
    presentChoices(
      row,
      {
        title: _('Whose goods?'),
        emptyText: '',
        choices: () =>
          shops.map(({ shop: { name, mapName }, goods }, i) => ({
            value: String(i),
            label: name,
            detail: [
              ...(mapName ? [_('On the map “%s”.').replace('%s', () => mapName)] : []),
              goods.map(({ itemId }) => itemDisplayName(items, itemId, '')).join(', '),
            ].join('\n'),
          })),
        ...(isPictured && {
          choicePicture: (i: string) => itemPicturesImage(pictures(shops[Number(i)]), pictureSheet),
        }),
      },
      '',
      (i) => {
        this._takeGoods(shops[Number(i)].shop)
        back()
      },
    )
  }

  /** A friend may have added some of it while the list was open. */
  private _takeGoods({ stock }: ShopChoice): void {
    const known = new Set((this._refOptions.items ?? []).map(({ value }) => value))
    const taken = goodsToTake(this._stock, stock, (id) => known.has(id))
    if (taken.length === 0) return
    this._commit([...this._stock, ...taken])
    const stockIn = (thing: EntityDefinition | null) => stockOf(shopIn(thing) ?? { type: 'shop' })
    this._refOptions.onEditToUndo?.({
      words: ngettext('Added %d thing to sell', 'Added %d things to sell', taken.length).replace(
        '%d',
        String(taken.length),
      ),
      of: this._ownerId,
      canUndo: (now) => hasGoods(stockIn(now), taken),
      undo: (now) => ({
        ...now,
        components: now.components.map((component) =>
          component === shopIn(now) ? { ...component, stock: withoutGoods(stockIn(now), taken) } : component,
        ),
      }),
    })
  }

  private _lineMenu(index: number): Gtk.MenuButton {
    const menu = rowMenu({
      index,
      length: this._stock.length,
      removeLabel: _('Remove'),
      move: (to) => this._move(index, to),
      remove: () => this._change(removeStockLine(this._stock, index), removeItem(this._openLines(), index), index),
    })
    this._menus[index] = menu
    return menu
  }

  private _openLines(): boolean[] {
    return this._stock.map((_line, i) => this._open[i] ?? false)
  }

  private _move(from: number, to: number): void {
    this._change(moveStockLine(this._stock, from, to), moveItemTo(this._openLines(), from, to), to)
  }

  /** The lines are other ones, each as `open` as it was; the keyboard is on the menu at `at` then. */
  private _change(next: ShopStockEntry[], open: boolean[], at: number): void {
    this._open = open
    this._commit(next)
    putKeyboard(this, () => this._menus[Math.min(at, this._menus.length - 1)] ?? this._add ?? this)
  }

  /** Emptied again, the shop greets as the game does and the thing keeps no trace of it. */
  private _greetingRow(): LocalizedEntryRow {
    return localizedEntryRow({
      title: _('Greeting'),
      state: this._textLanguage,
      get: () => (isLocalizedText(this._data.line) ? this._data.line : undefined),
      set: (next) => {
        const isEmpty = (typeof next === 'string' ? [next] : Object.values(next)).every((words) => !words?.trim())
        const { line, ...rest } = this._data
        if (JSON.stringify(line) === JSON.stringify(next) || (isEmpty && line === undefined)) return
        this._data = isEmpty ? (rest as ComponentData) : { ...this._data, line: next }
        this._commit(this._stock, false)
      },
    })
  }

  private _append(row: Gtk.Widget): void {
    this.add(row)
    this._rows.push(row)
  }
}

GObject.type_ensure(ShopStockEditor.$gtype)
