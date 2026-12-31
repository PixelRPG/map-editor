/** The widget half of `component-rows.probe.spec.ts`, loaded lazily so the node test bundle never sees `gi://`. */

import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { BUILT_IN_COMPONENT_SPECS, type ComponentData, type ComponentSpec } from '@pixelrpg/engine'

import { ComponentInspector } from './component-inspector.ts'
import { EntityComponentsEditor } from './entity-components-editor.ts'
import { pumpUntil } from './pixel-probe.ts'
import { PresenceGroup } from './presence-group.ts'

/** The longest German words these rows hold. */
const GERMAN: Record<string, string> = {
  'Stays put': 'Bleibt stehen',
  'Walks its round': 'Läuft seine Runde',
  'Chases the hero': 'Jagt deine Spielfigur',
  'Follows the hero': 'Folgt deiner Spielfigur',
  Behaviour: 'Verhalten',
  'Initial facing': 'Blickrichtung am Anfang',
  'Looks at whoever comes near': 'Schaut an, wer in die Nähe kommt',
}

function german(spec: ComponentSpec): ComponentSpec {
  return {
    ...spec,
    fields: spec.fields.map((field) => ({
      ...field,
      label: GERMAN[field.label] ?? field.label,
      options: field.options?.map((option) => ({ ...option, label: GERMAN[option.label] ?? option.label })),
    })),
  }
}

function labels(widget: Gtk.Widget, out: Gtk.Label[]): Gtk.Label[] {
  if (widget instanceof Gtk.Label && widget.get_mapped()) out.push(widget)
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) labels(child, out)
  return out
}

/** One component's rows at `width`: the words that are cut, and everything that is read. */
export function readRows(type: string, width: number): { cut: string[]; words: string[] } {
  Adw.init()
  const inspector = new ComponentInspector()
  inspector.setSpec(german(BUILT_IN_COMPONENT_SPECS[type]))
  inspector.setData({ type, behaviour: 'chase', behavior: 'follow' })
  const window = new Gtk.Window({ default_width: width, default_height: 900, decorated: false })
  window.set_child(inspector)
  window.present()
  pumpUntil(() => inspector.get_width() > 0, 'component rows')
  const read = labels(inspector, [])
  const result = {
    cut: read.filter((label) => label.get_layout().is_ellipsized()).map((label) => label.get_label()),
    words: read.map((label) => label.get_label()),
  }
  window.destroy()
  return result
}

/** The titles of the action rows of a person called `name` who comes along. */
export function friendTitles(name: string): string[] {
  Adw.init()
  const editor = new EntityComponentsEditor()
  editor.setRegistry({ ...BUILT_IN_COMPONENT_SPECS })
  const actions = [{ id: 'join', type: 'friend-join', target: 'this' }]
  editor.setEntity({ id: 'p', name, components: [{ type: 'actions', actions } as ComponentData] })
  const titles: string[] = []
  const walk = (widget: Gtk.Widget) => {
    if (widget instanceof Adw.ExpanderRow) titles.push(widget.title)
    for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) walk(child)
  }
  walk(editor)
  return titles
}

/** Makes a person who talks an enemy through the editor, and an ordinary person again: what each step hands over. */
export function enemyAndBack(): { steps: string[][]; note: string | null; after: string | null } {
  Adw.init()
  const editor = new EntityComponentsEditor()
  editor.setRegistry({ ...BUILT_IN_COMPONENT_SPECS })
  const steps: string[][] = []
  editor.connect('entity-changed', (_editor, json) => {
    steps.push((JSON.parse(json) as { components: ComponentData[] }).components.map(({ type }) => type))
  })
  editor.setEntity({ id: 'p', name: 'Anna', components: [{ type: 'dialogue', text: 'Hello' } as ComponentData] })
  const said = () => {
    let found: string | null = null
    const walk = (widget: Gtk.Widget) => {
      if (widget instanceof ComponentInspector && widget.componentType === 'dialogue') found = widget.description
      for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) walk(child)
    }
    walk(editor)
    return found
  }
  editor['_addComponent'](BUILT_IN_COMPONENT_SPECS.hostile)
  const note = said()
  editor['_removeComponent'](steps[0].indexOf('hostile'))
  return { steps, note, after: said() }
}

