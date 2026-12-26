// GENERATED from map-sidebar.blp — do not edit. ADR 0088 says what these exports mean.
// Regenerate with `gjsify blueprint types`; `scripts/check-blueprint-sidecars.mjs` holds it.

import type Adw from "gi://Adw?version=1";
import type GObject from "gi://GObject?version=2.0";
import type Gtk from "gi://Gtk?version=4.0";

/** The GtkBuilder XML this `.blp` compiles to. */
declare const xml: string;
export default xml;

/** The class `template $PixelRpgMapSidebar` defines. */
export declare const GTypeName: "PixelRpgMapSidebar";

/**
 * Every id inside the template, in source order — what `registerClass` is given.
 *
 * A MUTABLE tuple, and the `readonly` is missing for a reason that is not ours: `@girs`
 * declares `GObject.MetaInfo['InternalChildren']` as `string[]`, so a `readonly` tuple is
 * refused at the call site with TS4104 and the consumer would have to spread it — the
 * boilerplate ADR 0088 exists to remove. The tuple still pins the exact ids and arity,
 * which is the property that matters. `status/open-todos/blueprint.md` carries the
 * upstream half.
 */
export declare const InternalChildren: [
  "head_place",
  "nothing_found",
  "map_list",
  "deleted_row",
  "details_box",
  "details_group",
  "name_row",
  "size_row",
  "tile_size_row",
  "things_row",
  "open_row",
  "doors_group",
];

/** The `_`-prefixed members GJS installs for them. Merge it into the class interface. */
export interface Children {
  _head_place: Adw.Bin;
  _nothing_found: Gtk.Label;
  _map_list: Gtk.ListBox;
  _deleted_row: GObject.Object;
  _details_box: Gtk.Box;
  _details_group: Adw.PreferencesGroup;
  _name_row: Adw.EntryRow;
  _size_row: Adw.ActionRow;
  _tile_size_row: Adw.ActionRow;
  _things_row: Adw.ActionRow;
  _open_row: Adw.ButtonRow;
  _doors_group: Adw.PreferencesGroup;
}
