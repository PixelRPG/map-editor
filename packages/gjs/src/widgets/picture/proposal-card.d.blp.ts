// GENERATED from proposal-card.blp — do not edit. ADR 0088 says what these exports mean.
// Regenerate with `gjsify blueprint types`; `scripts/check-blueprint-sidecars.mjs` holds it.

import type Gtk from "gi://Gtk?version=4.0";

/** The GtkBuilder XML this `.blp` compiles to. */
declare const xml: string;
export default xml;

/** The class `template $PixelRpgProposalCard` defines. */
export declare const GTypeName: "PixelRpgProposalCard";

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
  "question",
  "picture_button",
  "heading",
  "no_button",
  "why",
  "scope",
  "take_button",
  "different_button",
  "no_line",
  "again_button",
];

/** The `_`-prefixed members GJS installs for them. Merge it into the class interface. */
export interface Children {
  _question: Gtk.Box;
  _picture_button: Gtk.ToggleButton;
  _heading: Gtk.Label;
  _no_button: Gtk.Button;
  _why: Gtk.Label;
  _scope: Gtk.Label;
  _take_button: Gtk.Button;
  _different_button: Gtk.Button;
  _no_line: Gtk.Box;
  _again_button: Gtk.Button;
}
