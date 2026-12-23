// GENERATED from look-section.blp — do not edit. ADR 0088 says what these exports mean.
// Regenerate with `gjsify blueprint types`; `scripts/check-blueprint-sidecars.mjs` holds it.

import type Adw from "gi://Adw?version=1";
import type GObject from "gi://GObject?version=2.0";
import type Gtk from "gi://Gtk?version=4.0";

/** The GtkBuilder XML this `.blp` compiles to. */
declare const xml: string;
export default xml;

/** The class `template $PixelRpgLookSection` defines. */
export declare const GTypeName: "PixelRpgLookSection";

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
  "preview",
  "frame_toggle",
  "scene_toggle",
  "skins_group",
  "skins",
  "letters_group",
  "letters_row",
  "use_letters_row",
  "tints_group",
  "tints",
  "own_text_group",
  "default_colours_row",
  "more_row",
  "sheet_map",
  "sheet_legend",
  "save_template_row",
  "choose_picture_row",
  "corner_row",
  "edges_row",
  "edges_toggle",
  "screen_rows",
];

/** The `_`-prefixed members GJS installs for them. Merge it into the class interface. */
export interface Children {
  _preview: GObject.Object;
  _frame_toggle: Adw.ToggleGroup;
  _scene_toggle: Adw.ToggleGroup;
  _skins_group: Adw.PreferencesGroup;
  _skins: Gtk.FlowBox;
  _letters_group: Adw.PreferencesGroup;
  _letters_row: Adw.ActionRow;
  _use_letters_row: Adw.ButtonRow;
  _tints_group: Adw.PreferencesGroup;
  _tints: Gtk.FlowBox;
  _own_text_group: Adw.PreferencesGroup;
  _default_colours_row: Adw.ButtonRow;
  _more_row: Adw.ExpanderRow;
  _sheet_map: GObject.Object;
  _sheet_legend: Gtk.Label;
  _save_template_row: Adw.ButtonRow;
  _choose_picture_row: Adw.ButtonRow;
  _corner_row: Adw.SpinRow;
  _edges_row: Adw.ActionRow;
  _edges_toggle: Adw.ToggleGroup;
  _screen_rows: GObject.Object;
}
