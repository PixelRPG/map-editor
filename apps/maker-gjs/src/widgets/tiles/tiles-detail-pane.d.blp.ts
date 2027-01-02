// GENERATED from tiles-detail-pane.blp — do not edit. ADR 0088 says what these exports mean.
// Regenerate with `gjsify blueprint types`; `scripts/check-blueprint-sidecars.mjs` holds it.

import type Adw from "gi://Adw?version=1";
import type GObject from "gi://GObject?version=2.0";
import type Gtk from "gi://Gtk?version=4.0";

/** The GtkBuilder XML this `.blp` compiles to. */
declare const xml: string;
export default xml;

/** The class `template $PixelRpgTilesDetailPane` defines. */
export declare const GTypeName: "PixelRpgTilesDetailPane";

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
  "empty_shelf",
  "tile_split",
  "side_slot",
  "inspector_box",
  "inspector",
  "piece_editor",
  "walls_toggle",
  "walls_label",
  "brush_group",
  "terrains_box",
  "terrains_row",
  "brush_hint",
  "sheet_scroller",
  "sheets_box",
  "sheet",
  "tile_sheet",
  "sheet_title",
  "sheet_close",
  "sheet_slot",
  "preview",
  "name_label",
  "subtitle_label",
  "edit_button",
];

/** The `_`-prefixed members GJS installs for them. Merge it into the class interface. */
export interface Children {
  _detail_stack: Gtk.Stack;
  _none_slot: Gtk.Box;
  _none_page: GObject.Object;
  _empty_shelf: GObject.Object;
  _tile_split: Adw.OverlaySplitView;
  _side_slot: Gtk.Box;
  _inspector_box: Gtk.Box;
  _inspector: GObject.Object;
  _piece_editor: GObject.Object;
  _walls_toggle: Gtk.ToggleButton;
  _walls_label: Gtk.Label;
  _brush_group: Adw.ToggleGroup;
  _terrains_box: Gtk.Box;
  _terrains_row: Adw.ActionRow;
  _brush_hint: Gtk.Label;
  _sheet_scroller: Gtk.ScrolledWindow;
  _sheets_box: Gtk.Box;
  _sheet: GObject.Object;
  _tile_sheet: Gtk.Revealer;
  _sheet_title: Gtk.Label;
  _sheet_close: Gtk.Button;
  _sheet_slot: Gtk.Box;
  _preview: GObject.Object;
  _name_label: Gtk.Label;
  _subtitle_label: Gtk.Label;
  _edit_button: Gtk.Button;
}
