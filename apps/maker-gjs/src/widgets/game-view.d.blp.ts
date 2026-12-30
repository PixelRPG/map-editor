// GENERATED from game-view.blp — do not edit. ADR 0088 says what these exports mean.
// Regenerate with `gjsify blueprint types`; `scripts/check-blueprint-sidecars.mjs` holds it.

import type Adw from "gi://Adw?version=1";
import type GObject from "gi://GObject?version=2.0";
import type Gtk from "gi://Gtk?version=4.0";

/** The GtkBuilder XML this `.blp` compiles to. */
declare const xml: string;
export default xml;

/** The class `template $PixelRpgGameView` defines. */
export declare const GTypeName: "PixelRpgGameView";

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
  "section_list",
  "shell_header",
  "content_page",
  "section_stack",
  "cover",
  "name_row",
  "play_button",
  "play_as_several_button",
  "play_as_several_content",
  "share_button",
  "share_content",
  "start_group",
  "start_map_row",
  "hero_row",
  "player_2_row",
  "player_3_row",
  "player_4_row",
  "title_row",
  "game_rules",
  "always_on",
  "built_in_row",
  "languages_group",
  "add_language_row",
  "test_group",
  "test_language_row",
  "look_section",
  "tasks_page",
  "items_list",
  "items_empty",
  "add_item_list",
  "add_item_row",
  "deleted_items_row",
  "sounds_page",
  "flags_list",
  "flags_empty",
  "deleted_flags_row",
  "routines_list",
  "routines_empty",
  "add_routine_row",
  "deleted_routines_row",
  "checkup_list",
  "checkup_clear",
  "left_group",
  "left_list",
  "about_name_row",
  "author_row",
  "description_row",
  "version_row",
  "tilesize_row",
  "folder_row",
  "player_options_row",
  "credits_group",
  "add_credit_row",
  "content_header",
];

/** The `_`-prefixed members GJS installs for them. Merge it into the class interface. */
export interface Children {
  _split: Adw.NavigationSplitView;
  _section_list: Gtk.ListBox;
  _shell_header: GObject.Object;
  _content_page: Adw.NavigationPage;
  _section_stack: Gtk.Stack;
  _cover: Adw.Bin;
  _name_row: Adw.EntryRow;
  _play_button: Gtk.Button;
  _play_as_several_button: Gtk.Button;
  _play_as_several_content: Adw.ButtonContent;
  _share_button: Gtk.Button;
  _share_content: Adw.ButtonContent;
  _start_group: Adw.PreferencesGroup;
  _start_map_row: Adw.ActionRow;
  _hero_row: Adw.ActionRow;
  _player_2_row: Adw.ActionRow;
  _player_3_row: Adw.ActionRow;
  _player_4_row: Adw.ActionRow;
  _title_row: Adw.SwitchRow;
  _game_rules: Adw.PreferencesGroup;
  _always_on: Adw.PreferencesGroup;
  _built_in_row: Adw.ExpanderRow;
  _languages_group: Adw.PreferencesGroup;
  _add_language_row: Adw.ButtonRow;
  _test_group: Adw.PreferencesGroup;
  _test_language_row: Adw.ComboRow;
  _look_section: GObject.Object;
  _tasks_page: GObject.Object;
  _items_list: Gtk.ListBox;
  _items_empty: Adw.StatusPage;
  _add_item_list: Gtk.ListBox;
  _add_item_row: Adw.ButtonRow;
  _deleted_items_row: GObject.Object;
  _sounds_page: GObject.Object;
  _flags_list: Gtk.ListBox;
  _flags_empty: Adw.StatusPage;
  _deleted_flags_row: GObject.Object;
  _routines_list: Gtk.ListBox;
  _routines_empty: Adw.StatusPage;
  _add_routine_row: Adw.ButtonRow;
  _deleted_routines_row: GObject.Object;
  _checkup_list: Gtk.ListBox;
  _checkup_clear: Adw.StatusPage;
  _left_group: Adw.PreferencesGroup;
  _left_list: Gtk.ListBox;
  _about_name_row: Adw.ActionRow;
  _author_row: Adw.EntryRow;
  _description_row: Adw.EntryRow;
  _version_row: Adw.EntryRow;
  _tilesize_row: Adw.SpinRow;
  _folder_row: Adw.ActionRow;
  _player_options_row: Adw.ActionRow;
  _credits_group: Adw.PreferencesGroup;
  _add_credit_row: Adw.ButtonRow;
  _content_header: Adw.HeaderBar;
}
