import type Adw from '@girs/adw-1'
import type Gtk from '@girs/gtk-4.0'
import {
  type EngineEvent,
  type EngineEventMap,
  type ObjectPlacement,
  resolvePlacementDefinition,
  type TileStamp,
} from '@pixelrpg/engine'
import { forInput } from '@pixelrpg/gjs'
import { readDoorTeleport } from '@pixelrpg/gjs/door-target'
import { gettext as _ } from 'gettext'

import { presentMapDialog } from '../widgets/game/game-dialogs.ts'
import type { SceneEditorView } from '../widgets/scene-editor-view.ts'
import type { WindowToasts } from '../widgets/window-toasts.ts'
import type { MapPlaces } from './map-places.ts'
import { Matter } from './matters.ts'
import { type KnownThing, laidWords, putItThereWords, takenWords, withoutThings } from './piece-words.ts'
import { type PlaceOnMapContext, placeOnMap } from './place-on-map.ts'
import type { ProjectStore } from './project-store.ts'
import { type DoorLook, doorForHouse } from './ready-made.ts'
import type { SceneNavigator } from './scene-navigator.ts'

/** A tile of the map somebody picked up, with the ground it is a piece of. */
export type PickedTile = Pick<EngineEventMap[EngineEvent.TILE_PICKED], 'globalTileId' | 'spriteSetId' | 'terrainId'>

export interface HandOnMapHost {
  readonly window: Gtk.Widget
  readonly store: ProjectStore
  readonly scenes: Pick<SceneNavigator, 'currentSceneId' | 'getScene' | 'open' | 'scenes'>
  readonly places: Pick<MapPlaces, 'ordered' | 'remembered'>
  readonly toasts: Pick<
    WindowToasts,
    'about' | 'askForMap' | 'offer' | 'settle' | 'showNotice' | 'showToast' | 'whenNotTaken'
  >
  mapView(): Pick<
    SceneEditorView,
    | 'brushes'
    | 'collapseSheet'
    | 'lacksThing'
    | 'offerThings'
    | 'paintWithNewGround'
    | 'popBrushBadge'
    | 'selectTerrainBrush'
    | 'setArmedObjectBrush'
  >
  /** Take a thing or a character in the hand, as its card does. */
  takeThing(defId: string): void
  takePencil(): void
}

/** What somebody puts on a map next: how it gets into the hand, the way to a map with it, and what is said about it. */
export class HandOnMap {
  /** What to do with the thing in the hand is said together with something else, not one after the other. */
  private _isSilent = false
  /** The map and the words said of a piece last, so ten houses in a row do not say them ten times. */
  private _saidOfPiece = ''
  /** A question stands where the words for the next tap come after it. */
  private _question: Adw.Toast | null = null

  constructor(private readonly _host: HandOnMapHost) {}

  /** Go to a map with a thing or a character in the hand. */
  placeThing(defId: string): void {
    const { window, store, toasts } = this._host
    this._goToMapWith(defId, {
      arm: (id) => this._host.takeThing(id),
      armOnOpened: (id, mapId) => {
        this.takeInSilence(id)
        const words = forInput(window, {
          // Translators: %s is the name of the map that was just opened to put a thing on.
          mouse: _('This is “%s”. Click where it should go.'),
          finger: _('This is “%s”. Tap where it should go.'),
        })
        const sentence = words.replace('%s', () => this._mapName(mapId))
        toasts.about(Matter.ThingInHand, () => toasts.showToast(sentence))
      },
      chooseMap: (mapIds, onChosen) => {
        const maps = mapIds.map((id) => ({ id, name: this._mapName(id) }))
        const options = { title: _('On which map?'), maps, projectResource: store.resource, currentMapId: mapIds[0] }
        presentMapDialog(window, options, onChosen)
      },
    })
  }

  /** Go to a map to paint there; `take` gets the tiles of the sheet into the hand. */
  paintWithSheet(spriteSetId: string, take: () => void): void {
    this._goToMapWith(spriteSetId, { arm: take, armOnOpened: take })
  }

  takeInSilence(defId: string): void {
    this._isSilent = true
    this._host.takeThing(defId)
    this._isSilent = false
  }

  /** Another thing is in the hand, or none. */
  thingChanged(defId: string | null): void {
    this._question = null
    this._host.toasts.settle(Matter.ThingInHand)
    if (this._host.mapView().setArmedObjectBrush(defId) && !this._isSilent) this.sayTapTheMap()
  }

  takeReadyMade(id: string): void {
    const doorOf = (look: DoorLook) => doorForHouse(this._host.store, look, _)
    const taken = this._host.mapView().brushes.takeReadyMade(id, doorOf)
    if (!taken) return
    this._paintWithPicked()
    if (taken.building) this._sayForMap(() => _('Drag on the map to build it as big as you like.'))
    else this.sayTapTheMap()
  }

