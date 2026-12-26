/** The widget half of `thing-keeps-all.probe.spec.ts`, loaded lazily so the node test bundle never sees `gi://`. */

import Adw from '@girs/adw-1'
import { BUILT_IN_COMPONENT_SPECS, type ComponentData, type EntityDefinition } from '@pixelrpg/engine'

import { EntityComponentsEditor } from './entity-components-editor.ts'

type Sending = { emit(signal: 'data-changed', json: string): void }

/** `thing` in the editor of the Library, and what the editor hands back for an edit of each of its abilities. */
export function editEachAbility(thing: EntityDefinition): Map<string, EntityDefinition> {
  Adw.init()
  const editor = new EntityComponentsEditor()
  editor.setRegistry({ ...BUILT_IN_COMPONENT_SPECS })
  let sent: EntityDefinition | null = null
  editor.connect('entity-changed', (_e, json) => {
    sent = JSON.parse(json) as EntityDefinition
  })
  const editors = (editor as unknown as { _editors: Map<number, Sending> })._editors
  const stored = new Map<string, EntityDefinition>()
  for (const [index, component] of thing.components.entries()) {
    editor.setEntity(thing)
    editors.get(index)?.emit('data-changed', JSON.stringify({ ...component, touched: true } as ComponentData))
    if (sent) stored.set(component.type, sent)
    sent = null
  }
  return stored
}

/** What the action list of `component` hands back when a step is added to it. */
export function addStep(component: ComponentData): ComponentData | null {
  Adw.init()
  const editor = new EntityComponentsEditor()
  editor.setRegistry({ ...BUILT_IN_COMPONENT_SPECS })
  editor.setEntity({ id: 'post', name: 'Post', components: [component] })
  let sent: EntityDefinition | null = null
  editor.connect('entity-changed', (_e, json) => {
    sent = JSON.parse(json) as EntityDefinition
  })
  type List = { _ctx: { session: { root: unknown[]; changed(origin: unknown, structural: boolean): void } } }
  const [list] = (editor as unknown as { _editors: Map<number, List> })._editors.values()
  const { session } = list._ctx
  session.root.push({ id: 'stop-1', type: 'stop' })
  session.changed({ refresh: () => undefined }, false)
  return (sent as EntityDefinition | null)?.components[0] ?? null
}
