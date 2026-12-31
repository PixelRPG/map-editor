import type Gtk from '@girs/gtk-4.0'
import { drawnSteps, type Engine } from '@pixelrpg/engine'
import type { ActionMapQuestion } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import type { SceneEditorView } from '../widgets/scene-editor-view.ts'
import { type DoorRoomOption, presentDoorTargetDialog } from '../widgets/scene-editor/door-target-dialog.ts'
import type { WindowToasts } from '../widgets/window-toasts.ts'
import type { ActionHome } from './action-asker.ts'
import type { ArrivalFlowContext, DoorInfo, MapChoice } from './arrival-flow.ts'
import type { DoorsOfGame } from './doors-of-game.ts'
import type { MapVerbs } from './map-verbs.ts'
import type { ProjectStore } from './project-store.ts'
import type { SceneNavigator } from './scene-navigator.ts'
import { mapsToShowOn, ownerOn } from './walk-places.ts'

export interface MapQuestionsHost {
  readonly window: Gtk.Widget
  readonly store: ProjectStore
  readonly scenes: Pick<SceneNavigator, 'open'>
  readonly toasts: Pick<WindowToasts, 'showToast'>
  readonly mapVerbs: Pick<MapVerbs, 'presentNew'>
  /** The engine of the open map. */
  engine(): Engine | null
  mapView(): Pick<SceneEditorView, 'placeInlineObject' | 'setPicking' | 'showWay'>
  isFullView(): boolean
  /** What the next Undo and Redo do has changed. */
  refreshHistory(): void
}

/** What only a door has to do with a map that is chosen: the room that can be made behind it. */
export interface RoomsBehind {
  roomOption(mapId: string, door: DoorInfo, onChoose: (choice: MapChoice) => void): DoorRoomOption | null
  reportMade(mapId: string, isSet: boolean): void
}

/** The dialog, the open map and the messages that `ArrivalFlow` asks its questions with. */
export function askingOnMaps(host: MapQuestionsHost, doors: DoorsOfGame, rooms: RoomsBehind): ArrivalFlowContext {
  const { store, scenes, toasts } = host
  return {
    takeOff: (thing) => store.takeOffMap(thing),
    askForMap: ({ mapId, question, door, home }, onChoose) => {
      if (!store.resource) return
      if (question.kind !== 'arrival') return askWhichMap(host, doors, home, question, onChoose)
      const things = host.isFullView()
      const from = door && mapId !== null ? { door, mapId } : null
      presentDoorTargetDialog(
        host.window,
        {
          maps: from ? doors.targetsOf(from.mapId, from.door, things) : doors.targets(things),
          projectResource: store.resource,
          currentTargetMapId: question.targetMapId,
          doorBack: !door ? 'none' : from && doors.wayOut(from.mapId, from.door) ? 'offered' : 'no-room',
          room: from && rooms.roomOption(from.mapId, from.door, onChoose),
        },
        onChoose,
        (choose) => void host.mapVerbs.presentNew(choose),
      )
    },
    // `open` and not the engine's `map-loaded`: that event fires before
    // the inspector is populated, so a flow resuming on it would read
    // the map it just left.
    openMap: (mapId, onReady) => scenes.open(mapId, onReady),
    armPick: (request) => host.engine()?.armArrivalPick(request),
    armWay: (way) =>
      host.engine()?.armWay(
        way && {
          askId: way.askId,
          preview: { ownerId: way.ownerId, walks: way.question.walks, flags: way.question.flags },
          start: null,
          before: [],
        },
      ),
    drawnSteps: () => {
      const draft = host.engine()?.getPendingWay()
      return draft ? drawnSteps(draft) : []
    },
    undoWay: () => void host.engine()?.undoWay(),
    showWay: ({ who }, did) => {
      host.mapView().showWay(who, did)
      host.refreshHistory()
    },
    setPicking: (question) => {
      host.mapView().setPicking(question)
      host.refreshHistory()
    },
    placeInline: (definition, tile) => host.mapView().placeInlineObject(definition, tile),
    joinNewestStep: (mapId, command) => host.engine()?.joinNewestStep(mapId, command),
    reportMade: (mapId, isSet) => rooms.reportMade(mapId, isSet),
    reportDoorBackFailed: (hasRoom) =>
      toasts.showToast(
        hasRoom
          ? _('No door back: every layer there is locked or hidden')
          : _('No room for a door back — place it by hand'),
      ),
  }
}

/** The map a walk or a place is shown on: the one it is on, or the one somebody picks of several. */
function askWhichMap(
  host: MapQuestionsHost,
  doors: DoorsOfGame,
  home: ActionHome | undefined,
  question: Exclude<ActionMapQuestion, { kind: 'arrival' }>,
  onChoose: (choice: MapChoice) => void,
): void {
  if (!home) return
  const { window, store } = host
  const maps = store.mapDatas()
  const choose = (targetMapId: string): void => {
    const map = maps.find(({ id }) => id === targetMapId)
    onChoose({ targetMapId, addDoorBack: false, ownerId: ownerOn(home, map) })
  }
  const known = mapsToShowOn(home, question, maps)
  const offered = doors.targets(host.isFullView()).filter(({ id }) => known.length === 0 || known.includes(id))
  if (offered.length === 1) {
    choose(offered[0].id)
    return
  }
  presentDoorTargetDialog(
    window,
    {
      maps: offered,
      projectResource: store.resource,
      currentTargetMapId: null,
      doorBack: 'none',
      title: _('On which map?'),
    },
    ({ targetMapId }) => choose(targetMapId),
    null,
  )
}
