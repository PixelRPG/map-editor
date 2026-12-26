// GENERATED from piece-editor.blp — do not edit. ADR 0088 says what these exports mean.
// Regenerate with `gjsify blueprint types`; `scripts/check-blueprint-sidecars.mjs` holds it.

import type Adw from "gi://Adw?version=1";
import type GObject from "gi://GObject?version=2.0";
import type Gtk from "gi://Gtk?version=4.0";

/** The GtkBuilder XML this `.blp` compiles to. */
declare const xml: string;
export default xml;

/** The class `template $PixelRpgPieceEditor` defines. */
export declare const GTypeName: "PixelRpgPieceEditor";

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
  "title_label",
  "hint_label",
  "canvas",
  "line_label",
  "above_list",
  "above_row",
  "above_adjustment",
  "make_button",
  "apart_button",
];

/** The `_`-prefixed members GJS installs for them. Merge it into the class interface. */
export interface Children {
  _title_label: Gtk.Label;
  _hint_label: Gtk.Label;
  _canvas: GObject.Object;
  _line_label: Gtk.Label;
  _above_list: Gtk.ListBox;
  _above_row: Adw.SpinRow;
  _above_adjustment: Gtk.Adjustment;
  _make_button: Gtk.Button;
  _apart_button: Gtk.Button;
}
