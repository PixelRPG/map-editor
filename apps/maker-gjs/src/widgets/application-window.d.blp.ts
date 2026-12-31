// GENERATED from application-window.blp — do not edit. ADR 0088 says what these exports mean.
// Regenerate with `gjsify blueprint types`; `scripts/check-blueprint-sidecars.mjs` holds it.

import type Adw from "gi://Adw?version=1";
import type GObject from "gi://GObject?version=2.0";
import type Gtk from "gi://Gtk?version=4.0";

/** The GtkBuilder XML this `.blp` compiles to. */
declare const xml: string;
export default xml;

/** The class `template $ApplicationWindow` defines. */
export declare const GTypeName: "ApplicationWindow";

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
  "kept_overlay",
  "toast_overlay",
  "root_stack",
  "welcome_view",
  "shell",
  "shell_stack",
  "atlas_view",
  "library_view",
  "game_view",
  "way_back_line",
  "way_back_label",
  "way_back_button",
  "view_switcher_bar",
  "guest_view",
  "scene_editor_view",
  "top_overlay",
  "connection_chip",
  "connection_label",
  "border_hint",
  "narrow",
];

/** The `_`-prefixed members GJS installs for them. Merge it into the class interface. */
export interface Children {
  _kept_overlay: Adw.ToastOverlay;
  _toast_overlay: Adw.ToastOverlay;
  _root_stack: Gtk.Stack;
  _welcome_view: GObject.Object;
  _shell: Adw.ToolbarView;
  _shell_stack: Adw.ViewStack;
  _atlas_view: GObject.Object;
  _library_view: GObject.Object;
  _game_view: GObject.Object;
  _way_back_line: Gtk.Revealer;
  _way_back_label: Gtk.Label;
  _way_back_button: Gtk.Button;
  _view_switcher_bar: Adw.ViewSwitcherBar;
  _guest_view: GObject.Object;
  _scene_editor_view: GObject.Object;
  _top_overlay: Adw.ToastOverlay;
  _connection_chip: Gtk.Box;
  _connection_label: Gtk.Label;
  _border_hint: Gtk.Revealer;
  _narrow: Adw.Breakpoint;
}
