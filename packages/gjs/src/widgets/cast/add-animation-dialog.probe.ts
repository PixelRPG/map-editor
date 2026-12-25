import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import { type CharacterAnimation, type CharacterDefinition, pngSize, type SpriteSetData } from '@pixelrpg/engine'

import { GdkSpriteSetResource } from '../../sprite/resource/GdkSpriteSetResource.ts'
import { textureOf } from './drawing-picture.ts'
import type { SheetPicture } from './sheet-profile.ts'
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
  /** What the dialog handed out when it closed, `null` when it had nothing to say. */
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

/** Open the dialog on `animation`, take `steps`, close it and tell what came of it. */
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
    sheetOpen: dialog._split.get_show_content(),
  }
  dialog.vfunc_unmap()
  // It was never presented, so `close()` would do nothing.
  dialog.emit('closed')
  return { ...run, saved }
}

function block(width: number, height: number): SheetPicture {
  return { data: new Uint8Array(width * height * 4).fill(90), width, height }
}

/** Take a drawing from a file into a walk of one picture, take `steps` and close: the walk, and the pictures that go with it. */
export function takeDrawing(steps: readonly Step[]) {
  Adw.init()
  const data = {
    id: 'hero',
    name: 'Hero',
    spriteWidth: 40,
    spriteHeight: 60,
    columns: 1,
    rows: 1,
    sprites: [{ id: 0, col: 0, row: 0 }],
  } as unknown as SpriteSetData
  const folder = GLib.Dir.make_tmp('drawing-XXXXXX')
  const path = `${folder}/Step.png`
  textureOf(block(300, 400)).save_to_png(path)
  const dialog = new AddAnimationDialog()
  const sheet = GdkSpriteSetResource.fromTexture(data, textureOf(block(40, 60)))
  dialog.setContext(HERO, sheet, { id: 'walk-down', frames: [{ spriteId: 0, duration: 200 }] })
  dialog.vfunc_map()
  let edited: { frames: number[]; pictures: { id: number; size: number[] }[] } | null = null
  dialog.connect('animation-edited', (_d, _id, { frames }, pictures) => {
    const sized = pictures.map(({ id, png }) => {
      const { width = 0, height = 0 } = pngSize(png) ?? {}
      return { id, size: [width, height] }
    })
    edited = { frames: frames.map(({ spriteId }) => spriteId), pictures: sized }
  })
  dialog._sequence_strip.emit('add-requested')
  dialog.takeFiles([path])
  for (const step of steps) take(dialog, step)
  dialog.vfunc_unmap()
  dialog.emit('closed')
  GLib.unlink(path)
  GLib.rmdir(folder)
  return edited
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