/** The row about what an enemy leaves behind: before a tap, after it, once an item is chosen; and the steps a tap made. */
export function lootOfAnEnemy(components: ComponentData[]) {
  Adw.init()
  const editor = new EntityComponentsEditor()
  editor.setRegistry({ ...BUILT_IN_COMPONENT_SPECS })
  editor.setRefOptions({ items: [{ value: 'gem', label: 'Gem' }] })
  let last: ComponentData[] = components
  editor.connect('entity-changed', (_editor, json) => {
    last = (JSON.parse(json) as { components: ComponentData[] }).components
  })
  const row = (): Adw.ActionRow | null => {
    const find = (widget: Gtk.Widget): Adw.ActionRow | null => {
      if (widget instanceof Adw.ActionRow && widget.title === 'What it leaves behind') return widget
      for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
        const found = child.get_visible() ? find(child) : null
        if (found) return found
      }
      return null
    }
    return find(editor)
  }
  const show = () => editor.setEntity({ id: 'p', name: 'Wolf', components: last })
  show()
  const said = [row()?.subtitle ?? null]
  row()?.emit('activated')
  const made = last.filter(({ type }) => type === 'trigger' || type === 'actions')
  said.push(row()?.subtitle ?? null)
  const list = last.find(({ type }) => type === 'actions') as { actions?: { itemId?: string }[] } | undefined
  if (list?.actions?.[0]) list.actions[0].itemId = 'gem'
  show()
  said.push(row()?.subtitle ?? null)
  return { said, on: made.find(({ type }) => type === 'trigger')?.on, steps: list?.actions?.length ?? 0 }
}

/** What stands above the words and the pace of a person in the Library that has its own on maps, and once it has none any more. */
export function noteOfOwnOnMaps(): (string | null)[] {
  Adw.init()
  const editor = new EntityComponentsEditor()
  editor.setRegistry({ ...BUILT_IN_COMPONENT_SPECS })
  editor.setOwnOnMaps(new Map(['dialogue', 'movement'].map((type) => [type, ['Meadow', 'Cats & <Dogs>']])))
  const components = [{ type: 'dialogue', lines: [''] }, { type: 'trigger', on: 'action-button' }, { type: 'movement' }]
  editor.setEntity({ id: 'p', name: 'Anna', components })
  const notes = () => [...editor['_editors'].values()].map((one) => one.description || null)
  const before = notes()
  editor.setOwnOnMaps(new Map())
  return [...before, ...notes()]
}

/** What stands above the words of a person: while there are none, once one is stored, and with words from the start. */
export function noteOfWords(): (string | null)[] {
  Adw.init()
  const parts = (...lines: string[]): ComponentData[] => [
    { type: 'dialogue', lines },
    { type: 'trigger', on: 'action-button' },
  ]
  const noteOf = (editor: EntityComponentsEditor) => {
    const words = [...editor['_editors'].values()].find(
      (one): one is ComponentInspector => one instanceof ComponentInspector && one.componentType === 'dialogue',
    )
    return { words, said: words?.description || null }
  }
  const editor = new EntityComponentsEditor()
  editor.setRegistry({ ...BUILT_IN_COMPONENT_SPECS })
  editor.setEntity({ id: 'p', name: 'Anna', components: parts('') })
  const { words, said } = noteOf(editor)
  words?.emit('data-changed', JSON.stringify({ type: 'dialogue', lines: ['Hello'] }))
  const after = noteOf(editor).said
  editor.setEntity({ id: 'q', name: 'Bob', components: parts('Hi') })
  return [said, after, noteOf(editor).said]
}

/** The titles of the rows of a person with hearts, before and after they became an enemy. */
export function rowsOfAnEnemy(): { before: string[]; after: string[] } {
  Adw.init()
  const editor = new EntityComponentsEditor()
  editor.setRegistry({ ...BUILT_IN_COMPONENT_SPECS })
  editor.setEntity({
    id: 'p',
    name: 'Anna',
    components: [{ type: 'stats', maxHp: 3, hp: 3, attack: 1 } as ComponentData],
  })
  const titles = () => {
    const found: string[] = []
    const walk = (widget: Gtk.Widget) => {
      if (widget instanceof Adw.PreferencesRow) found.push(widget.title)
      for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) walk(child)
    }
    walk(editor)
    return found
  }
  const before = titles()
  editor['_addComponent'](BUILT_IN_COMPONENT_SPECS.hostile)
  return { before, after: titles() }
}

/** Every step an editor hands over, as the types of the components. */
function stepsOf(editor: EntityComponentsEditor): string[][] {
  const steps: string[][] = []
  editor.connect('entity-changed', (_editor, json) => {
    steps.push((JSON.parse(json) as { components: ComponentData[] }).components.map(({ type }) => type))
  })
  return steps
}

