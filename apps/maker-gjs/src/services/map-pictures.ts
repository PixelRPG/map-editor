import type Adw from '@girs/adw-1'
import type Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'

import type { SceneEditorView } from '../widgets/scene-editor-view.ts'
import { presentSpriteSetImport } from '../widgets/tiles/tiles-dialogs.ts'
import type { WindowToasts } from '../widgets/window-toasts.ts'
import { drawOnGround, type GroundPicture } from './draw-on-ground.ts'
import { drawNewGround } from './draw-new-ground.ts'
import { drawOn } from './draw-on-picture.ts'
import { drawToPaint } from './draw-to-paint.ts'
import { isDrawnSheet, nameOfDrawn, sheetsBehind } from './drawn-sheets.ts'
import { spriteSetLabel } from './figures.ts'
import type { HandOnMap } from './hand-on-map.ts'
import { type PullKept, pictureAt } from './keep-pull.ts'
import type { PicturePlace, PiecePlace } from './picture-edits.ts'
import type { LoadedProject } from './project-loader.ts'
import type { ProjectStore } from './project-store.ts'
import { pullLarger } from './pull-larger.ts'
import type { SceneNavigator } from './scene-navigator.ts'
import type { UndoOffer } from './undo-toasts.ts'

/** As wide as a house with a door in its middle. */
const HOUSE_COLUMNS = 3
/** Time to look up from the drawing first. */
const OFFER_SECONDS = 8

/** What came of putting a sheet on a map. */
interface SheetPut {
  readonly isThere: boolean
  readonly offer: UndoOffer | null
}

export interface MapPicturesHost {
  readonly window: Gtk.Widget
  readonly store: ProjectStore
  readonly scenes: Pick<SceneNavigator, 'currentSceneId'>
  readonly toasts: Pick<WindowToasts, 'offer' | 'showToast' | 'showUndoToast'>
  readonly hand: Pick<HandOnMap, 'drawnGroundTaken' | 'drawnPictureTaken' | 'takeReadyMade'>
  /** Whether somebody is at the map, and not in the Library. */
  isAtMap(): boolean
  /** Show a sheet in the Library. */
  showSheet(spriteSetId: string): void
  /** Until the open map has the pictures that were just made. */
  sheetsAreRead(): Promise<void>
  project(): LoadedProject | null
  mapView(): Pick<SceneEditorView, 'brushes' | 'showAddedTileset'>
}

/** Where the pictures somebody paints the open map with come from: each is on the map and in the hand at once. */
export class MapPictures {
  constructor(private readonly _host: MapPicturesHost) {}

  /** Import a picture. */
  import(): void {
    const { window, store } = this._host
    presentSpriteSetImport(window, 'tileset', (result) => {
      void store.comingSheets.import(result, { isShown: true }).then((sheet) => {
        if (sheet) return this.paintWith(sheet.id)
      })
    })
  }

  /** Pictures the offer was made for: whoever did not want it is not asked again. */
  private readonly _offered = new Set<string>()

  /** Draw a picture: it is in the hand then, or shown in the Library by whoever is there. */
  draw(): void {
    const { window, store, scenes } = this._host
    const mapId = this._host.isAtMap() ? scenes.currentSceneId : null
    void drawToPaint(store, window, (place) => {
      if (!mapId) this._host.showSheet(place.spriteSetId)
      else if (mapId === scenes.currentSceneId) {
        const question = this._offerLarger(place)
        void this._hold(place).then(() => {
          if (this._host.isAtMap() && mapId === scenes.currentSceneId) this._host.hand.drawnPictureTaken(question)
        })
        return
      }
      this._offerLarger(place)
    })
  }

  /** Draw a ground of one's own: the next touch of the map paints with it. */
  drawGround(): void {
    const { window, store, scenes, toasts } = this._host
    const mapId = this._host.isAtMap() ? scenes.currentSceneId : null
    if (!mapId) return
    void drawNewGround(store, window, {
      onKept: async (ground) => {
        const view = this._host.mapView()
        const { sheetId } = view.brushes.hand
        // Its own tab is not opened: path and water stay beside it. Read it anew where it is open, and where no other is.
        if (!sheetId || sheetId === ground.spriteSetId) await this._paintQuietlyWith(ground.spriteSetId)
        await view.brushes.readOwnGrounds()
        const brush = view.brushes.hand.groundOf(ground)
        if (!brush || mapId !== scenes.currentSceneId) return
        await this.takeGround(brush.id)
        this._host.hand.drawnGroundTaken(brush.id)
      },
      say: (words) => toasts.showToast(words),
    })
  }

  /** Take the brush of a ground into the hand, as the page calls it, and put its sheet on the map if it has to. */
  async takeGround(id: string | null): Promise<void> {
    const { scenes } = this._host
    const { brushes } = this._host.mapView()
    const mapId = scenes.currentSceneId
    const ground = id === null ? undefined : brushes.hand.terrains.get(id)
    if (ground?.isOwn && mapId && !(await this._putOnMap(mapId, ground.spriteSetId)).isThere) return
    if (mapId === scenes.currentSceneId) brushes.setTerrain(id)
  }

  /** Draw on a picture of the Library. */
  drawOn(place: PicturePlace | PiecePlace): void {
    const { window, store } = this._host
    void drawOn(store, window, place, undefined, (drawn) => this._offerLarger(drawn))
  }

