// GENERATED from guest-view.blp — do not edit. ADR 0088 says what these exports mean.
// Regenerate with `gjsify blueprint types`; `scripts/check-blueprint-sidecars.mjs` holds it.

import type Adw from "gi://Adw?version=1";
import type Gtk from "gi://Gtk?version=4.0";

/** The GtkBuilder XML this `.blp` compiles to. */
declare const xml: string;
export default xml;

/** The class `template $GuestView` defines. */
export declare const GTypeName: "GuestView";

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
  "pages",
  "status_page",
  "progress_bar",
  "again_button",
  "leave_button",
  "overlay",
  "game_slot",
  "curtain",
  "curtain_page",
  "note_label",
  "pill",
  "stop_button",
];

/** The `_`-prefixed members GJS installs for them. Merge it into the class interface. */
export interface Children {
  _pages: Gtk.Stack;
  _status_page: Adw.StatusPage;
  _progress_bar: Gtk.ProgressBar;
  _again_button: Gtk.Button;
  _leave_button: Gtk.Button;
  _overlay: Gtk.Overlay;
  _game_slot: Adw.Bin;
  _curtain: Gtk.Box;
  _curtain_page: Adw.StatusPage;
  _note_label: Gtk.Label;
  _pill: Gtk.WindowHandle;
  _stop_button: Gtk.Button;
}
