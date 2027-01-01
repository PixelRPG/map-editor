/** The widget half of `text-list.probe.spec.ts`, loaded lazily so the node test bundle never sees `gi://`. */

import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'

import { TextLanguageState } from './text-language.model.ts'
import { TextList } from './text-list.ts'

function controllerOf<T extends Gtk.EventController>(widget: Gtk.Widget, is: (one: unknown) => one is T): T | null {
  const controllers = widget.observe_controllers()
  for (let at = 0; at < controllers.get_n_items(); at++) {
    const one = controllers.get_item(at)
    if (is(one)) return one
  }
  return null
}

function handleIn(widget: Gtk.Widget): Gtk.Widget | null {
  if (widget instanceof Gtk.Image && widget.iconName === 'list-drag-handle-symbolic') return widget
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
    const found = handleIn(child)
    if (found) return found
  }
  return null
}

/** The list a person builds from `lines`, and what one does with the pointer in it. */
export function listOf(...lines: string[]) {
  Adw.init()
  let edits = 0
  const texts = new TextList('Words', {
    language: new TextLanguageState(),
    offersQuestion: () => false,
    askQuestion: () => {},
    sayOtherWords: () => {},
    edited: () => void edits++,
  })
  texts.show(lines)
  const row = (at: number) => {
    const found = texts.list.get_row_at_index(at)
    if (!found) throw new Error(`There is no line ${at}`)
    return found
  }
  return {
    lines: () => texts.lines,
    edits: () => edits,
    take(at: number): void {
      const handle = handleIn(row(at))
      const source = handle && controllerOf(handle, (one): one is Gtk.DragSource => one instanceof Gtk.DragSource)
      source?.emit('prepare', 0, 0)
    },
    /** Whether the line at `at` took what was let go over it. */
    letGoOver(at: number): boolean {
      const target = controllerOf(row(at), (one): one is Gtk.DropTarget => one instanceof Gtk.DropTarget)
      const value = new GObject.Value()
      value.init(GObject.TYPE_STRING)
      value.set_string('0')
      const isTaken = Boolean(target?.emit('drop', value, 0, 0))
      const context = GLib.MainContext.default()
      for (let i = 0; i < 100 && context.iteration(false); i++);
      return isTaken
    },
  }
}
