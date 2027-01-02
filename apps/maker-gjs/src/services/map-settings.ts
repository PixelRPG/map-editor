import type Gio from '@girs/gio-2.0'
import type Gtk from '@girs/gtk-4.0'
import { boundsAfter, boundsOf, type Command, type MapMood, type SideChange } from '@pixelrpg/engine'
import {
  MapPreview,
  moodName,
  presentMoodPicker,
  presentMusicPicker,
  soundDisplayName,
  terrainLabel,
} from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import { installMapSettings } from '../actions/map-actions.ts'
import type { AtlasView } from '../widgets/atlas-view.ts'
import type { SceneEditorView } from '../widgets/scene-editor-view.ts'
import type { WindowToasts } from '../widgets/window-toasts.ts'
import { groundsFor, presentGrounds } from '../widgets/world/ground-choice.ts'
import { sizeText } from '../widgets/world/map-dialogs.ts'
import { type MapSizeAnswer, presentMapSizeDialog } from '../widgets/world/map-size-dialog.ts'
import { edgesThatStay, layGround } from './map-ground.ts'
import type { MapPlaces } from './map-places.ts'
import { cutCheck } from './map-size.ts'
import { chooseMapMood, turnMoodsOn } from './mood-edit.ts'
import type { NewThings } from './new-things.ts'
import type { OwnRun } from './own-run.ts'
import type { ProjectStore } from './project-store.ts'
import type { SceneNavigator } from './scene-navigator.ts'
import type { PictureRef } from './sheet-users.ts'
import type { UndoOffer } from './undo-toasts.ts'

export interface MapSettingsHost {
  readonly window: Gtk.Widget
  readonly store: ProjectStore
  readonly scenes: Pick<SceneNavigator, 'currentSceneId' | 'scenes'>
  readonly places: Pick<MapPlaces, 'ordered'>
  readonly toasts: Pick<WindowToasts, 'showToast' | 'showUndoToast'>
  atlas(): Pick<AtlasView, 'refreshMood' | 'refreshMusic'>
  mapView(): Pick<SceneEditorView, 'setMoodName' | 'setMusicName' | 'syncZoneDialog'>
  /** The page that is open. */
  page(): string | null
  /** The map that is selected on the World page, whatever page is open. */
  selected(): { readonly id: string } | null
  /** Whether something has to wait because a run is played on the maps, here or from another device. It says so then. */
  run(): Pick<OwnRun, 'waitsForStop' | 'waitsForTools'> & { readonly building: Pick<OwnRun['building'], 'who'> }
  newThings(): Pick<NewThings, 'reportSystemTurnedOn'>
  /** Put down what the pencil is drawing just now. */
  finishStroke(): void
}

/** The music, the mood, the ground and the size of a map: choose them, take them back, and say them over the open map. */
export class MapSettings {
  constructor(private readonly _host: MapSettingsHost) {}

  install(group: Gio.SimpleActionGroup): void {
    installMapSettings(group, {
      presentMapMusic: () => this._presentMusic(),
      presentMapSize: () => this._presentSize(),
      presentMapGround: () => void this._presentGround(),
      presentMapMood: (mapId) => this._presentMood(mapId),
    })
  }

  start(): void {
    const { store } = this._host
    store.on('map-music-changed', ({ mapId }) => {
      this._host.atlas().refreshMusic(mapId)
      this._sayMusic()
    })
    store.on('sounds-changed', () => this._sayMusic())
    // Both change what a mood row says: an area shows the mood of its map, and that moods are off.
    for (const event of ['map-mood-changed', 'game-systems-changed'] as const) {
      store.on(event, () => {
        this._host.atlas().refreshMood()
        this._sayMood()
        this._host.mapView().syncZoneDialog()
      })
    }
  }

  /** Say the music and the mood of the open map in the menu over it. */
  say(): void {
    this._sayMusic()
    this._sayMood()
  }