  /** What somebody has just drawn is the brush now: the next tap lays it. A `question` about it is read first. */
  drawnPictureTaken(question: Adw.Toast | null): void {
    this._paintWithPicked()
    if (question) this._askFirst(question)
    else this.sayTapTheMap()
  }

  private _askFirst(question: Adw.Toast): void {
    this._host.mapView().collapseSheet()
    this._question = question
    this._host.toasts.whenNotTaken(question, () => {
      if (this._question === question) this.sayTapTheMap()
    })
  }

  /** The person laid something on the map: nobody has to tell them how. */
  laid(): void {
    this._question = null
    this._host.toasts.settle(Matter.ThingInHand)
  }

  /** The same with a ground, of which one tap is a single stone of the path. */
  drawnGroundTaken(id: string): void {
    this._host.mapView().paintWithNewGround(id)
    this._sayForMap(() =>
      forInput(this._host.window, { mouse: _('Click the map to paint'), finger: _('Tap the map to paint') }),
    )
  }

  /** A tile of the map was picked up. */
  tilePicked({ spriteSetId, globalTileId, terrainId }: PickedTile): void {
    const view = this._host.mapView()
    const ground = terrainId ? view.brushes.hand.groundOf({ spriteSetId, terrainId }) : undefined
    // A cell a brush drew hands back the brush, not the edge piece
    // the finger happened to land on. Falls through to the tile when
    // the terrain belongs to a sheet that is not the open one.
    if (!ground || !view.selectTerrainBrush(ground.id)) view.brushes.selectTileByGlobalId(globalTileId)
    this._paintWithPicked()
  }

  /** A frame was drawn on the map: what is in it goes into the hand, and it can be had without its things. */
  pieceTaken(taken: EngineEventMap[EngineEvent.PIECE_TAKEN]): void {
    const { toasts } = this._host
    const { stamp } = taken
    const words = takenWords(taken, (placement) => this._knownThing(placement))
    const bare = stamp && withoutThings(stamp)
    const adopt = (piece: TileStamp, instead?: TileStamp) => {
      this._host.mapView().brushes.adoptPiece(piece, { instead })
      this._paintWithPicked()
    }
    toasts.settle(Matter.PieceInHand)
    if (words)
      toasts.about(Matter.PieceInHand, () =>
        bare ? toasts.offer(words, _('Leave out'), () => adopt(bare, stamp), 10) : toasts.showToast(words),
      )
    if (stamp) adopt(stamp)
  }

  pieceLaid({ mapId, ...laid }: EngineEventMap[EngineEvent.PIECE_LAID]): void {
    const words = laidWords(laid)
    const said = `${mapId} ${words}`
    if (words && (laid.sheetGone || said !== this._saidOfPiece)) this._host.toasts.showToast(words)
    this._saidOfPiece = said
  }

  /** Somebody tapped the map, with whatever tool is taken. */
  mapTapped(): void {
    const { toasts, window } = this._host
    const view = this._host.mapView()
    if (!view.lacksThing) return
    view.offerThings()
    toasts.showToast(
      forInput(window, {
        mouse: _('First choose a thing, then click the map'),
        finger: _('First choose a thing, then tap the map'),
      }),
    )
  }

  sayTapTheMap(): void {
    const { window } = this._host
    this._sayForMap(() => putItThereWords(window))
  }

  private _sayForMap(words: () => string): void {
    const { toasts } = this._host
    this._question = null
    // On a phone it lies on the map one is to tap.
    this._host.mapView().collapseSheet()
    // It goes with the tap; somebody who looks for the place first can still read it.
    toasts.askForMap(() => toasts.about(Matter.ThingInHand, () => toasts.showNotice(words())))
  }

  private _goToMapWith(id: string, take: Pick<PlaceOnMapContext, 'arm' | 'armOnOpened' | 'chooseMap'>): void {
    const { store, scenes, places, toasts } = this._host
    placeOnMap(
      {
        currentMapId: () => scenes.currentSceneId,
        maps: () => places.ordered(scenes.scenes).map(({ id }) => ({ id, wasOpened: places.remembered(id) !== null })),
        startMapId: () => store.maps.startMapId(),
        openMap: (mapId, ready) => scenes.open(mapId, ready),
        ...take,
        reportNoMap: () => toasts.showToast(_('Make a map first')),
      },
      id,
    )
  }

  private _paintWithPicked(): void {
    this._host.takePencil()
    // The pick happens under the finger, nowhere near the badge; the
    // pop is the only thing that says where the tile went.
    this._host.mapView().popBrushBadge()
  }

  private _knownThing(placement: ObjectPlacement): KnownThing {
    const definition = resolvePlacementDefinition(placement, this._host.store.data?.entityLibrary ?? [])
    const mapId = readDoorTeleport(definition?.components)?.targetMapId
    return { name: definition?.name ?? _('Thing'), leadsTo: mapId ? this._mapName(mapId) : null }
  }

  private _mapName(mapId: string): string {
    return this._host.scenes.getScene(mapId)?.name ?? mapId
  }
}
