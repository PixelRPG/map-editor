// GENERATED from preferences-dialog.blp — do not edit. ADR 0088 says what these exports mean.
// Regenerate with `gjsify blueprint types`; `scripts/check-blueprint-sidecars.mjs` holds it.

import type Adw from "gi://Adw?version=1";
import type Gtk from "gi://Gtk?version=4.0";

/** The GtkBuilder XML this `.blp` compiles to. */
declare const xml: string;
export default xml;

/** The class `template $PreferencesDialog` defines. */
export declare const GTypeName: "PreferencesDialog";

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
  "theme_row",
  "full_view_row",
  "show_grid_row",
  "volume_master_row",
  "volume_master_scale",
  "volume_master_adjustment",
  "volume_music_row",
  "volume_music_scale",
  "volume_music_adjustment",
  "volume_effects_row",
  "volume_effects_scale",
  "volume_effects_adjustment",
  "audio_muted_row",
  "sound_cue_row",
  "collab_group",
  "collab_name_row",
  "collab_colour_row",
  "collab_colour_button",
  "collab_nearby_row",
  "collab_assistant_row",
  "show_tips_row",
];

/** The `_`-prefixed members GJS installs for them. Merge it into the class interface. */
export interface Children {
  _theme_row: Adw.ComboRow;
  _full_view_row: Adw.SwitchRow;
  _show_grid_row: Adw.SwitchRow;
  _volume_master_row: Adw.PreferencesRow;
  _volume_master_scale: Gtk.Scale;
  _volume_master_adjustment: Gtk.Adjustment;
  _volume_music_row: Adw.PreferencesRow;
  _volume_music_scale: Gtk.Scale;
  _volume_music_adjustment: Gtk.Adjustment;
  _volume_effects_row: Adw.PreferencesRow;
  _volume_effects_scale: Gtk.Scale;
  _volume_effects_adjustment: Gtk.Adjustment;
  _audio_muted_row: Adw.SwitchRow;
  _sound_cue_row: Adw.SwitchRow;
  _collab_group: Adw.PreferencesGroup;
  _collab_name_row: Adw.EntryRow;
  _collab_colour_row: Adw.ActionRow;
  _collab_colour_button: Gtk.MenuButton;
  _collab_nearby_row: Adw.SwitchRow;
  _collab_assistant_row: Adw.SwitchRow;
  _show_tips_row: Adw.ButtonRow;
}
