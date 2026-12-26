// GENERATED from objects-view.blp — do not edit. ADR 0088 says what these exports mean.
// Regenerate with `gjsify blueprint types`; `scripts/check-blueprint-sidecars.mjs` holds it.

import type Adw from "gi://Adw?version=1";
import type GObject from "gi://GObject?version=2.0";
import type Gtk from "gi://Gtk?version=4.0";

/** The GtkBuilder XML this `.blp` compiles to. */
declare const xml: string;
export default xml;

/** The class `template $ObjectsView` defines. */
export declare const GTypeName: "ObjectsView";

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
  "list_stack",
  "nothing_found",
  "objects_groups",
  "items_line",
  "items_words",
  "deleted_row",
];

/** The `_`-prefixed members GJS installs for them. Merge it into the class interface. */
export interface Children {
  _search_place: Adw.Clamp;
  _none_slot: Gtk.Box;
  _list_stack: Gtk.Stack;
  _nothing_found: Gtk.Label;
  _objects_groups: Gtk.Box;
  _items_line: Gtk.Button;
  _items_words: Gtk.Label;
  _deleted_row: GObject.Object;
}
