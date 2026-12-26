import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import { reparentWidget } from '@pixelrpg/gjs'

import Template from './empty-page.blp'

const string = (name: string) =>
  GObject.ParamSpec.string(name, name, `The ${name} of the page`, GObject.ParamFlags.READWRITE, '')

/**
 * What a page of the Library shows while there is nothing in it yet.
 *
 * One rule for Characters, Things and Graphics: it stands beside the list,
 * where the room is, and on a phone, which shows one half at a time, in the
 * place of the list. It is the same widget in both, see {@link moveTo}.
 */
export class EmptyPage extends Gtk.Box {
  declare iconName: string
  declare title: string
  declare description: string
  declare _icon: Gtk.Image
  declare _text: Gtk.Label

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgEmptyPage',
        Template,
        InternalChildren: ['icon', 'text'],
        Properties: { 'icon-name': string('icon-name'), title: string('title'), description: string('description') },
      },
      EmptyPage,
    )
  }

  /** Stand in `list` while that has nothing and is all one sees, else in `detail`. */
  moveTo({ list, detail, isInList }: { list: Gtk.Box; detail: Gtk.Box; isInList: boolean }): void {
    // On a phone the choices below are to be seen without scrolling.
    this._icon.set_pixel_size(isInList ? 48 : 96)
    this._text.set_visible(this.description !== '')
    list.set_visible(isInList)
    reparentWidget(this, isInList ? list : detail)
  }

  /** A ready-made pack was picked here. Not for the detail to ask: that one is in no window while the list is seen alone. */
  addPack(packId: string): void {
    this.activate_action('win.add-starter-pack', GLib.Variant.new_string(packId))
  }
}

GObject.type_ensure(EmptyPage.$gtype)