  /** Give a map its music, or none with an empty id, and offer the way back. */
  chooseMusic(mapId: string, soundId: string): void {
    const { store, toasts } = this._host
    if (this._host.run().waitsForTools()) {
      this._host.atlas().refreshMusic(mapId)
      return
    }
    const previous = store.maps.mapMusic(mapId)
    const volume = previous?.volume
    const music = soundId ? { soundId, ...(volume !== undefined ? { volume } : {}) } : null
    if (!store.maps.setMapMusic(mapId, music)) return
    toasts.showUndoToast(_('Music changed'), {
      undo: () => void store.maps.setMapMusic(mapId, previous),
      left: () => JSON.stringify(store.maps.mapMusic(mapId)),
    })
  }

  chooseMood(mapId: string, mood: MapMood | null): void {
    const { store, toasts } = this._host
    if (this._host.run().waitsForTools()) {
      this._host.atlas().refreshMood()
      return
    }
    const made = chooseMapMood(store, mapId, mood)
    if (!made) return
    if (made.turnedOn && this._isForNextRun) this._sayForNextRun(mood, made.offer)
    // The map one builds on stays bright, and nothing on it says why.
    else if (mood && mood !== 'clear') {
      // Translators: %s is a mood of a map, such as "Cave".
      const words = _('You see “%s” when you play. Here it stays bright.')
      toasts.showUndoToast(
        words.replace('%s', () => moodName(mood)),
        made.offer,
      )
    } else toasts.showUndoToast(_('Mood changed'), made.offer)
  }

  /** An area got a mood. That is a step of the undo stack of the map, so the way back here takes back only the switch. */
  zoneMoodChosen(mood: MapMood): void {
    const offer = turnMoodsOn(this._host.store, mood)
    if (!offer) return
    if (this._isForNextRun) this._sayForNextRun(mood, offer)
    else this._host.newThings().reportSystemTurnedOn(_('Mood'), offer)
  }

  /** The first mood of a game switches moods on, which a run that goes on does not take. */
  private get _isForNextRun(): boolean {
    return this._host.run().building.who === 'with-friends'
  }

  private _sayForNextRun(mood: MapMood | null, offer: UndoOffer): void {
    // Translators: %s is a mood of a map, such as "Cave".
    const words = _('Your friends will see “%s” in the next game.').replace('%s', () => moodName(mood))
    this._host.toasts.showUndoToast(words, offer)
  }

  /** `loss`: what the person was told would go. */
  resize(mapId: string, { change, loss }: MapSizeAnswer): void {
    if (this._host.run().waitsForStop()) return
    const { store, toasts } = this._host
    const resource = store.resource?.maps.get(mapId)
    if (!resource?.mapData || !store.data) return
    // Somebody else may have worked on the map meanwhile: never take more than was said.
    resource.syncShadowToMapData()
    const bounds = boundsAfter(resource.mapData, change)
    const now = cutCheck(resource.mapData, store.data, store.mapDatas())(bounds)
    if (now.block || JSON.stringify(now.loss) !== JSON.stringify(loss)) {
      this._presentSize(change)
      return
    }
    const step = store.resizeMap(mapId, bounds)
    if (!step) {
      toasts.showToast(_('The size stayed as it was.'))
      return
    }
    toasts.showUndoToast(
      _('The map now has %s tiles').replace('%s', () => sizeText(bounds)),
      this._wayBack(mapId, step),
    )
  }

  /** Lay another ground on the open map, and offer the way back. */
  layGround(mapId: string, ground: PictureRef): void {
    if (this._host.run().waitsForStop()) return
    const { store, toasts } = this._host
    this._host.finishStroke()
    const step = layGround(store, mapId, ground)
    if (!step) return
    const map = store.resource?.maps.get(mapId)
    const edged = (map ? edgesThatStay(map) : []).map(terrainLabel).join(', ')
    // Translators: %s is a ground with an edge drawn around it, such as "Water", or several of them: "Water, Pond".
    const words = edged ? _('New ground. The edge stays as it was: %s').replace('%s', () => edged) : _('New ground')
    toasts.showUndoToast(words, this._wayBack(mapId, step))
  }

