/** The widget half of `trigger-when.probe.spec.ts`, loaded lazily so the node test bundle never sees `gi://`. */

import Adw from '@girs/adw-1'
import type Gtk from '@girs/gtk-4.0'
import { BUILT_IN_COMPONENT_SPECS, type ComponentData } from '@pixelrpg/engine'

import { EntityComponentsEditor } from './entity-components-editor.ts'
import { EventActionListEditor } from './event-action-list-editor.ts'

function find(widget: Gtk.Widget, match: (w: Gtk.Widget) => boolean): Gtk.Widget | null {
  if (match(widget)) return widget
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
    const hit = find(child, match)
    if (hit) return hit
  }
  return null
}

/** The "When…" row of a thing with the components `types`, in a project with or without fighting. */
export function openWhen(on: string, types: readonly string[], options: { fighting?: boolean; once?: boolean } = {}) {
  Adw.init()
  const { hostile: _off, ...peaceful } = BUILT_IN_COMPONENT_SPECS
  const editor = new EntityComponentsEditor()
  editor.setRegistry(options.fighting === false ? peaceful : { ...BUILT_IN_COMPONENT_SPECS })
  const components: ComponentData[] = [
    ...types.map((type) => ({ type })),
    { type: 'trigger', on, ...(options.once && { once: true }) },
  ]
  const thing = (parts: ComponentData[]) => ({ id: 'slime', name: 'Slime', components: parts })
  editor.setEntity(thing(components))
  let stored: ComponentData | undefined
  editor.connect('entity-changed', (_e, json) => {
    stored = (JSON.parse(json).components as ComponentData[]).find(({ type }) => type === 'trigger')
  })
  const row = () => find(editor, (w) => w instanceof Adw.ComboRow && w.title === 'When…') as Adw.ComboRow
  const words = () => {
    const model = row().model as Gtk.StringList
    return Array.from({ length: model.get_n_items() }, (_unused, i) => model.get_string(i) ?? '')
  }
  return {
    words,
    shown: () => words()[row().selected],
    /** What a person reads on the closed row. */
    said: () => row().subtitle,
    choose: (word: string) => row().set_selected(words().indexOf(word)),
    refill: (next: string) => editor.setEntity(thing([...components.slice(0, -1), { type: 'trigger', on: next }])),
    has: (title: string) =>
      find(editor, (w) => w instanceof Adw.PreferencesRow && w.title === title && w.visible) !== null,
    stored: () => stored,
    /** What stands under the title of the action list. */
    aboutActions: () => {
      const list = find(editor, (w) => w instanceof EventActionListEditor) as EventActionListEditor
      return list.get_description() ?? ''
    },
  }
}
