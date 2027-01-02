// GENERATED from brush-page.blp — do not edit. ADR 0088 says what these exports mean.
// Regenerate with `gjsify blueprint types`; `scripts/check-blueprint-sidecars.mjs` holds it.

import type Adw from "gi://Adw?version=1";
import type GObject from "gi://GObject?version=2.0";
import type Gtk from "gi://Gtk?version=4.0";

/** The GtkBuilder XML this `.blp` compiles to. */
declare const xml: string;
export default xml;

/** The class `template $PixelRpgBrushPage` defines. */
export declare const GTypeName: "PixelRpgBrushPage";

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
  "rows_box",
  "layer_row",
  "layer_label",
  "layers_button",
  "mode_toggle",
  "mode_stack",
  "tiles_pane",
  "tileset_row",
  "draw_box",
  "draw_words",
  "tileset_scroller",
  "tileset_chips",
  "more_box",
  "walls_toggle",
  "walls_box",
  "terrain_row",
  "terrain_box",
  "own_ground_button",
  "own_ground_box",
  "building_line",
  "terrain_chips",
  "own_ground_chips",
  "building_row",
  "building_box",
  "pull_button",
  "sheet_hint",
  "walls_legend",
  "sheet_bar",
  "sheet_scroller",
  "sheets_box",
  "sheet",
  "starter_shelf",
  "empty_state",
  "other_sheets",
  "empty_shelf",
  "object_name",
  "object_search_place",
  "object_palette",
  "objects_not_found",
  "objects_empty",
  "zone_list",
];

/** The `_`-prefixed members GJS installs for them. Merge it into the class interface. */
export interface Children {
  _rows_box: Gtk.Box;
  _layer_row: Gtk.Box;
  _layer_label: Gtk.Label;
  _layers_button: Gtk.Button;
  _mode_toggle: Adw.ToggleGroup;
  _mode_stack: Gtk.Stack;
  _tiles_pane: Gtk.Box;
  _tileset_row: Gtk.Box;
  _draw_box: Gtk.Box;
  _draw_words: Gtk.Label;
  _tileset_scroller: Gtk.ScrolledWindow;
  _tileset_chips: Adw.ToggleGroup;
  _more_box: Gtk.Box;
  _walls_toggle: Gtk.ToggleButton;
  _walls_box: Gtk.Box;
  _terrain_row: Gtk.ScrolledWindow;
  _terrain_box: Gtk.Box;
  _own_ground_button: Gtk.Button;
  _own_ground_box: Gtk.Box;
  _building_line: Gtk.Separator;
  _terrain_chips: Adw.ToggleGroup;
  _own_ground_chips: Adw.ToggleGroup;
  _building_row: Gtk.ScrolledWindow;
  _building_box: Gtk.Box;
  _pull_button: Gtk.Button;
  _sheet_hint: Gtk.Label;
  _walls_legend: Gtk.Label;
  _sheet_bar: Gtk.Scrollbar;
  _sheet_scroller: Gtk.ScrolledWindow;
  _sheets_box: Gtk.Box;
  _sheet: GObject.Object;
  _starter_shelf: GObject.Object;
  _empty_state: Adw.StatusPage;
  _other_sheets: Gtk.Button;
  _empty_shelf: GObject.Object;
  _object_name: Gtk.Label;
  _object_search_place: Adw.Bin;
  _object_palette: GObject.Object;
  _objects_not_found: Gtk.Label;
  _objects_empty: Gtk.Label;
  _zone_list: GObject.Object;
}
