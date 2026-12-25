// GENERATED from sprite-set-import-dialog.blp — do not edit. ADR 0088 says what these exports mean.
// Regenerate with `gjsify blueprint types`; `scripts/check-blueprint-sidecars.mjs` holds it.

import type Adw from "gi://Adw?version=1";
import type GObject from "gi://GObject?version=2.0";
import type Gtk from "gi://Gtk?version=4.0";

/** The GtkBuilder XML this `.blp` compiles to. */
declare const xml: string;
export default xml;

/** The class `template $PixelRpgSpriteSetImportDialog` defines. */
export declare const GTypeName: "PixelRpgSpriteSetImportDialog";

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
  "split_box",
  "picture_column",
  "first_choose_button",
  "unreadable_label",
  "sheet_view",
  "summary_label",
  "doubt_label",
  "walk_box",
  "walk_row",
  "turn_button",
  "others_box",
  "others_row",
  "settings_column",
  "name_row",
  "file_row",
  "choose_button",
  "more_row",
  "paper_row",
  "size_row",
  "hand_row",
  "width_row",
  "height_row",
  "spacing_row",
  "margin_row",
  "collision_group",
  "collision_preview",
  "collision_row",
  "collider_x_row",
  "collider_y_row",
  "collider_w_row",
  "collider_h_row",
  "header_bar",
  "cancel_button",
  "import_button",
];

/** The `_`-prefixed members GJS installs for them. Merge it into the class interface. */
export interface Children {
  _split_box: Gtk.Box;
  _picture_column: Gtk.Box;
  _first_choose_button: Gtk.Button;
  _unreadable_label: Gtk.Label;
  _sheet_view: GObject.Object;
  _summary_label: Gtk.Label;
  _doubt_label: Gtk.Label;
  _walk_box: Gtk.Box;
  _walk_row: Gtk.Box;
  _turn_button: Gtk.Button;
  _others_box: Gtk.Box;
  _others_row: Gtk.Box;
  _settings_column: Gtk.Box;
  _name_row: Adw.EntryRow;
  _file_row: Adw.ActionRow;
  _choose_button: Gtk.Button;
  _more_row: Adw.ButtonRow;
  _paper_row: GObject.Object;
  _size_row: GObject.Object;
  _hand_row: Adw.ExpanderRow;
  _width_row: Adw.SpinRow;
  _height_row: Adw.SpinRow;
  _spacing_row: Adw.SpinRow;
  _margin_row: Adw.SpinRow;
  _collision_group: Adw.PreferencesGroup;
  _collision_preview: GObject.Object;
  _collision_row: Adw.SwitchRow;
  _collider_x_row: Adw.SpinRow;
  _collider_y_row: Adw.SpinRow;
  _collider_w_row: Adw.SpinRow;
  _collider_h_row: Adw.SpinRow;
  _header_bar: Adw.HeaderBar;
  _cancel_button: Gtk.Button;
  _import_button: Gtk.Button;
}
