// GENERATED from add-animation-dialog.blp — do not edit. ADR 0088 says what these exports mean.
// Regenerate with `gjsify blueprint types`; `scripts/check-blueprint-sidecars.mjs` holds it.

import type Adw from "gi://Adw?version=1";
import type GObject from "gi://GObject?version=2.0";
import type Gtk from "gi://Gtk?version=4.0";

/** The GtkBuilder XML this `.blp` compiles to. */
declare const xml: string;
export default xml;

/** The class `template $PixelRpgAddAnimationDialog` defines. */
export declare const GTypeName: "PixelRpgAddAnimationDialog";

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
  "split",
  "edit_page",
  "name_group",
  "name_row",
  "undo_button",
  "onion_preview",
  "play_button",
  "strip_scroller",
  "strip_viewport",
  "sequence_strip",
  "empty_hint",
  "action_grid",
  "shorter_button",
  "longer_button",
  "earlier_button",
  "later_button",
  "copy_button",
  "swap_button",
  "remove_button",
  "speed_box",
  "speed_group",
  "full_group",
  "duration_row",
  "duration_adjustment",
  "same_time_row",
  "onion_row",
  "sheet_page",
  "file_button",
  "unreadable_label",
  "palette",
];

/** The `_`-prefixed members GJS installs for them. Merge it into the class interface. */
export interface Children {
  _split: Adw.NavigationSplitView;
  _edit_page: Adw.NavigationPage;
  _name_group: Adw.PreferencesGroup;
  _name_row: Adw.EntryRow;
  _undo_button: Gtk.Button;
  _onion_preview: GObject.Object;
  _play_button: Gtk.Button;
  _strip_scroller: Gtk.ScrolledWindow;
  _strip_viewport: Gtk.Viewport;
  _sequence_strip: GObject.Object;
  _empty_hint: Gtk.Label;
  _action_grid: Gtk.Grid;
  _shorter_button: Gtk.Button;
  _longer_button: Gtk.Button;
  _earlier_button: Gtk.Button;
  _later_button: Gtk.Button;
  _copy_button: Gtk.Button;
  _swap_button: Gtk.Button;
  _remove_button: Gtk.Button;
  _speed_box: Gtk.Box;
  _speed_group: Adw.ToggleGroup;
  _full_group: Adw.PreferencesGroup;
  _duration_row: Adw.SpinRow;
  _duration_adjustment: Gtk.Adjustment;
  _same_time_row: Adw.ButtonRow;
  _onion_row: Adw.SwitchRow;
  _sheet_page: Adw.NavigationPage;
  _file_button: Gtk.Button;
  _unreadable_label: Gtk.Label;
  _palette: GObject.Object;
}
