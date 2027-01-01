/** The widget half of `map-step-rows.probe.spec.ts`, loaded lazily so the node test bundle never sees `gi://`. */

import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import type { ActionData } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'

import { atRest } from '../../utils/at-rest.probe.ts'
import type { ActionPath } from './action-list-path.model.ts'
import type { ActionMapAsk, ComponentRefOptions } from './component-inspector.ts'
import { EventActionListEditor } from './event-action-list-editor.ts'
import type { ThingChoice } from './thing-picker.model.ts'

const thing = (value: string, label: string, mapId: string, walks: boolean): ThingChoice => ({
  value,
  label,
  mapId,
  mapName: mapId === 'cave' ? 'Cave' : 'Wood',
  tileX: 1,
  tileY: 1,
  walks,
})

/** Two maps; this list is on the cave, which is 10 by 8 tiles. */
const PROJECT: ComponentRefOptions = {
  maps: [
    { value: 'cave', label: 'Cave' },
    { value: 'wood', label: 'Wood' },
  ],
  placements: [
    thing('mia', 'Mia', 'cave', true),
    thing('stone', 'Stone', 'cave', false),
    thing('owl', 'Owl', 'wood', true),
  ],
  currentMap: { id: 'cave', columns: 10, rows: 8 },
}

interface StepOptions {
  fullView?: boolean
  /** Whether there is a map to tap on. */
  canPick?: boolean
  ownerWalks?: boolean
}

function widgetsIn<T extends Gtk.Widget>(
  widget: Gtk.Widget,
  is: (widget: Gtk.Widget) => widget is T,
  found: T[] = [],
): T[] {
  if (is(widget)) found.push(widget)
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) widgetsIn(child, is, found)
  return found
}

const isRow = (widget: Gtk.Widget): widget is Adw.PreferencesRow => widget instanceof Adw.PreferencesRow
const isImage = (widget: Gtk.Widget): widget is Gtk.Image => widget instanceof Gtk.Image

/** A thing called Tom that does `steps`, in a window, the card of the first step open. */
export async function openSteps(
  steps: readonly object[],
  { fullView = false, canPick = true, ownerWalks = true }: StepOptions = {},
) {
  Adw.init()
  const asks: ActionMapAsk[] = []
  const walks: string[] = []
  const stored: ActionData[][] = []
  const editor = new EventActionListEditor()
  editor.setRefOptions({ ...PROJECT, ...(canPick ? { askOnMap: (ask: ActionMapAsk) => void asks.push(ask) } : {}) })
  editor.setFullView(fullView)
  editor.setOwnerName('Tom', true)
  editor.setOwnerWalks(ownerWalks)
  editor.setData({ type: 'actions', actions: structuredClone(steps) as ActionData[] })
  editor.connect('data-changed', (_e, json) => void stored.push(JSON.parse(json).actions))
  editor.connect('walk-preview-changed', (_e, json) => {
    walks.push(
      json &&
        JSON.parse(json)
          .walks.map(({ id }: ActionData) => id)
          .join(),
    )
  })
  const window = new Adw.Window({ defaultWidth: 360, defaultHeight: 640 })
  window.set_content(new Gtk.ScrolledWindow({ child: editor }))
  window.present()
  await atRest(window)

  const shown = () => window.get_visible_dialog() ?? editor
  const cards = () => widgetsIn(shown(), isRow).filter((row) => row instanceof Adw.ExpanderRow) as Adw.ExpanderRow[]
  const row = <T extends Adw.PreferencesRow>(title: string): T => {
    const found = widgetsIn(shown(), isRow).find((held) => held.title === title)
    if (!found) throw new Error(`no row "${title}"`)
    return found as T
  }
  const open = async (index: number) => {
    cards()[index].set_expanded(true)
    await atRest(window)
  }
  await open(0)

  return {
    asks,
    /** The walks shown on the map, each time they changed. */
    walks,
    /** How often the list was stored. */
    times: () => stored.length,
    /** The first step as it was stored last. */
    step: () => stored.at(-1)?.[0] as unknown as Record<string, unknown> | undefined,
    open,
    titles: () =>
      widgetsIn(cards()[0], isRow)
        .map(({ title }) => title)
        .filter((title) => title && title !== cards()[0].title),
    subtitle: (title: string) => row<Adw.ActionRow>(title).subtitle,
    hasWarning: (title: string) =>
      widgetsIn(row(title), isImage).some(({ iconName }) => iconName === 'dialog-warning-symbolic'),
    choice: (title: string) => (row<Adw.ComboRow>(title).selectedItem as Gtk.StringObject).string,
    range: (title: string) => {
      const { lower, upper, value } = row<Adw.SpinRow>(title).adjustment
      return [lower, value, upper]
    },
    isOn: (title: string) => row<Adw.SwitchRow>(title).active,
    async choose(title: string, label: string) {
      const combo = row<Adw.ComboRow>(title)
      const model = combo.model as Gtk.StringList
      const labels = Array.from({ length: model.get_n_items() }, (_v, i) => model.get_string(i))
      if (!labels.includes(label)) throw new Error(`no choice "${label}" in ${labels.join()}`)
      combo.set_selected(labels.indexOf(label))
      await atRest(window)
    },
    async setNumber(title: string, value: number) {
      row<Adw.SpinRow>(title).set_value(value)
      await atRest(window)
    },
    async flip(title: string) {
      const held = row<Adw.SwitchRow>(title)
      held.set_active(!held.active)
      await atRest(window)
    },
    async tap(title: string) {
      row<Adw.ActionRow>(title).emit('activated')
      await atRest(window)
    },
    async pickThing(name: string) {
      row<Adw.ActionRow>('Thing').emit('activated')
      await until(() => window.get_visible_dialog() !== null)
      row<Adw.ActionRow>(name).emit('activated')
      await until(() => window.get_visible_dialog() === null)
      await atRest(window)
    },
    /** Come back to the step `action`, as after a tap on the map; says where the focus is then. */
    async comeBack(action: string, path: ActionPath = []) {
      await new Promise<void>((resolve) => editor.reveal({ path, action }, resolve))
      await atRest(window)
      return (window.get_focus() as Adw.PreferencesRow | null)?.title ?? null
    },
    hasPage: () => window.get_visible_dialog() !== null,
    /** The rows of the page, or of the list where none is open. */
    shown: () => widgetsIn(shown(), isRow).map(({ title }) => title),
    pageClosed: () => until(() => window.get_visible_dialog() === null),
    close: () => window.destroy(),
  }
}