  private _wayBack(mapId: string, step: Command): UndoOffer {
    const { store, toasts } = this._host
    return {
      undo: () => {
        if (this._host.run().waitsForStop()) return
        if (!store.undoStep(mapId, step)) toasts.showToast(_('Somebody has built there since, so it stays.'))
      },
      left: () => store.isNewestStep(mapId, step),
    }
  }

  /** The map on the screen; `null` on every other page. */
  private get _shown(): string | null {
    return this._host.page() === 'map' ? this._host.scenes.currentSceneId : null
  }

  private _sayMusic(): void {
    const { store } = this._host
    const open = this._host.scenes.currentSceneId
    if (!open) return
    const { sounds } = store.soundOptions()
    const name = soundDisplayName(sounds ?? [], store.maps.mapMusic(open)?.soundId ?? '', _('Missing sound'))
    this._host.mapView().setMusicName(name)
  }

  private _sayMood(): void {
    const open = this._host.scenes.currentSceneId
    if (open) this._host.mapView().setMoodName(moodName(this._host.store.maps.mapMood(open)))
  }

  /** Right over the open map, so only there. */
  private _presentMusic(): void {
    const { store, window } = this._host
    const shown = this._shown
    if (!shown) return
    presentMusicPicker(window, store.soundOptions(), store.maps.mapMusic(shown)?.soundId ?? '', (soundId) =>
      this.chooseMusic(shown, soundId),
    )
  }

  /** Over any page, because its pictures show the map. */
  private _presentMood(id: string): void {
    const { store, scenes, places, window } = this._host
    const { project } = store
    const chosen = this._host.page() === 'world' ? this._host.selected()?.id : null
    const mapId = id || this._shown || chosen || places.ordered(scenes.scenes)[0]?.id
    const data = mapId ? project?.resource.maps.get(mapId)?.mapData : undefined
    if (!project || !mapId || !data || this._host.run().waitsForTools()) return
    presentMoodPicker(
      window,
      {
        map: () => ({ resource: project.resource, mapId }),
        ofZone: false,
        placeName: () => data.name,
        onPick: (mood) => {
          if (store.project === project) this.chooseMood(mapId, mood)
        },
      },
      store.maps.mapMood(mapId),
    )
  }

  /** Over the open map alone, where one sees at once what it is like. */
  private async _presentGround(): Promise<void> {
    const { store, window, toasts } = this._host
    const mapId = this._shown
    if (!mapId || this._host.run().waitsForStop()) return
    this._host.finishStroke()
    const grounds = await groundsFor(store, mapId)
    // The pictures take a moment.
    if (!grounds || this._shown !== mapId) return
    if ('problem' in grounds) toasts.showToast(grounds.problem)
    else presentGrounds(window, grounds, (ground) => this.layGround(mapId, ground))
  }

  /** The open map in the editor, the selected one everywhere else. */
  private _presentSize(change?: SideChange): void {
    const { store, window } = this._host
    if (this._host.run().waitsForStop()) return
    const isOpen = this._host.page() === 'map'
    const { project, data } = store
    const mapId = isOpen ? this._shown : this._host.selected()?.id
    const resource = mapId ? project?.resource.maps.get(mapId) : undefined
    if (!project || !data || !mapId || !resource?.mapData) return
    if (isOpen) this._host.finishStroke()
    resource.syncShadowToMapData()
    const map = resource.mapData
    const check = cutCheck(map, data, store.mapDatas())
    const preview = new MapPreview()
    void preview.setFromResource(project.resource, mapId)
    presentMapSizeDialog(window, { name: map.name, map: boundsOf(map), preview, change, check }, (answer) => {
      if (store.project === project) this.resize(mapId, answer)
    })
  }
}
