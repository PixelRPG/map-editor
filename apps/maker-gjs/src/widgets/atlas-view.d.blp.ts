// GENERATED from atlas-view.blp — do not edit. ADR 0088 says what these exports mean.
// Regenerate with `gjsify blueprint types`; `scripts/check-blueprint-sidecars.mjs` holds it.

import type Adw from "gi://Adw?version=1";
import type GObject from "gi://GObject?version=2.0";
import type Gtk from "gi://Gtk?version=4.0";

/** The GtkBuilder XML this `.blp` compiles to. */
declare const xml: string;
export default xml;

/** The class `template $AtlasView` defines. */
export declare const GTypeName: "AtlasView";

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
  "map_sidebar",
  "shell_header",
  "canvas_bin",
  "atlas",
  "overview_frame",
  "atlas_overview",
  "page_actions",
  "new_map_button",
  "new_map_content",
  "play_fab",
  "preview_zoom",
  "selection_bar",
  "content_header",
  "view_switcher",
  "sidebar_toggle",
  "maps_button",
];

/** The `_`-prefixed members GJS installs for them. Merge it into the class interface. */
export interface Children {
  _split: Adw.OverlaySplitView;
  _map_sidebar: GObject.Object;
  _shell_header: GObject.Object;
  _canvas_bin: Adw.BreakpointBin;
  _atlas: GObject.Object;
  _overview_frame: Adw.Bin;
  _atlas_overview: GObject.Object;
  _page_actions: Gtk.Box;
  _new_map_button: Gtk.Button;
  _new_map_content: Adw.ButtonContent;
  _play_fab: GObject.Object;
  _preview_zoom: GObject.Object;
  _selection_bar: GObject.Object;
  _content_header: Adw.HeaderBar;
  _view_switcher: Adw.ViewSwitcher;
  _sidebar_toggle: Gtk.ToggleButton;
  _maps_button: Gtk.Button;
}