  /** Draw on a picture that lies on the map. */
  drawOnGround(at: GroundPicture): void {
    const { window, store } = this._host
    void drawOnGround(store, window, at, (drawn) => this._offerLarger(drawn))
  }

  /**
   * Somebody drew what may be a house: nobody should have to find the button on the Brush page for that. Only a
   * message that goes by itself, for it may as well be a tree, and never for a small picture.
   */
  private _offerLarger(place: PicturePlace | PiecePlace | null): Adw.Toast | null {
    const { store, toasts } = this._host
    if (!place || !('columns' in place) || place.columns < HOUSE_COLUMNS) return null
    const key = `${place.spriteSetId}#${place.spriteIds[0]}`
    const on = pictureAt(store, place)
    if (!on || on.building || this._offered.has(key)) return null
    this._offered.add(key)
    const words = _('Is it a house?')
    return toasts.offer(words, _('Size and colours…'), () => void this.pullLarger(place), OFFER_SECONDS)
  }

  /** Say how a picture gets larger, the one in the hand if no other is named, and have it in the hand as one that does. */
  async pullLarger(place = this._host.mapView().brushes.pictureToPull): Promise<void> {
    const { window, store, scenes, toasts, mapView, hand } = this._host
    const mapId = scenes.currentSceneId
    if (!place) return
    const isHere = () => this._host.isAtMap() && mapId === scenes.currentSceneId
    const { brushes } = mapView()
    const held = brushes.pictureToPull
    const isInHand = held?.spriteSetId === place.spriteSetId && held.spriteIds[0] === place.spriteIds[0]
    const look = isInHand ? brushes.colourInHand : 0
    await pullLarger(store, window, place, {
      look,
      onKept: (kept, pulledAs) => {
        const isPulled = pulledAs !== null
        const words = isPulled ? _('Now it gets as large as you pull it') : _('Now it stays as large as it is')
        const again = () => isHere() && void this._hold(place)
        toasts.showUndoToast(words, { left: () => kept.left(), undo: () => void this._takeBack(kept, again) })
        if (!isHere()) return
        if (!isPulled) again()
        else {
          void this._paintQuietlyWith(place.spriteSetId).then(() => {
            const building = pictureAt(store, place)?.building
            const id = building && mapView().brushes.readyMadeId(place.spriteSetId, building.id)
            if (!id) return
            hand.takeReadyMade(id)
            brushes.colourWhole(pulledAs)
          })
        }
      },
      onGone: () => toasts.showToast(_('This picture was deleted')),
    })
  }

  private async _takeBack(kept: PullKept, then: () => void): Promise<void> {
    if (await kept.undo()) then()
  }

  /** The picture itself, as large as it is. */
  private async _hold(place: PiecePlace): Promise<void> {
    await this._paintQuietlyWith(place.spriteSetId)
    this._host.mapView().brushes.holdPicture(place)
  }

  /**
   * Put a sheet of the game on the open map, if it is not there yet, and paint with it: `win.add-tileset(id)`.
   * One that somebody drew brings all they drew.
   */
  async paintWith(spriteSetId: string): Promise<void> {
    const mapId = this._host.scenes.currentSceneId
    const { data, resource } = this._host.store
    const sheets = data?.spriteSets ?? []
    const offer = await this._paintQuietlyWith(spriteSetId, sheetsBehind(spriteSetId, sheets))
    if (!mapId || !offer) return
    const nameOf = ({ id }: { id: string }) => spriteSetLabel(id, resource?.spriteSets.get(id)?.data)
    const isDrawn = isDrawnSheet({ id: spriteSetId })
    const name = isDrawn ? nameOfDrawn(sheets, nameOf) : nameOf({ id: spriteSetId })
    // Translators: %s is the name of a sheet of tiles that was just put on the open map.
    const words = _('“%s” is on this map now')
    this._host.toasts.showUndoToast(
      words.replace('%s', () => name),
      offer,
    )
  }

  /**
   * The same without a word of it, for who has a picture in the hand: of the picture nothing is on the map yet.
   * "More" takes the sheet off again. Answers the way back, where the map did not have it before.
   */
  private async _paintQuietlyWith(spriteSetId: string, all = [spriteSetId]): Promise<UndoOffer | null> {
    const project = this._host.project()
    const mapId = this._host.scenes.currentSceneId
    if (!project || !mapId) return null
    const show = () => this._host.mapView().showAddedTileset(project, mapId, spriteSetId)
    return (await this._putOnMap(mapId, spriteSetId, show, all)).offer
  }

  /** Answers whether it is there, and the map has read it, with the way back where it is new; `show` comes before that. */
  private async _putOnMap(
    mapId: string,
    spriteSetId: string,
    show?: () => Promise<void>,
    all = [spriteSetId],
  ): Promise<SheetPut> {
    const { store, toasts } = this._host
    const offer = store.mapSheets.put(mapId, ...all)
    if (!store.mapSheets.has(mapId, spriteSetId)) {
      toasts.showToast(_('These pictures cannot be opened'))
      return { isThere: false, offer: null }
    }
    await show?.()
    // Or the first tap would lay nothing: the map has sheets of its own, and the picture may be newer.
    await this._host.sheetsAreRead()
    return { isThere: true, offer }
  }
}
