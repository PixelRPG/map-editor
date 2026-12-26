// GENERATED from tiles-view.blp — do not edit. ADR 0088 says what these exports mean.
// Regenerate with `gjsify blueprint types`; `scripts/check-blueprint-sidecars.mjs` holds it.

import type Adw from "gi://Adw?version=1";
import type GObject from "gi://GObject?version=2.0";
import type Gtk from "gi://Gtk?version=4.0";

/** The GtkBuilder XML this `.blp` compiles to. */
declare const xml: string;
export default xml;

/** The class `template $TilesView` defines. */
export declare const GTypeName: "TilesView";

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
  "search_place",
  "none_slot",
  "sections",
  "tilesets_section",
  "sort_dropdown",
  "tilesets_gallery",
  "starter_shelf",
  "appearances_section",
  "appearances_gallery",
  "nothing_found",
  "deleted_row",
];

/** The `_`-prefixed members GJS installs for them. Merge it into the class interface. */
export interface Children {
  _search_place: Adw.Clamp;
  _none_slot: Gtk.Box;
  _sections: Gtk.Box;
  _tilesets_section: Gtk.Box;
  _sort_dropdown: Gtk.DropDown;
  _tilesets_gallery: GObject.Object;
  _starter_shelf: GObject.Object;
  _appearances_section: Gtk.Box;
  _appearances_gallery: GObject.Object;
  _nothing_found: Gtk.Label;
  _deleted_row: GObject.Object;
}
