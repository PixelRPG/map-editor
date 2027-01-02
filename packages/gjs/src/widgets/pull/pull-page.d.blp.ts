// GENERATED from pull-page.blp — do not edit. ADR 0088 says what these exports mean.
// Regenerate with `gjsify blueprint types`; `scripts/check-blueprint-sidecars.mjs` holds it.

import type Adw from "gi://Adw?version=1";
import type GObject from "gi://GObject?version=2.0";
import type Gtk from "gi://Gtk?version=4.0";

/** The GtkBuilder XML this `.blp` compiles to. */
declare const xml: string;
export default xml;

/** The class `template $PixelRpgPullPage` defines. */
export declare const GTypeName: "PixelRpgPullPage";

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
  "layouts",
  "low_done_button",
  "pulled_view",
  "says_clamp",
  "how",
  "pieces_row",
  "pieces_words",
  "drawing",
  "door_mark",
  "door_words",
  "windows_row",
  "looks_row",
  "name_row",
  "stop_group",
  "header_bar",
  "page_title",
  "done_button",
];

/** The `_`-prefixed members GJS installs for them. Merge it into the class interface. */
export interface Children {
  _layouts: Adw.MultiLayoutView;
  _low_done_button: Gtk.Button;
  _pulled_view: GObject.Object;
  _says_clamp: Adw.Clamp;
  _how: Gtk.Label;
  _pieces_row: Gtk.Box;
  _pieces_words: Gtk.Label;
  _drawing: GObject.Object;
  _door_mark: Gtk.Box;
  _door_words: Gtk.Label;
  _windows_row: GObject.Object;
  _looks_row: GObject.Object;
  _name_row: Adw.EntryRow;
  _stop_group: Adw.PreferencesGroup;
  _header_bar: Adw.HeaderBar;
  _page_title: Adw.WindowTitle;
  _done_button: Gtk.Button;
}
