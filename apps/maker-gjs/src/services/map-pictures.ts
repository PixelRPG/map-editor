import type Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'

import type { SceneEditorView } from '../widgets/scene-editor-view.ts'
import { presentSpriteSetImport } from '../widgets/tiles/tiles-dialogs.ts'
import type { WindowToasts } from '../widgets/window-toasts.ts'
import { drawToPaint } from './draw-to-paint.ts'
import { spriteSetLabel } from './figures.ts'
import type { HandOnMap } from './hand-on-map.ts'
import { type PullKept, pictureAt } from './keep-pull.ts'
import type { PiecePlace } from './picture-edits.ts'
import type { LoadedProject } from './project-loader.ts'
import type { ProjectStore } from './project-store.ts'
import { pullLarger } from './pull-larger.ts'
import type { SceneNavigator } from './scene-navigator.ts'

export interface MapPicturesHost {
  readonly window: Gtk.Widget
  readonly store: ProjectStore
  readonly scenes: Pick<SceneNavigator, 'currentSceneId'>
  readonly toasts: Pick<WindowToasts, 'showToast' | 'showUndoToast'>
  readonly hand: Pick<HandOnMap, 'takeReadyMade'>
  project(): LoadedProject | null
  mapView(): Pick<SceneEditorView, 'holdPicture' | 'pictureToPull' | 'readyMadeId' | 'showAddedTileset'>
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

  /** Draw a picture. */
  draw(): void {
    const { window, store, scenes } = this._host
    const mapId = scenes.currentSceneId
    void drawToPaint(store, window, (place) => {
      if (mapId === scenes.currentSceneId) void this._hold(place)
    })
  }

  /** Say how the picture in the hand gets larger, and have it in the hand as one that does. */
  async pullLarger(): Promise<void> {
    const { window, store, scenes, toasts, mapView, hand } = this._host
    const place = mapView().pictureToPull
    const mapId = scenes.currentSceneId
    if (!place) return
    const isHere = () => mapId === scenes.currentSceneId
    await pullLarger(store, window, place, {
      onKept: (kept, isPulled) => {
        const words = isPulled ? _('Now it gets as large as you pull it') : _('Now it stays as large as it is')
        const again = () => isHere() && void this._hold(place)
        toasts.showUndoToast(words, { left: () => kept.left(), undo: () => void this._takeBack(kept, again) })
        if (!isHere()) return
        if (!isPulled) again()
        else {
          void this.paintWith(place.spriteSetId).then(() => {
            const building = pictureAt(store, place)?.building
            const id = building && mapView().readyMadeId(place.spriteSetId, building.id)
            if (id) hand.takeReadyMade(id)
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
    await this.paintWith(place.spriteSetId)
    this._host.mapView().holdPicture(place)
  }

  /** Put a sheet of the game on the open map, if it is not there yet, and paint with it: `win.add-tileset(id)`. */
  async paintWith(spriteSetId: string): Promise<void> {
    const { store, scenes, toasts } = this._host
    const project = this._host.project()
    const mapId = scenes.currentSceneId
    if (!project || !mapId) return
    const offer = store.mapSheets.put(mapId, spriteSetId)
    if (!store.mapSheets.has(mapId, spriteSetId)) {
      toasts.showToast(_('These pictures cannot be opened'))
      return
    }
    await this._host.mapView().showAddedTileset(project, mapId, spriteSetId)
    if (!offer) return
    const name = spriteSetLabel(spriteSetId, project.resource.spriteSets.get(spriteSetId)?.data)
    // Translators: %s is the name of a sheet of tiles that was just put on the open map.
    const words = _('“%s” is on this map now')
    toasts.showUndoToast(
      words.replace('%s', () => name),
      offer,
    )
  }
}
