/** The widget half of `teleport-row.probe.spec.ts`, loaded lazily so the node test bundle never sees `gi://`. */

import Adw from '@girs/adw-1'
import type Gtk from '@girs/gtk-4.0'
import { BUILT_IN_COMPONENT_SPECS } from '@pixelrpg/engine'

import type { ActionMapAsk } from './component-inspector.ts'
import { ComponentInspector } from './component-inspector.ts'
import { EventActionListEditor } from './event-action-list-editor.ts'
import { lookIntoCards } from './open-cards.probe.ts'

function rowsIn(widget: Gtk.Widget, found: Adw.PreferencesRow[] = []): Adw.PreferencesRow[] {
  if (widget instanceof Adw.PreferencesRow) found.push(widget)
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) rowsIn(child, found)
  return found
}

interface CardOptions {
  fullView?: boolean
  canPick?: boolean
}

/** The card of one teleport step to `targetMapId`, in a project with the one map "Cave". */
export function teleportCard(targetMapId: string, options?: CardOptions) {
  return stepCard({ type: 'teleport', targetMapId, targetTileX: 4, targetTileY: 7 }, 'Goes to', options)
}

/** The page part "Where it leads" of a thing that is a way itself, to `targetMapId`. */
export function wayCard(targetMapId: string, { fullView = false, canPick = true }: CardOptions = {}) {
  Adw.init()
  const asks: ActionMapAsk[] = []
  const changes: string[] = []
  const inspector = new ComponentInspector()
  inspector.fullView = fullView
  inspector.setRefOptions({
    maps: [{ value: 'cave', label: 'Cave' }],
    ...(canPick ? { askOnMap: (ask: ActionMapAsk) => void asks.push(ask) } : {}),
  })
  inspector.setSpec(BUILT_IN_COMPONENT_SPECS.teleport)
  inspector.connect('data-changed', (_w: ComponentInspector, json: string) => void changes.push(json))
  const point = (mapId: string) =>
    inspector.setData({ type: 'teleport', targetMapId: mapId, targetTileX: 4, targetTileY: 7 })
  point(targetMapId)
  const goesTo = () => rowsIn(inspector).find(({ title }) => title === 'Goes to') as Adw.ActionRow
  return {
    asks,
    changes,
    point,
    titles: () => rowsIn(inspector).map(({ title }) => title),
    says: () => goesTo().subtitle,
    tap: () => goesTo().emit('activated'),
  }
}

/** The card of one step whose answer is tapped on a map, in the row called `asking`. */
export function stepCard(step: object, asking: string, { fullView = false, canPick = true }: CardOptions = {}) {
  Adw.init()
  const asks: ActionMapAsk[] = []
  const editor = new EventActionListEditor()
  editor.setRefOptions({
    maps: [{ value: 'cave', label: 'Cave' }],
    ...(canPick ? { askOnMap: (ask: ActionMapAsk) => void asks.push(ask) } : {}),
  })
  editor.setFullView(fullView)
  editor.setOwnerName('Tom', true)
  editor.setData({ type: 'actions', actions: [{ id: 'go', ...step }] })
  lookIntoCards(editor)
  const card = () => rowsIn(editor).find((row) => row instanceof Adw.ExpanderRow) as Adw.ExpanderRow
  const goesTo = () => rowsIn(card()).find(({ title }) => title === asking) as Adw.ActionRow
  return {
    asks,
    titles: () =>
      rowsIn(card())
        .map(({ title }) => title)
        .filter((title) => title && title !== card().title),
    says: () => goesTo().subtitle,
    tap: () => goesTo().emit('activated'),
    isOpen: () => card().expanded,
    reveal: () => editor.reveal({ path: [], action: 'go' }),
  }
}
