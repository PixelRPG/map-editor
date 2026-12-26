/** The widget half of `rows-let-go.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import {
  ACTION_TYPES,
  type ActionData,
  BUILT_IN_COMPONENT_SPECS,
  type ComponentData,
  defaultComponentData,
} from '@pixelrpg/engine'

import { discard } from './discard.ts'
import { countAlive, stillAlive, turn } from './live-count.probe.ts'
import { ActionListSession } from '../widgets/editor/action-list-path.model.ts'
import { ConditionEditor } from '../widgets/editor/condition-editor.ts'
import {
  addLeaf,
  CONDITION_KINDS,
  type ConditionKind,
  changeConditionKind,
  defaultLeaf,
} from '../widgets/editor/condition-model.ts'
import type { ComponentRefOptions } from '../widgets/editor/component-inspector.ts'
import { EntityComponentsEditor } from '../widgets/editor/entity-components-editor.ts'
import { EventActionListEditor } from '../widgets/editor/event-action-list-editor.ts'
import { newAction } from '../widgets/editor/event-action-model.ts'
import { lookIntoCards, lookIntoMenus } from '../widgets/editor/open-cards.probe.ts'
import { MoveStepList } from '../widgets/editor/move-step-list.ts'

export { hasDisplay } from '../widgets/editor/pixel-probe.ts'

const ROUNDS = 10

const OPTIONS: ComponentRefOptions = {
  maps: [{ value: 'house', label: 'House' }],
  flags: [{ value: 'met', label: 'Met', kind: 'yes-no' }],
  items: [{ value: 'apple', label: 'Apple' }],
  askOnMap: () => {},
  previewSound: () => {},
}

function rowsOf(list: Adw.PreferencesGroup): Adw.ExpanderRow[] {
  return (list as unknown as { _rows: Adw.ExpanderRow[] })._rows
}

/**
 * Which of `names` stay after what was made for them was thrown away. Each is made
 * twice and only the first one counts: somebody may hold the last one, and that is fine.
 */
async function stay(names: readonly string[], makeAndDiscard: (name: string) => object): Promise<string[]> {
  const refs = new Map<string, WeakRef<object>>()
  for (const name of names) {
    refs.set(name, new WeakRef(makeAndDiscard(name)))
    makeAndDiscard(name)
    await turn(1)
  }
  return stillAlive(refs)
}

/** `list` on screen, with every card opened and every menu too: what is only made then must go as well. */
function usedUp<T extends Gtk.Widget>(list: T): () => void {
  const window = new Adw.Window({ content: list, defaultWidth: 360, defaultHeight: 640 })
  window.present()
  lookIntoMenus(lookIntoCards(list))
  return () => {
    window.set_content(null)
    window.destroy()
  }
}

const listOf = (...actions: unknown[]) => ({ type: 'actions', actions }) as ComponentData
const actionOf = (type: string) => newAction(type as ActionData['type'], 'one', { hasThing: true, repeats: false })

/** The kinds of actions whose card stays after its list was drawn anew. */
export function actionCardsThatStay(): Promise<string[]> {
  Adw.init()
  const editor = new EventActionListEditor()
  editor.setRefOptions(OPTIONS)
  return stay(ACTION_TYPES, (type) => {
    editor.setData(listOf(actionOf(type), actionOf(type)))
    const close = usedUp(editor)
    const [card] = rowsOf(editor)
    editor.setData(listOf())
    close()
    return card
  })
}

/** The kinds of actions that keep the list they are in, after it was thrown away. */
export function actionListsThatStay(): Promise<string[]> {
  Adw.init()
  const box = new Gtk.Box()
  return stay(ACTION_TYPES, (type) => {
    const editor = new EventActionListEditor()
    editor.setRefOptions(OPTIONS)
    editor.setData(listOf(actionOf(type)))
    usedUp(editor)()
    box.append(editor)
    discard(box, editor)
    return editor
  })
}

/** The kinds of conditions that keep their editor, after it was thrown away. */
export function conditionsThatStay(): Promise<string[]> {
  Adw.init()
  const box = new Gtk.Box()
  return stay(CONDITION_KINDS, (kind) => {
    const editor = new ConditionEditor()
    editor.setRefOptions(OPTIONS)
    const { all } = addLeaf(changeConditionKind(defaultLeaf('flag-is'), 'all', {}), defaultLeaf('has-item')) as {
      all?: unknown
    }
    editor.setCondition(
      kind === 'all' ? { all } : changeConditionKind(defaultLeaf('flag-is'), kind as ConditionKind, {}),
    )
    box.append(editor)
    discard(box, editor)
    return editor
  })
}

