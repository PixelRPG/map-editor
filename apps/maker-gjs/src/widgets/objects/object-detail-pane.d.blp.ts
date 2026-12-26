// GENERATED from object-detail-pane.blp — do not edit. ADR 0088 says what these exports mean.
// Regenerate with `gjsify blueprint types`; `scripts/check-blueprint-sidecars.mjs` holds it.

import type Adw from "gi://Adw?version=1";
import type GObject from "gi://GObject?version=2.0";
import type Gtk from "gi://Gtk?version=4.0";

/** The GtkBuilder XML this `.blp` compiles to. */
declare const xml: string;
export default xml;

/** The class `template $PixelRpgObjectDetailPane` defines. */
export declare const GTypeName: "PixelRpgObjectDetailPane";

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
  "detail_stack",
  "none_slot",
  "none_page",
  "none_templates",
  "detail_actions",
  "place_button",
  "on_maps",
  "name_row",
  "cast_row",
  "behaviour_choice",
  "level_choice",
  "editor",
];

/** The `_`-prefixed members GJS installs for them. Merge it into the class interface. */
export interface Children {
  _detail_stack: Gtk.Stack;
  _none_slot: Gtk.Box;
  _none_page: GObject.Object;
  _none_templates: Gtk.ListBox;
  _detail_actions: Gtk.Box;
  _place_button: Gtk.Button;
  _on_maps: GObject.Object;
  _name_row: Adw.EntryRow;
  _cast_row: Adw.SwitchRow;
  _behaviour_choice: GObject.Object;
  _level_choice: GObject.Object;
  _editor: GObject.Object;
}
