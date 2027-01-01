import { RemoveObjectCommand } from '@pixelrpg/engine'
import type { Tile } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import type { SceneEditorView } from '../widgets/scene-editor-view.ts'
import type { DoorRoomOption } from '../widgets/scene-editor/door-target-dialog.ts'
import type { WindowToasts } from '../widgets/window-toasts.ts'
import { type ArrivalAsker, ArrivalFlow, type DoorInfo, type MapChoice } from './arrival-flow.ts'
import { doorLeftBehind } from './door-sides.ts'
import { DoorsOfGame } from './doors-of-game.ts'
import type { MadeWithSteps } from './made-with-steps.ts'
import type { MapLists } from './map-lists.ts'
import { askingOnMaps, type MapQuestionsHost } from './map-questions.ts'
import type { MapThings } from './map-things.ts'
import { NewDoorQuestion } from './new-door-question.ts'
import { roomMap } from './room-behind.ts'
import { roomMade } from './room-made.ts'
import type { SceneNavigator } from './scene-navigator.ts'
import { UndoLife } from './undo-toasts.ts'

export interface DoorVerbsHost extends MapQuestionsHost {
  readonly scenes: Pick<SceneNavigator, 'open' | 'currentSceneId' | 'getScene'>
  readonly toasts: Pick<WindowToasts, 'showToast' | 'offer' | 'showUndoToast'>
  readonly mapLists: Pick<MapLists, 'ready'>
  /** A room goes and comes back with the step that made it. */
  readonly madeWithSteps: Pick<MadeWithSteps, 'add'>
  mapView(): Pick<SceneEditorView, 'placeInlineObject' | 'setPicking' | 'showWay' | 'reopenSheet' | 'roomFor'>
  /** The things on the open map. */
  things(): Pick<MapThings, 'door' | 'placement' | 'pointDoor'>
  select(placementId: string): void
  focusPlacement(mapId: string, placementId: string): void
  /** Bring what was painted on the open map into its data. */
  collectPaintedTiles(mapId: string): void
  /** The next tap puts nothing down. */
  emptyTheHand(): void
  /** Say `message` with an Undo for the newest step of the open map. */
  offerStepBack(message: string): void
}

/** Where the doors of the game lead: ask it, change it, make the room behind one, and offer what belongs to that. */
export class DoorVerbs {
  /** What the maps say about doors. */
  private readonly _doors = new DoorsOfGame(() => this._host.store.resource)

  /** Shows a door or an action a place on a map. */
  readonly arrivals: ArrivalFlow

  /** Asks about a door as soon as it stands on the map, also about one that came with a piece. */
  readonly newDoor = new NewDoorQuestion({
    library: () => this._host.store.data?.entityLibrary ?? [],
    placementNow: (placementId) => this._host.things().placement(placementId),
    maps: () => this._host.store.mapDatas(),
    hasRoomToOffer: (placementId) => {
      const mapId = this._host.scenes.currentSceneId
      const door = mapId && this._host.things().door(placementId)
      return !!door && this._doors.wayOut(mapId, door) !== null && !!this._roomFor(mapId, door)?.belongs
    },
    show: (placementId, question) =>
      question === 'leads-nowhere'
        ? this._host.toasts.offer(_('Where does this door lead?'), _('Choose…'), () => this.ask(placementId), 0)
        : this._host.toasts.offer(
            // Translators: said after a copy of a house was put down; “the first” is the house it was copied from.
            _('This door leads into the same room as the first.'),
            _('Make its own room'),
            () => this._makeOwnRoom(placementId),
            0,
          ),
    emptyTheHand: () => this._host.emptyTheHand(),
  })

  constructor(private readonly _host: DoorVerbsHost) {
    this.arrivals = new ArrivalFlow(
      this._doors,
      askingOnMaps(_host, this._doors, {
        roomOption: (mapId, door, onChoose) => this._roomOption(mapId, door, onChoose),
        reportMade: (mapId, isSet) => this._reportMade(mapId, isSet),
      }),
    )
  }

  /** Ask where a door on the open map leads; silent for anything that is no door. */
  ask(placementId: string): void {
    const asker = this._askerFor(placementId)
    if (asker) this.arrivals.start(asker)
  }

  /**
   * The write behind the atlas's drag-to-connect (REDESIGN.md § 6.2's
   * expert path): the door `placementId` on `mapId` now leads to
   * `tile` of `targetMapId`.
   *
   * Opens the DOOR's map first and leaves the user there, for the same
   * reason the connection verbs do: the edit is a command on that map's
   * own undo stack, and dropping the user back on the atlas would park
   * an undo entry on a stack they are not looking at.
   *
   * No door back is placed. The picker flow offers one because it has
   * already asked the person two questions and can ask a third; a drag
   * is one gesture meaning one arrow, and quietly writing a second
   * placement onto the target map would be an edit nobody asked for.
   * The way back is a drag from the other side.
   */
  retarget(mapId: string, placementId: string, targetMapId: string, tile: Tile): void {
    const { scenes, toasts } = this._host
    scenes.open(mapId, () => {
      const isSet = this._host.things().pointDoor(placementId, targetMapId, tile)
      toasts.showToast(isSet ? this._nowLeadsTo(targetMapId) : _('Could not set where this door leads'))
    })
  }