/** Cards of one action that stay after only that card was drawn anew. */
export function replacedCardsAlive(): Promise<number> {
  Adw.init()
  const editor = new EventActionListEditor()
  let ms = 0
  const next = () => editor.setData(listOf({ id: 'one', type: 'wait', ms: ms++ }))
  next()
  return countAlive(ROUNDS, () => {
    const [card] = rowsOf(editor)
    lookIntoCards(editor)
    next()
    return card
  })
}

/** Steps of a walk that stay after the way was drawn anew. */
export function stepRowsAlive(): Promise<number> {
  Adw.init()
  const steps = [
    { kind: 'walk', dir: 'up', tiles: 2 },
    { kind: 'pause', ms: 500 },
  ]
  const session = new ActionListSession(true, () => {})
  session.replace([{ id: 'walk', type: 'move-route', target: 'this', steps } as unknown as ActionData])
  const list = new MoveStepList(session, [{ action: 'walk', body: 'steps' }])
  return countAlive(ROUNDS, () => {
    const [row] = rowsOf(list)
    list.refresh()
    return row
  })
}

/** What is in it to be drawn; an empty list would show nothing that could stay. */
const FILLED: Record<string, object> = {
  dialogue: { lines: ['Hello', 'Bye'] },
  shop: { stock: [{ itemId: 'apple' }, { itemId: 'bread' }] },
  'npc-route': { waypoints: [{ x: 1, y: 1 }] },
}

/** The abilities whose editor stays after another thing was shown. */
export function abilitiesThatStay(): Promise<string[]> {
  Adw.init()
  const editor = new EntityComponentsEditor()
  editor.setRegistry(BUILT_IN_COMPONENT_SPECS)
  editor.setRefOptions(OPTIONS)
  const { _box: box } = editor as unknown as { _box: Gtk.Box }
  return stay(Object.keys(BUILT_IN_COMPONENT_SPECS), (type) => {
    const data = { ...defaultComponentData(BUILT_IN_COMPONENT_SPECS[type]), ...FILLED[type] }
    editor.setEntity({ id: 'a', name: 'A', components: [data] })
    const drawn = box.get_first_child() as Gtk.Widget
    editor.setEntity({ id: 'b', name: 'B', components: [] })
    return drawn
  })
}

const ability = (type: string, data: object = {}) => ({
  ...defaultComponentData(BUILT_IN_COMPONENT_SPECS[type]),
  ...data,
})

const words = (id: string, text: string) => ({ id, type: 'show-text', text })

const MET = { type: 'flag-is', flag: 'met', equals: true }

/** Things with groups of rows that are no editor of one ability. */
const THINGS: Record<string, object> = {
  'has states': {
    components: [ability('visual')],
    states: [
      { id: 'open', when: MET, components: [] },
      { id: 'broken', components: [] },
    ],
  },
  'is there when': { components: [ability('presence', { when: MET })] },
  talks: {
    components: [
      ability('trigger'),
      ability('actions', {
        actions: [
          // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
          { id: 'if', type: 'if', condition: MET, then: [words('one', 'Hello')], otherwise: [words('two', 'Hi')] },
        ],
      }),
    ],
  },
  'is a door': { components: [ability('teleport'), ability('trigger')] },
}

/** The groups of a thing that stay after another thing was shown. */
export async function groupsThatStay(): Promise<string[]> {
  Adw.init()
  const editor = new EntityComponentsEditor()
  editor.setRegistry(BUILT_IN_COMPONENT_SPECS)
  editor.setRefOptions({ ...OPTIONS, askForLock: () => {} })
  const refs = new Map<string, WeakRef<object>>()
  for (const [name, thing] of Object.entries(THINGS)) {
    for (const isFirst of [true, false]) {
      editor.setEntity({ id: name, name, ...thing } as Parameters<typeof editor.setEntity>[0])
      const drawn = (editor as unknown as { _rendered: Gtk.Widget[] })._rendered
      if (isFirst)
        for (const group of drawn)
          refs.set(`${name}: ${group.constructor.name} ${drawn.indexOf(group)}`, new WeakRef(group))
      // It has none of these groups.
      editor.setEntity({ id: 'start', name: 'Start', components: [ability('spawn-point')] })
      await turn(1)
    }
  }
  return stillAlive(refs)
}
