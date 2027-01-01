// GENERATED from picture-page.blp — do not edit. ADR 0088 says what these exports mean.
// Regenerate with `gjsify blueprint types`; `scripts/check-blueprint-sidecars.mjs` holds it.

import type Adw from "gi://Adw?version=1";
import type GObject from "gi://GObject?version=2.0";
import type Gtk from "gi://Gtk?version=4.0";

/** The GtkBuilder XML this `.blp` compiles to. */
declare const xml: string;
export default xml;

/** The class `template $PixelRpgPicturePage` defines. */
export declare const GTypeName: "PixelRpgPicturePage";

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
  "layouts",
  "dock",
  "proposal_column",
  "all_colours",
  "low_title",
  "low_friend_discs",
  "low_note",
  "picture_row",
  "own_steps",
  "proposal_place",
  "proposal_card",
  "earlier_row",
  "canvas",
  "hint",
  "part_buttons",
  "earlier_button",
  "near_colours",
  "all_colours_button",
  "in_game",
  "walk_button",
  "moves_button",
  "tools",
  "pencil_button",
  "pencil_word",
  "shapes_button",
  "shapes_icon",
  "shapes_word",
  "eraser_button",
  "eraser_word",
  "fill_button",
  "fill_word",
  "pick_button",
  "pick_word",
  "select_button",
  "select_word",
  "mirror_button",
  "mirror_word",
  "header_bar",
  "page_title",
  "clear_button",
  "friend_discs",
  "done_button",
];

/** The `_`-prefixed members GJS installs for them. Merge it into the class interface. */
export interface Children {
  _layouts: Adw.MultiLayoutView;
  _dock: Gtk.Box;
  _proposal_column: Adw.Clamp;
  _all_colours: GObject.Object;
  _low_title: Gtk.Label;
  _low_friend_discs: GObject.Object;
  _low_note: Gtk.Label;
  _picture_row: GObject.Object;
  _own_steps: GObject.Object;
  _proposal_place: Adw.Bin;
  _proposal_card: GObject.Object;
  _earlier_row: GObject.Object;
  _canvas: GObject.Object;
  _hint: Gtk.Label;
  _part_buttons: GObject.Object;
  _earlier_button: Gtk.ToggleButton;
  _near_colours: GObject.Object;
  _all_colours_button: Gtk.Button;
  _in_game: GObject.Object;
  _walk_button: GObject.Object;
  _moves_button: GObject.Object;
  _tools: Gtk.Box;
  _pencil_button: Gtk.ToggleButton;
  _pencil_word: Gtk.Label;
  _shapes_button: Gtk.ToggleButton;
  _shapes_icon: Gtk.Image;
  _shapes_word: Gtk.Label;
  _eraser_button: Gtk.ToggleButton;
  _eraser_word: Gtk.Label;
  _fill_button: Gtk.ToggleButton;
  _fill_word: Gtk.Label;
  _pick_button: Gtk.ToggleButton;
  _pick_word: Gtk.Label;
  _select_button: Gtk.ToggleButton;
  _select_word: Gtk.Label;
  _mirror_button: Gtk.ToggleButton;
  _mirror_word: Gtk.Label;
  _header_bar: Adw.HeaderBar;
  _page_title: Adw.WindowTitle;
  _clear_button: Gtk.Button;
  _friend_discs: GObject.Object;
  _done_button: Gtk.Button;
}