  /**
   * The way out of a house that was deleted leads onto the grass where it stood,
   * around every gate. Said now: later nobody can tell it from a way out that is
   * meant to lead there. `false` when the thing just deleted has left none.
   */
  offerLeftBehind(message: string): boolean {
    const { store, scenes, toasts } = this._host
    const engine = this._host.engine()
    const mapId = scenes.currentSceneId
    const step = engine?.nextStep('undo') ?? null
    if (!engine || !mapId || !(step instanceof RemoveObjectCommand)) return false
    const gone = { mapId, placement: step.payload.placement }
    const left = doorLeftBehind(gone, store.mapDatas(), store.data?.entityLibrary)
    if (!left) return false
    const isHere = left.mapId === mapId
    const more = isHere
      ? _('The other door still leads here.')
      : // Translators: said after a door was deleted; %s is the name of the map it led to.
        _('The way out of “%s” still leads here.').replace('%s', () => this._nameOf(left.mapId))
    const undo = () => {
      const taken = store.takeOffMap(left)
      if (!taken) return
      // One Undo brings both back.
      engine.joinNewestStep(left.mapId, taken)
      this._host.offerStepBack(_('Deleted both doors'))
    }
    const newest = () => engine.nextStep('undo')
    toasts.showUndoToast(`${message}. ${more}`, { undo, left: newest }, UndoLife.Toast, 15, _('Delete it too'))
    return true
  }

  /** A room for this door alone, without the dialog: the message about it said already what there is to choose. */
  private _makeOwnRoom(placementId: string): void {
    const asker = this._askerFor(placementId)
    if (!asker) return
    const option = this._roomOption(asker.mapId, asker.door, (choice) => this.arrivals.choose(asker, choice))
    if (option) option.make()
    else this.arrivals.start(asker)
  }

  private _askerFor(placementId: string): (ArrivalAsker & { mapId: string; door: DoorInfo }) | null {
    const { scenes, toasts } = this._host
    const things = this._host.things()
    const mapId = scenes.currentSceneId
    const door = things.door(placementId)
    if (!mapId || !door) return null
    return {
      mapId,
      question: { kind: 'arrival', targetMapId: door.teleport.targetMapId ?? null },
      door,
      leave: () => {},
      answer: (answer) =>
        answer.kind === 'arrival' && things.pointDoor(placementId, answer.mapId, answer.tile, answer.facing),
      comeBack: (then) => {
        this._host.select(placementId)
        this._host.mapView().reopenSheet()
        then()
      },
      reportCancelled: () => toasts.showToast(_('Left the door as it was')),
      reportSet: (answer, moved, back) => {
        if (answer.kind !== 'arrival') return
        const text = moved
          ? _('Nobody can stand there. The door leads to the nearest free place.')
          : this._nowLeadsTo(answer.mapId)
        if (!back) return toasts.showToast(text)
        const more = back.isNew ? _('A new door there leads back.') : _('A door there leads back already.')
        toasts.offer(`${text.replace(/\.$/, '')}. ${more}`, _('Show me'), () =>
          this._host.focusPlacement(back.mapId, back.placementId),
        )
      },
      reportFailed: () => toasts.showToast(_('Could not set where this door leads')),
    }
  }

  /** "Make a room inside" for a door of the open map; `null` where the hero could not come back out. */
  private _roomOption(mapId: string, door: DoorInfo, onChoose: (choice: MapChoice) => void): DoorRoomOption | null {
    const out = this._doors.wayOut(mapId, door)
    const offer = out && this._roomFor(mapId, door)
    if (!offer) return null
    const { room, paintable, belongs } = offer
    const make = (): void => {
      const made = this._host.store.maps.addMap(_(room.name), (id, name, slot) =>
        roomMap(offer, { definition: door.definition, mapId, out }, { id, name, slot, layerName: _('Ground') }),
      )
      if (!made) return
      void this._host.mapLists.ready.then(() =>
        onChoose({ targetMapId: made, addDoorBack: false, arrival: { tile: room.arrival, facing: 'up' } }),
      )
    }
    return { about: _(room.about), picture: paintable, isFirst: belongs, make }
  }

  private _roomFor(mapId: string, door: DoorInfo): ReturnType<SceneEditorView['roomFor']> {
    // The walls around the door say which room it is, and they can be painted a moment ago.
    this._host.collectPaintedTiles(mapId)
    return this._host.mapView().roomFor(door)
  }

  private _reportMade(mapId: string, isSet: boolean): void {
    const { store, scenes, toasts, madeWithSteps } = this._host
    const step = isSet ? this._host.engine()?.nextStep('undo') : null
    if (!step) {
      store.maps.removeMap(mapId)
      toasts.showToast(_('Could not set where this door leads'))
      return
    }
    const sayKept = (name: string) =>
      // Translators: said after an undo; %s is the name of a map.
      toasts.showToast(_('“%s” is still there, because something was changed in it.').replace('%s', () => name))
    madeWithSteps.add(step, roomMade(store, mapId, sayKept))
    toasts.offer(_('There is a room behind this door now.'), _('Open the room'), () => scenes.open(mapId))
  }

  private _nowLeadsTo(mapId: string): string {
    return _('This door now leads to “%s”').replace('%s', () => this._nameOf(mapId))
  }

  private _nameOf(mapId: string): string {
    return this._host.scenes.getScene(mapId)?.name ?? mapId
  }
}
