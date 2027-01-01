import { type Engine, type EngineEvent, type EngineEventMap, resolvePlacementDefinition } from '@pixelrpg/engine'
import type { CoachStore } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import type { SceneEditorView } from '../widgets/scene-editor-view.ts'
import type { WindowToasts } from '../widgets/window-toasts.ts'
import { followersOf, letFollow } from './house-followers.ts'
import type { MadeWithSteps } from './made-with-steps.ts'
import { thingsNeeded } from './needed-things.ts'
import type { ProjectStore } from './project-store.ts'
import { namesOfPictures, roomWords } from './room-words.ts'
import { plansOf } from './sheet-buildings.ts'

export interface HouseMovesHost {
  readonly store: ProjectStore
  readonly seen: Pick<CoachStore, 'isSeen' | 'markSeen'>
  readonly toasts: Pick<WindowToasts, 'showNotice' | 'showToast'>
  readonly madeWithSteps: Pick<MadeWithSteps, 'add'>
  engine(): Engine | null
  mapView(): Pick<SceneEditorView, 'setHouseMarked'>
}

/** What the window does for a house that somebody marks and moves on the map. */
export class HouseMoves {
  private _tip: ReturnType<WindowToasts['showNotice']> | null = null

  constructor(private readonly _host: HouseMovesHost) {}

  /** The first time somebody marks one they read what they can do with it, and never again. */
  marked(isMarked: boolean): void {
    const { mapView, seen, toasts } = this._host
    mapView().setHouseMarked(isMarked)
    if (!isMarked || seen.isSeen(TIP)) return
    seen.markSeen(TIP)
    // Translators: said once, after somebody tapped a house or a tree on the map and it got a frame.
    this._tip = toasts.showNotice(_('Drag it to move it.'))
  }

  /** Somebody has it in the hand: they need no tip any more, and it would lie on the map. */
  held(): void {
    this._tip?.dismiss()
    this._tip = null
  }

  stays(): void {
    // Translators: somebody tried to drag a house on the map.
    this._host.toasts.showToast(_('A part of it is on a layer that is locked or hidden.'))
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
