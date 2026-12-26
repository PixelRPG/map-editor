import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import { quietTip, SEARCHABLE_FROM } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import { inOrder, type ListMemory, ListOrder, type OrderedList } from '../services/list-order.ts'

const NOTHING_KNOWN: ListMemory = {
  orderOf: () => ListOrder.Made,
  setOrder: () => {},
  usedIn: () => [],
  use: () => {},
}

/**
 * What stands above a long list: its search and the button for its order. A
 * short list has neither, and stands as it was made: nobody could put it back.
 */
export class ListHead extends Gtk.Box {
  private _memory = NOTHING_KNOWN
  private _order = ListOrder.Made
  /** As it was when the list came into sight: a row must not leave the finger that opens it. */
  private _used: readonly string[] = []
  private readonly _action: Gio.SimpleAction

  static {
    GObject.registerClass({ GTypeName: 'PixelRpgListHead' }, this)
  }

  /** `showAnew`: the list is to be built in another order. */
  constructor(
    entry: Gtk.SearchEntry,
    private readonly _list: OrderedList,
    private readonly _showAnew: () => void,
  ) {
    super({ spacing: 6, visible: false })
    this._action = Gio.SimpleAction.new_stateful('by', new GLib.VariantType('s'), GLib.Variant.new_string(this._order))
    this._action.connect('change-state', (_action, value) => {
      if (value) this._choose(value.get_string()[0] as ListOrder)
    })
    const actions = new Gio.SimpleActionGroup()
    actions.add_action(this._action)
    this.insert_action_group('order', actions)
    const menu = new Gio.Menu()
    menu.append(_('As made'), `order.by::${ListOrder.Made}`)
    menu.append(_('By name'), `order.by::${ListOrder.Name}`)
    menu.append(_('Used last'), `order.by::${ListOrder.Used}`)
    const button = new Gtk.MenuButton({
      iconName: 'view-sort-descending-symbolic',
      tooltipText: _('Order of the list'),
      menuModel: menu,
      cssClasses: ['flat'],
    })
    quietTip(button)
    this.append(entry)
    this.append(button)
  }

  /** Where the choice and what was opened are kept. */
  set memory(memory: ListMemory) {
    this._memory = memory
    this.lookAgain()
  }

  /** The list comes into sight. Answers whether it may stand in another order now. */
  lookAgain(): boolean {
    const used = this._memory.usedIn(this._list)
    const order = this._memory.orderOf(this._list)
    const isOther = order !== this._order || (order === ListOrder.Used && used.join('\n') !== this._used.join('\n'))
    this._used = used
    this._order = order
    this._action.set_state(GLib.Variant.new_string(order))
    return isOther
  }

  /** Somebody opened `id`. */
  use(id: string): void {
    this._memory.use(this._list, id)
  }

  /** How many rows there are; it comes and goes with them. */
  set count(rows: number) {
    this.set_visible(rows >= SEARCHABLE_FROM)
  }

  /** `values` as they are to stand. */
  sort<T extends { readonly id: string; readonly name: string }>(values: readonly T[]): T[] {
    return inOrder(values, this.visible ? this._order : ListOrder.Made, this._used)
  }

  /** Groups whose values are sorted already: the one with the last used value goes first. */
  sortGroups<T>(groups: readonly T[], idsOf: (group: T) => readonly string[]): readonly T[] {
    if (!this.visible || this._order !== ListOrder.Used) return groups
    const placeOf = (group: T) => {
      const places = idsOf(group).flatMap((id) => (this._used.includes(id) ? [this._used.indexOf(id)] : []))
      return Math.min(this._used.length, ...places)
    }
    return groups.toSorted((a, b) => placeOf(a) - placeOf(b))
  }

  private _choose(order: ListOrder): void {
    this._memory.setOrder(this._list, order)
    this.lookAgain()
    this._showAnew()
  }
}

GObject.type_ensure(ListHead.$gtype)
