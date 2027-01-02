import { N_ } from '@pixelrpg/engine'
import type Gtk from '@girs/gtk-4.0'

/**
 * Keys bound on the APPLICATION: they fire before the focused widget is
 * asked. Only chords no text field uses belong here — anything a person
 * can be typing goes to {@link WINDOW_SHORTCUTS}.
 */
export const WINDOW_ACCELS: ReadonlyArray<readonly [string, readonly string[]]> = [
  ['win.toggle-grid', ['<Primary>g']],
  ['win.toggle-transparency', ['<Primary>t']],
  // Not a bare `<Primary>w`: people reach for that to close a window,
  // and silently turning on hatching instead would be a nasty surprise.
  ['win.toggle-walls', ['<Primary><Shift>w']],
  ['win.play', ['F5']],
  ['win.toggle-sidebar', ['F9']],
  ['win.share-session', ['<Primary><Shift>s']],
  // As in every GNOME app.
  ['win.show-help-overlay', ['<Primary>question']],
  ['win.zoom-in', ['<Primary>plus']],
  ['win.zoom-out', ['<Primary>minus']],
  ['win.zoom-reset', ['<Primary>0']],
]

/**
 * Keys bound on the WINDOW, in the bubble phase, so the focused widget
 * answers first: whatever has a text cursor keeps what is typed into it,
 * popovers and dialogs keep their `Escape`, and a key nothing wanted
 * reaches the window.
 *
 * The one widget that keeps every key is the game canvas; see
 * {@link takenFromGame}. The controllers are built in
 * `widgets/window-shortcuts.ts`: this module is in the node test graph,
 * which has no gi stack, so `@girs/gtk-4.0` stays a type-only import.
 */
export const WINDOW_SHORTCUTS: ReadonlyArray<readonly [string, readonly string[]]> = [
  // One back, five gestures (REDESIGN.md § 3.4). The mouse back button
  // is not a key: it is a `Gtk.GestureClick` next to these controllers.
  ['win.back', ['Escape', '<Alt>Left']],
  // Only during a run. The game hears it itself (`isPauseTapped` in the engine);
  // this binding counts while the focus is on a button beside it.
  ['win.pause', ['p']],
  // Text fields have an undo of their own on the same chords.
  ['win.undo', ['<Primary>z']],
  ['win.redo', ['<Primary><Shift>z', '<Primary>y']],
  // The selected thing on the map, and only while the map has the keys.
  ['win.delete-placement', ['Delete', 'KP_Delete', 'BackSpace']],
  ['win.atlas-fit', ['0']],
  // Tool keys. The tool group carries verbs only at the widest rung and
  // is not shown at all at the narrowest (`STAGE_MIN_CANVAS_PX` in
  // `@pixelrpg/gjs`'s `chrome-stages.ts` owns those widths — do not
  // restate them here, they move), so a key is an expert's fastest route
  // to a verb at most sizes. Each toggle's tooltip names its key.
  ['win.set-tool::select', ['v']],
  ['win.set-tool::pencil', ['b']],
  ['win.set-tool::fill', ['g']],
  ['win.set-tool::eraser', ['e']],
  ['win.set-tool::eyedropper', ['i']],
  ['win.set-tool::object', ['o']],
  // The Zones page, with the keyboard on it.
  ['win.edit-zones::', ['z']],
  // Chords: every single letter near them is a tool.
  ['win.find', ['<Primary>f']],
  ['win.find-tiles', ['<Primary><Shift>f']],
  // The first-steps card floats over the canvas.
  ['win.first-steps', ['h']],
  // Out of the canvas to the side panel and back, past all the buttons between.
  ['win.next-pane', ['F6']],
  // Zoom, now that the readout is transient and the +/- buttons are gone.
  ['win.zoom-in', ['plus', 'equal']],
  ['win.zoom-out', ['minus']],
]

/**
 * Whether the window takes `action`'s keys before a focused game canvas
 * sees them. While editing the game has no use for any of them; in a
 * test run it gets every key except the back ones.
 */
