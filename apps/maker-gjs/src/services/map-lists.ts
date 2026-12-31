import type Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import { SEARCHABLE_FROM } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import type { AtlasView } from '../widgets/atlas-view.ts'
import type { SceneEditorView } from '../widgets/scene-editor-view.ts'
import type { WindowToasts } from '../widgets/window-toasts.ts'
import { FriendsMaps, type MapDeed } from './friends-maps.ts'
import { asChosen, type ListMemory } from './list-order.ts'
import { buildAtlasWorld, type LoadedProject } from './project-loader.ts'
import type { ProjectStore, ProjectStoreEvents } from './project-store.ts'
import type { SceneNavigator } from './scene-navigator.ts'

/** One rebuild for a burst of edits. */
const CALM_MS = 500

export interface MapListsHost {
  readonly store: Pick<ProjectStore, 'on' | 'project' | 'thingsChanged'>
  readonly scenes: Pick<SceneNavigator, 'currentSceneId' | 'forget' | 'getScene' | 'scenes' | 'setScenes'>
  readonly toasts: Pick<WindowToasts, 'isUp' | 'showFriendsDeed' | 'showToast'>
  readonly memory: ListMemory
  atlas(): Pick<AtlasView, 'setWorld'>
  mapView(): Pick<SceneEditorView, 'setMaps'>
  /** The page that is open. */
  page(): string | null
  /** Who builds along, as well as it is known. */
  friend(): string
  leaveMap(): void
  /** The World page has the maps as they are now. */
  worldShown(): void
  /** The list beside the open map has them. */
  listShown(): void
  /** A map came or went, and both lists know it. */
  mapsChanged(change: ProjectStoreEvents['maps-changed']): void
}

/** The maps of the game on the World page and beside the open map, kept up with the store. */
export class MapLists {
  /** A map was edited since the World page last read the maps: its cards and doors are out of date. */
  private _isStale = false
  private _timer = 0
  private _following: Promise<void> = Promise.resolve()
  private _deedToast: Adw.Toast | null = null
  private readonly _friendsMaps = new FriendsMaps(() => this._host.toasts.isUp(this._deedToast))

  constructor(private readonly _host: MapListsHost) {}

  /** Call it after everybody else listens to the store: they still have to find a deleted map open. */
  start(): void {
    this._host.store.on('maps-changed', (change) => {
      this._following = this._follow(change)
    })
  }

  /**
   * Once a map that was just made can be opened. The store says the same to
   * everybody, so who asked for the map waits here to go on with it.
   */
  get ready(): Promise<void> {
    return this._following
  }

  /** Something on a map changed. */
  mapEdited(): void {
    this._isStale = true
    if (this._timer || !this._isWorldOpen) return
    this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, CALM_MS, () => {
      this._timer = 0
      if (this._isWorldOpen) this.catchUp()
      return GLib.SOURCE_REMOVE
    })
  }

  /** Read the maps again if something on them changed since. */
  catchUp(): void {
    if (this._isStale) this.refresh()
  }

  /** Read the maps again, for both lists. */
  refresh(): void {
    this._isStale = false
    const { project } = this._host.store
    if (!project) return
    Object.assign(project, buildAtlasWorld(project.resource))
    this._host.scenes.setScenes(project.scenes)
    this.showWorld(project)
    this._host.worldShown()
    this.showList()
  }

  stop(): void {
    if (this._timer) GLib.source_remove(this._timer)
    this._timer = 0
  }

  showWorld({ scenes, teleports, resource, projectPath }: LoadedProject): void {
    this._host.atlas().setWorld(scenes, teleports, resource, projectPath)
  }

  showList(): void {
    const { store, scenes, memory } = this._host
    const sceneId = scenes.currentSceneId
    if (!store.project || !sceneId) return
    // As the list of the World stands, not by last use as in the search: every map stays where one found it.
    const maps = asChosen(scenes.scenes, 'maps', memory, SEARCHABLE_FROM)
    this._host.mapView().setMaps(maps, sceneId, store.project.resource)
    this._host.listShown()
  }

  private get _isWorldOpen(): boolean {
    return this._host.page() === 'world'
  }

  private async _follow(change: ProjectStoreEvents['maps-changed']): Promise<void> {
    const { store, toasts } = this._host
    const { project } = store
    if (!project) return
    const { added, removed } = change
    const friend = change.byPeer ? this._host.friend() : null
    if (added) {
      try {
        await project.resource.loadMap(added)
      } catch (error) {
        console.warn('[MapLists] Failed to load the new map:', error)
        toasts.showToast(_('Failed to load map'))
      }
    }
    if (removed) {
      project.editHistories.forget(removed)
      this._drop(removed, friend)
    }
    this.refresh()
    if (added) this._tell(friend, change.isBack ? 'back' : 'added', added, this._nameOf(added))
    // Only now what stands on an added map is known.
    store.thingsChanged()
    this._host.mapsChanged(change)
  }

  /** Nobody can stay on a map that is gone. */
  private _drop(mapId: string, friend: string | null): void {
    const { scenes } = this._host
    const wasHere = this._host.page() === 'map' && scenes.currentSceneId === mapId
    const name = this._nameOf(mapId)
    scenes.forget(mapId)
    if (wasHere) this._host.leaveMap()
    this._tell(friend, 'deleted', mapId, name)
  }

  /** On the World page a card comes or goes by itself; elsewhere nobody sees it. */
  private _tell(friend: string | null, deed: MapDeed, mapId: string, name: string): void {
    if (friend === null || !this._isWorldOpen) return
    this._deedToast = this._host.toasts.showFriendsDeed(this._friendsMaps.tell(friend, deed, mapId, name))
  }

  private _nameOf(mapId: string): string {
    return this._host.scenes.getScene(mapId)?.name ?? mapId
  }
}
