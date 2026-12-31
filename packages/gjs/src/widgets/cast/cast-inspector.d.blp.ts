// GENERATED from cast-inspector.blp — do not edit. ADR 0088 says what these exports mean.
// Regenerate with `gjsify blueprint types`; `scripts/check-blueprint-sidecars.mjs` holds it.

import type Adw from "gi://Adw?version=1";
import type GObject from "gi://GObject?version=2.0";

/** The GtkBuilder XML this `.blp` compiles to. */
declare const xml: string;
export default xml;

/** The class `template $PixelRpgCastInspector` defines. */
export declare const GTypeName: "PixelRpgCastInspector";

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
  "basics_group",
  "name_row",
  "player_row",
  "speed_row",
  "looks_group",
  "sheet_row",
  "own_picture_row",
  "size_row",
  "points_row",
  "edit_appearance_row",
  "sheet_group",
  "sheet_name_row",
  "duration_group",
  "selected_anim_row",
  "duration_row",
];

/** The `_`-prefixed members GJS installs for them. Merge it into the class interface. */
export interface Children {
  _basics_group: Adw.PreferencesGroup;
  _name_row: Adw.EntryRow;
  _player_row: Adw.SwitchRow;
  _speed_row: Adw.SpinRow;
  _looks_group: Adw.PreferencesGroup;
  _sheet_row: Adw.ComboRow;
  _own_picture_row: Adw.ButtonRow;
  _size_row: GObject.Object;
  _points_row: Adw.ActionRow;
  _edit_appearance_row: Adw.ActionRow;
  _sheet_group: Adw.PreferencesGroup;
  _sheet_name_row: Adw.EntryRow;
  _duration_group: Adw.PreferencesGroup;
  _selected_anim_row: Adw.ActionRow;
  _duration_row: Adw.SpinRow;
}
