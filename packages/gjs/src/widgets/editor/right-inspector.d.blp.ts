// GENERATED from right-inspector.blp — do not edit. ADR 0088 says what these exports mean.
// Regenerate with `gjsify blueprint types`; `scripts/check-blueprint-sidecars.mjs` holds it.

import type Adw from "gi://Adw?version=1";
import type Gtk from "gi://Gtk?version=4.0";

/** The GtkBuilder XML this `.blp` compiles to. */
declare const xml: string;
export default xml;

/** The class `template $PixelRpgRightInspector` defines. */
export declare const GTypeName: "PixelRpgRightInspector";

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
  "scroller",
  "stack",
  "brush_box",
  "brush_head_scrolled",
  "brush_slot",
  "layers_slot",
  "selected_slot",
  "memory_slot",
  "header",
  "tools_slot",
  "switcher",
  "brush_head",
];

/** The `_`-prefixed members GJS installs for them. Merge it into the class interface. */
export interface Children {
  _scroller: Gtk.ScrolledWindow;
  _stack: Adw.ViewStack;
  _brush_box: Gtk.Box;
  _brush_head_scrolled: Adw.Bin;
  _brush_slot: Adw.Bin;
  _layers_slot: Adw.Bin;
  _selected_slot: Adw.Bin;
  _memory_slot: Adw.Bin;
  _header: Adw.HeaderBar;
  _tools_slot: Adw.Bin;
  _switcher: Adw.InlineViewSwitcher;
  _brush_head: Adw.Bin;
}