export function takenFromGame(action: string, running: boolean): boolean {
  return !running || action === 'win.back'
}

const MAP_LETTERS: ReadonlySet<string> = new Set(['win.set-tool', 'win.edit-zones', 'win.first-steps'])

/** Whether the letter of `action` is for the map alone, where somebody has to see it. */
export function isMapLetter(action: string): boolean {
  return MAP_LETTERS.has(action)
}

/**
 * The shortcut reference, grouped the way a person looks one up — by
 * task, not by the module the action happens to live in.
 *
 * Titles live here, accelerators do NOT: a row names an action and
 * {@link acceleratorFor} reads the keys back out of the two tables above,
 * so the dialog cannot tell the user a key the window does not bind.
 * A hand-written mirror is exactly the drift `check-blp-actions.mjs`
 * exists for — the "Keyboard Shortcuts" menu item shipped greyed out in
 * every build ever made because nothing held it to a real action.
 */
export interface ShortcutSection {
  title: string
  items: ReadonlyArray<ShortcutRow>
}

/**
 * `keys` is for what no action has: the canvas answers those itself while it
 * has the focus, see `MapKeys` and `RunFocus` in `@pixelrpg/gjs`.
 * And for Back, whose two keys differ: Escape never leaves a map (`resolveBackStep`).
 */
export type ShortcutRow =
  | { readonly action: string; readonly title: string }
  | { readonly keys: string; readonly title: string }