/** Add "Dialogue" to a figure that is only a picture: the steps, and what stands above the words. */
export function giveWords(isHero: boolean): { steps: string[][]; note: string | null } {
  Adw.init()
  const editor = new EntityComponentsEditor()
  editor.setRegistry({ ...BUILT_IN_COMPONENT_SPECS })
  editor.setIsHero(isHero)
  editor.setEntity({ id: 'p', name: 'Rex', components: [{ type: 'visual', spriteSetId: 's', spriteId: 0 }] })
  const steps = stepsOf(editor)
  editor['_addComponent'](BUILT_IN_COMPONENT_SPECS.dialogue)
  return { steps, note: editor['_editors'].get(1)?.description || null }
}

/** Press "Fix" on somebody with words and no trigger; `null` when it is not offered. */
export function mendWords(isHero: boolean): string[][] | null {
  Adw.init()
  const editor = new EntityComponentsEditor()
  editor.setRegistry({ ...BUILT_IN_COMPONENT_SPECS })
  editor.setIsHero(isHero)
  editor.setEntity({ id: 'p', name: 'Rex', components: [{ type: 'dialogue', lines: ['Woof!'] }] })
  const steps = stepsOf(editor)
  let fix: Gtk.Button | null = null
  const walk = (widget: Gtk.Widget) => {
    if (widget instanceof Gtk.Button && widget.label === 'Fix') fix = widget
    for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) walk(child)
  }
  walk(editor)
  ;(fix as Gtk.Button | null)?.emit('clicked')
  return fix ? steps : null
}

const OPEN = { type: 'flag-is', flag: 'open' }
const FLAGS = [{ value: 'open', label: 'Gate open', kind: 'yes-no' as const }]

function presenceOf(editor: EntityComponentsEditor): PresenceGroup | null {
  let found: PresenceGroup | null = null
  const walk = (widget: Gtk.Widget) => {
    if (widget instanceof PresenceGroup) found = widget
    for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) walk(child)
  }
  walk(editor)
  return found
}

function thing(components: ComponentData[], isHero = false): EntityComponentsEditor {
  Adw.init()
  const editor = new EntityComponentsEditor()
  editor.setRegistry({ ...BUILT_IN_COMPONENT_SPECS })
  editor.setIsHero(isHero)
  editor.setRefOptions({ flags: FLAGS })
  editor.setEntity({ id: 'owl', name: 'Owl', components })
  return editor
}

const WORDS: ComponentData = { type: 'dialogue', lines: ['Hoo'] }

/** What the row "Only there when …" says of a thing; `null` where it has none. */
export function presenceWords(components: ComponentData[], isHero = false): string | null {
  return presenceOf(thing([WORDS, ...components], isHero))?.['_row'].subtitle ?? null
}

/** Ask for something in that row, then for nothing: what is handed over each time, and whether the row stays. */
export function changePresence(fromLibrary: boolean): { stored: unknown[]; staysTheSame: boolean } {
  const editor = thing(fromLibrary ? [WORDS, { type: 'presence', when: OPEN }] : [WORDS])
  if (fromLibrary) editor.setNonRemovableTypes(['dialogue', 'presence'])
  const stored: unknown[] = []
  editor.connect('entity-changed', (_editor, json) => {
    const { components } = JSON.parse(json) as { components: ComponentData[] }
    stored.push(components.find(({ type }) => type === 'presence') ?? null)
  })
  const row = presenceOf(editor)
  row?.['_change'](OPEN as never)
  row?.['_change'](undefined)
  return { stored, staysTheSame: presenceOf(editor) === row }
}

/** What "Add an ability" offers. */
export const offeredAbilities = (): string[] =>
  thing([WORDS])
    ['_addableGroups']()
    .flatMap(({ specs }) => specs.map(({ type }) => type))

/** The time between two attacks of an enemy that has `stored` milliseconds: its row, and the data after a look at it and after `typed` seconds. */
export function attackTime(stored: number, typed: string) {
  Adw.init()
  const inspector = new ComponentInspector()
  inspector.setSpec(BUILT_IN_COMPONENT_SPECS.hostile)
  inspector.setData({ type: 'hostile', attackEveryMs: stored })
  const changes: unknown[] = []
  inspector.connect('data-changed', (_inspector, json) => changes.push(JSON.parse(json).attackEveryMs))
  const rows: Adw.SpinRow[] = []
  const walk = (widget: Gtk.Widget) => {
    if (widget instanceof Adw.SpinRow) rows.push(widget)
    for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) walk(child)
  }
  walk(inspector)
  const row = rows.find(({ title }) => title === 'Time between attacks')
  if (!row) throw new Error('no row for the time between attacks')
  const shown = [row.text.replace(',', '.'), row.subtitle]
  row.update()
  const afterLook = [...changes]
  row.set_text(typed)
  row.update()
  return { shown, afterLook, changes }
}
