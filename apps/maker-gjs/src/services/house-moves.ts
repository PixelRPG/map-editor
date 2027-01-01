import type Gtk from '@girs/gtk-4.0'
import {
  type Engine,
  type EngineEvent,
  type EngineEventMap,
  type ObjectPlacement,
  resolvePlacementDefinition,
} from '@pixelrpg/engine'
import type { CoachStore } from '@pixelrpg/gjs'
import { readDoorTeleport } from '@pixelrpg/gjs/door-target'
import { gettext as _, ngettext } from 'gettext'

import type { SceneEditorView } from '../widgets/scene-editor-view.ts'
import type { WindowToasts } from '../widgets/window-toasts.ts'
import { followersOf, letFollow } from './house-followers.ts'
import type { MadeWithSteps } from './made-with-steps.ts'
import { thingsNeeded } from './needed-things.ts'
import { putItThereWords } from './piece-words.ts'
import type { ProjectStore } from './project-store.ts'
import { namesOfPictures, roomWords } from './room-words.ts'
import { plansOf } from './sheet-buildings.ts'

export interface HouseMovesHost {
  readonly window: Gtk.Widget
  readonly store: ProjectStore
  readonly seen: Pick<CoachStore, 'isSeen' | 'markSeen'>
  readonly toasts: Pick<WindowToasts, 'askForMap' | 'showNotice' | 'showToast'>
  readonly madeWithSteps: Pick<MadeWithSteps, 'add'>
  engine(): Engine | null
  mapView(): Pick<SceneEditorView, 'setHouseMarked'>
  /** Whether a question about this new door is on the screen. */
  isAskedAbout(placementId: string): boolean
  /** Say `message` with an Undo for the newest step of the open map. */
  offerStepBack(message: string): void
}

/** What the window does for a house that somebody marks on the map, and then moves, copies or deletes. */
export class HouseMoves {
  private _tip: ReturnType<WindowToasts['showNotice']> | null = null
  private _isMarked = false

  constructor(private readonly _host: HouseMovesHost) {}

  get isMarked(): boolean {
    return this._isMarked
  }

  /** One step back: what the next tap would put down is given up, or else the mark goes. */
  letGo(): void {
    this.held()
    this._host.engine()?.askOfHouse('leave')
  }

  /** The first time somebody marks one they read what they can do with it, and never again. */
  marked(isMarked: boolean): void {
    const { mapView, seen, toasts } = this._host
    this._isMarked = isMarked
    mapView().setHouseMarked(isMarked)
    if (!isMarked) this.held()
    if (!isMarked || seen.isSeen(TIP)) return
    seen.markSeen(TIP)
    // Translators: said once, after somebody tapped a house or a tree on the map and it got a frame.
    this._tip = toasts.showNotice(_('Drag it to move it.'))
  }

  /** The next tap puts a copy of it down. */
  sayTapForCopy(): void {
    const { toasts, window } = this._host
    this.held()
    this._tip = toasts.askForMap(() => toasts.showNotice(putItThereWords(window)))
  }

  /** Somebody has it in the hand: they need no tip any more, and it would lie on the map. */
  held(): void {
    this._tip?.dismiss()
    this._tip = null
  }

  stays(): void {
    // Translators: somebody tried to drag, copy or delete a house on the map.
    this._host.toasts.showToast(_('A part of it is on a layer that is locked or hidden.'))
  }

  /** Who made room for it was seen before the tap, so only what is behind its door is left to say: one cannot see that. */
  copied(things: readonly ObjectPlacement[]): void {
    const { isAskedAbout, toasts } = this._host
    const doors = things.filter((thing) => this._leadsTo(thing))
    if (doors.length > 0 && !doors.some(({ id }) => isAskedAbout(id)))
      toasts.showToast(_('This door leads into the same room as the first.'))
  }

  /** No question before it, so the answer is the way back. What is behind its door is out of reach now. */
  deleted({ house, doors }: EngineEventMap[EngineEvent.HOUSE_DELETED]): void {
    const [name] = house.plan ? [] : namesOfPictures(this._host.store.resource, house.cells)
    const gone = name ? _('Deleted “%s”').replace('%s', () => name) : _('Deleted the building')
    const rooms = [...new Set(doors.flatMap((door) => this._leadsTo(door) ?? []))]
    const [room] = rooms
    const mapName = rooms.length === 1 && this._host.store.mapDatas().find(({ id }) => id === room)?.name
    const more = mapName
      ? // Translators: said after a house was deleted; %s is the name of the map its door led to.
        _('The door to “%s” went with it.').replace('%s', () => mapName)
      : doors.length > 0 &&
        // Translators: said after a house was deleted.
        ngettext('Its door went with it.', 'Its doors went with it.', doors.length)
    this._host.offerStepBack(more ? `${gone}. ${more}` : gone)
  }

  private _leadsTo(door: ObjectPlacement): string | null {
    const definition = resolvePlacementDefinition(door, this._host.store.data?.entityLibrary ?? [])
    return readDoorTeleport(definition?.components)?.targetMapId || null
  }

  buildingsWanted({ spriteSetId, use }: EngineEventMap[EngineEvent.SHEET_BUILDINGS_WANTED]): void {
    const set = this._host.store.resource?.spriteSets.get(spriteSetId)
    if (set?.data) use(plansOf(set))
  }

  /** A door is named first: what is behind it would be out of reach. */
  roomWanted({ gone, doors, use }: EngineEventMap[EngineEvent.HOUSE_ROOM_WANTED]): void {
    const { data, resource } = this._host.store
    const ways = doors.flatMap((door) => resolvePlacementDefinition(door, data?.entityLibrary ?? [])?.name || [])
    use(roomWords([...new Set([...ways, ...namesOfPictures(resource, gone)])]))
  }

  neededWanted({ use }: EngineEventMap[EngineEvent.NEEDED_THINGS_WANTED]): void {
    const { store } = this._host
    if (store.data) use(thingsNeeded(store.data, store.mapDatas()))
  }

  /** The doors and scenes of the whole game that meant the house mean it where it is now, and go back with its undo. */
  moved({ step, way }: EngineEventMap[EngineEvent.HOUSE_MOVED]): void {
    const { store, madeWithSteps } = this._host
    const engine = this._host.engine()
    // Undone before the window heard of it.
    if (engine?.nextStep('undo') !== step) return
    const painted = engine.gameProjectResource?.getMapResource(way.mapId)
    const join = (command: Parameters<Engine['executeCommand']>[0]) =>
      void engine.executeCommand(command, undefined, step)
    madeWithSteps.add(step, letFollow(followersOf(way, store, painted), store, { mapId: way.mapId, join }))
  }
}

const TIP = 'house-marked'
