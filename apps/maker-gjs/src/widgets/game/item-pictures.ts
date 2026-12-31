import type Gdk from '@girs/gdk-4.0'
import Gtk from '@girs/gtk-4.0'

/** Side of the picture in an item's row, in px. */
const ICON_SIZE = 32

/**
 * The place for an item's picture. One fixed size for every row, so the names
 * line up whether the item has a sprite or only the fallback symbol. The sprite
 * draws itself nearest-neighbour at whatever size it gets.
 */
export const newItemPicture = (): Gtk.Image =>
  new Gtk.Image({
    widthRequest: ICON_SIZE,
    heightRequest: ICON_SIZE,
    valign: Gtk.Align.CENTER,
    overflow: Gtk.Overflow.HIDDEN,
  })

export function setItemPicture(picture: Gtk.Image, icon: Gdk.Paintable | null): void {
  picture.set_pixel_size(icon ? ICON_SIZE : 16)
  if (icon) picture.set_from_paintable(icon)
  else picture.set_from_icon_name('package-x-generic-symbolic')
}

/**
 * The pictures of the items on the Game page. They arrive after the page
 * itself, so a row that is there already gets its own then, and stays: whoever
 * is on it with the keyboard would lose their place.
 */
export class ItemPictures {
  private _icons: ReadonlyMap<string, Gdk.Paintable> = new Map()
  private readonly _places = new Map<string, Gtk.Image>()

  iconOf(itemId: string): Gdk.Paintable | null {
    return this._icons.get(itemId) ?? null
  }

  /** A picture for a row about `itemId`; each item has one at most. */
  placeFor(itemId: string): Gtk.Image {
    const picture = newItemPicture()
    setItemPicture(picture, this.iconOf(itemId))
    this._places.set(itemId, picture)
    return picture
  }

  set(icons: ReadonlyMap<string, Gdk.Paintable>): void {
    this._icons = icons
    for (const [itemId, picture] of this._places) setItemPicture(picture, this.iconOf(itemId))
  }

  /** The rows with a {@link placeFor} are gone. */
  letGo(): void {
    this._places.clear()
  }
}
