import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import type { CharacterAnimation, CharacterDefinition } from '@pixelrpg/engine'

import { AddAnimationDialog } from './add-animation-dialog.ts'
import { chipsOf } from './sequence-strip.probe.ts'

/** GTK-only; the spec loads this lazily. */

const HERO: CharacterDefinition = { id: 'hero', name: 'Hero', kind: 'hero', spriteSetId: 'hero' }

/** What a person can do in the dialog, by the name of the control. */
export type Step =
  | 'shorter'
  | 'longer'
  | 'earlier'
  | 'later'
  | 'copy'
  | 'remove'
  | 'undo'
  | { tap: number }
  | { pick: number; as: 'add' | 'swap' }

export interface DialogRun {
  title: string
  nameShown: boolean
  canSave: boolean
  /** What Save handed out, `null` when it had nothing to say. */
  saved: CharacterAnimation | null
  /** Whether the sheet is still open after the last step. */
  sheetOpen: boolean
}

function take(dialog: AddAnimationDialog, step: Step): void {
  if (typeof step === 'string') {
    const button = {
      shorter: dialog._shorter_button,
      longer: dialog._longer_button,
      earlier: dialog._earlier_button,
      later: dialog._later_button,
      copy: dialog._copy_button,
      remove: dialog._remove_button,
      undo: dialog._undo_button,
    }[step]
    // A greyed-out button cannot be tapped, and `emit` would not know.
    if (button.get_sensitive()) button.emit('clicked')
  } else if ('tap' in step) {
    chipsOf(dialog._sequence_strip)[step.tap].emit('clicked')
  } else {
    if (step.as === 'swap') dialog._swap_button.emit('clicked')
    else dialog._sequence_strip.emit('add-requested')
    dialog._palette.emit('tile-selected', step.pick)
  }
}

/** Open the dialog on `animation`, take `steps`, press Save and tell what came of it. */
export function runDialog(
  animation: CharacterAnimation | undefined,
  steps: readonly Step[],
  { name, known = [] }: { name?: string; known?: readonly string[] } = {},
): DialogRun {
  Adw.init()
  const dialog = new AddAnimationDialog()
  dialog.setContext({ ...HERO, animations: known.map((id) => ({ id, frames: [] })) }, null, animation)
  // `map` wires the controls; the dialog needs no window for that.
  dialog.vfunc_map()
  let saved: CharacterAnimation | null = null
  dialog.connect('animation-edited', (_d: AddAnimationDialog, _id: string, result: CharacterAnimation) => {
    saved = result
  })
  dialog.connect('animation-created', (_d: AddAnimationDialog, result: CharacterAnimation) => {
    saved = result
  })
  for (const step of steps) take(dialog, step)
  if (name !== undefined) dialog._name_row.set_text(name)
  const run = {
    title: dialog.get_title(),
    nameShown: dialog._name_group.get_visible(),
    canSave: dialog._save_button.get_sensitive(),
    sheetOpen: dialog._split.get_show_content(),
  }
  dialog._save_button.emit('clicked')
  dialog.vfunc_unmap()
  return { ...run, saved }
}

/** msgid → German, straight from the catalogue (single-line entries). */
function german(): Map<string, string> {
  const [, bytes] = GLib.file_get_contents('../translations/de.po')
  const text = new TextDecoder().decode(bytes)
  return new Map([...text.matchAll(/^msgid "(.+)"\nmsgstr "(.+)"$/gm)].map((m) => [m[1], m[2]]))
}

function labelsIn(widget: Gtk.Widget): Gtk.Label[] {
  if (widget instanceof Gtk.Label) return [widget]
  const labels: Gtk.Label[] = []
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) labels.push(...labelsIn(child))
  return labels
}

/** Narrowest width of the row for the selected picture with German words on it. */
export function germanActionRow(): { width: number; words: string[]; lowest: number } {
  Adw.init()
  const dialog = new AddAnimationDialog()
  const words = german()
  const labels = labelsIn(dialog._action_grid)
  for (const label of labels) label.set_label(words.get(label.get_label()) ?? label.get_label())
  const buttons: Gtk.Widget[] = []
  for (let b = dialog._action_grid.get_first_child(); b; b = b.get_next_sibling()) buttons.push(b)
  return {
    width: dialog._action_grid.measure(Gtk.Orientation.HORIZONTAL, -1)[0],
    words: labels.map((label) => label.get_label()),
    lowest: Math.min(...buttons.map((button) => button.measure(Gtk.Orientation.VERTICAL, -1)[0])),
  }
}