export const SHORTCUT_SECTIONS: ReadonlyArray<ShortcutSection> = [
  {
    title: N_('Navigation'),
    items: [
      { keys: '<Alt>Left', title: N_('Back') },
      { keys: 'Escape', title: N_('Let go of a thing or a tool, or stop playing') },
      { action: 'win.find', title: N_('Find in the game') },
      { action: 'win.first-steps', title: N_('First steps') },
      { action: 'win.next-pane', title: N_('Move between map and side panel') },
      { keys: 'Menu <Shift>F10', title: N_('Open the menu of a map, a thing, a layer or a card') },
      { action: 'win.show-help-overlay', title: N_('Show these keys') },
    ],
  },
  {
    title: N_('Tools'),
    items: [
      { action: 'win.set-tool::select', title: N_('Select') },
      { action: 'win.set-tool::pencil', title: N_('Paint') },
      { action: 'win.set-tool::fill', title: N_('Fill') },
      { action: 'win.set-tool::eraser', title: N_('Erase') },
      { action: 'win.set-tool::eyedropper', title: N_('Pick') },
      { action: 'win.set-tool::object', title: N_('Place thing') },
      { action: 'win.edit-zones::', title: N_('Zones') },
      { action: 'win.find-tiles', title: N_('Find tiles') },
      { action: 'win.delete-placement', title: N_('Delete the selected thing') },
    ],
  },
  {
    title: N_('On the map'),
    items: [
      { keys: 'Tab <Shift>Tab', title: N_('Into the map and out again') },
      { keys: 'Left Right Up Down', title: N_('From tile to tile') },
      { keys: 'Return space', title: N_('Use the tool on this tile') },
      { keys: '<Shift>Left <Shift>Right', title: N_('Draw a line or a frame, or move a thing') },
    ],
  },
  {
    title: N_('Drawing a picture'),
    items: [
      { keys: 'Left Right Up Down', title: N_('From dot to dot') },
      { keys: 'Return space', title: N_('Use the tool on this dot') },
      { keys: 'B E G I', title: N_('Paint, erase, fill, pick') },
      { keys: 'U', title: N_('Take a shape, and again for the next one') },
      { keys: 'Return space', title: N_('Begin a shape, and end it') },
      { keys: '<Shift>', title: N_('Held: all sides equally long') },
      { keys: 'Escape', title: N_('Drop the shape you began') },
      { keys: 'V', title: N_('Choose a part with a frame') },
      { keys: 'Left Right Up Down', title: N_('Move the part you chose') },
      { keys: '<Control>D', title: N_('Once more: a copy of the part') },
      { keys: 'Delete', title: N_('Clear the part you chose') },
      { keys: 'Escape', title: N_('Put the part down') },
      { keys: 'M', title: N_('Draw on both sides at once, or mirror the part') },
      { keys: '1...5', title: N_('Take a shade of this colour') },
      { keys: 'comma period', title: N_('A shade darker or lighter') },
      { keys: 'X', title: N_('Back to the colour before') },
      { keys: 'Page_Up Page_Down', title: N_('To the next picture and back') },
    ],
  },
  {
    title: N_('In the World'),
    items: [
      { keys: 'Left Right Up Down', title: N_('From map to map') },
      { keys: '<Shift>Left <Shift>Right', title: N_('Move the map') },
    ],
  },
  {
    title: N_('In lists and pictures'),
    items: [
      { keys: '<Alt>Up <Alt>Down', title: N_('Move a layer up or down') },
      { keys: '<Alt>Left <Alt>Right', title: N_('Move a card or a picture of an animation') },
      { keys: '<Shift>Left <Shift>Right', title: N_('Mark several tiles') },
      { keys: '<Shift>F10', title: N_('Take just one tile of a larger picture') },
    ],
  },
  {
    title: N_('Texts of a language'),
    items: [
      { keys: 'Return', title: N_('To the next text') },
      { keys: '<Primary>Return', title: N_('These words stay as they are, on to the next text') },
    ],
  },
  {
    title: N_('History'),
    items: [
      { action: 'win.undo', title: N_('Undo') },
      { action: 'win.redo', title: N_('Redo') },
    ],
  },
  {
    title: N_('View'),
    items: [
      { action: 'win.toggle-grid', title: N_('Show grid') },
      { action: 'win.toggle-transparency', title: N_('Dim other layers') },
      { action: 'win.toggle-walls', title: N_('Show walls') },
      { action: 'win.toggle-sidebar', title: N_('Show or hide the side panel') },
    ],
  },
  {
    title: N_('Zoom'),
    items: [
      { action: 'win.zoom-in', title: N_('Zoom in') },
      { action: 'win.zoom-out', title: N_('Zoom out') },
      { action: 'win.zoom-reset', title: N_('Reset zoom') },
      { action: 'win.atlas-fit', title: N_('See all maps, or all of a tileset') },
    ],
  },
  {
    title: N_('Play'),
    items: [
      { action: 'win.play', title: N_('Play or stop') },
      { action: 'win.pause', title: N_('Pause a run or go on') },
      { keys: 'Tab <Shift>Tab', title: N_('Out of the game to the buttons') },
      { action: 'win.share-session', title: N_('Together — share this project') },
    ],
  },
]

/** The reference for a game that is or is not for several, which has another name for building it with a friend. */
export function shortcutSections(isForSeveral: boolean): ReadonlyArray<ShortcutSection> {
  if (!isForSeveral) return SHORTCUT_SECTIONS
  return SHORTCUT_SECTIONS.map(({ title, items }) => ({
    title,
    items: items.map((row) =>
      'action' in row && row.action === 'win.share-session'
        ? { ...row, title: N_('Make together — share this project') }
        : row,
    ),
  }))
}

/**
 * The first accelerator bound to `action`, or `null` when it has none.
 * Searches both tables, the window's first: it holds the plain key where
 * an action has a plain one and a chord.
 */
export function acceleratorFor(action: string): string | null {
  const row = WINDOW_SHORTCUTS.find(([name]) => name === action) ?? WINDOW_ACCELS.find(([name]) => name === action)
  return row?.[1][0] ?? null
}

/** The keys a row of the reference shows; `null` when its action has none. */
export function keysOf(row: ShortcutRow): string | null {
  return 'keys' in row ? row.keys : acceleratorFor(row.action)
}

/** Bind {@link WINDOW_ACCELS}; a no-op before the window has an application. */
export function installWindowAccels(app: Gtk.Application | null): void {
  if (!app) return
  for (const [action, accels] of WINDOW_ACCELS) app.set_accels_for_action(action, [...accels])
}
