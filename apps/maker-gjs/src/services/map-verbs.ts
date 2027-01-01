import type Gio from '@girs/gio-2.0'
import type Gtk from '@girs/gtk-4.0'
import { GdkSpriteSetResource, promptRename } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import { installMapVerbs, type MapVerbActions } from '../actions/map-actions.ts'
import type { AtlasView } from '../widgets/atlas-view.ts'
import type { WindowToasts } from '../widgets/window-toasts.ts'
import { confirmMapDelete, type NewMapRequest, presentNewMapDialog } from '../widgets/world/map-dialogs.ts'
import { choiceOfSheet, choicesOfPacks, type TilesetChoice } from '../widgets/world/tileset-choice.ts'
import type { MapLists } from './map-lists.ts'
import type { ProjectStore } from './project-store.ts'
import type { SceneNavigator } from './scene-navigator.ts'
import { loadTilesetPacks } from './starter-pack-catalog.ts'
import type { UndoOffer } from './undo-toasts.ts'

/** The size of a map that is made without the dialog. */
const SMALL = { columns: 20, rows: 14 }

export interface MapVerbsHost {
  readonly window: Gtk.Widget
  readonly store: ProjectStore
  readonly scenes: SceneNavigator
  readonly toasts: Pick<WindowToasts, 'showToast'>
  readonly lists: Pick<MapLists, 'ready'>
  atlas(): Pick<AtlasView, 'focusScene' | 'showReturned'>
  isFullView(): boolean
  /** Whether maps may come, go or be copied now. `false` has said why. */
  mayChangeMaps(): boolean
  /** The names of who has this map open. */
  visitors(mapId: string): string[]
  reportDeleted(name: string, offer: UndoOffer): void
}

/** Make a map, and rename, copy, delete or start on the one that is selected on the World page. */
export class MapVerbs {
  private _actions: MapVerbActions | null = null
  private _newMapId: string | null = null

  constructor(private readonly _host: MapVerbsHost) {}

  install(group: Gio.SimpleActionGroup): void {
    this._actions = installMapVerbs(group, {
      hasProject: () => this._host.store.project !== null,
      showToast: (message) => this._host.toasts.showToast(message),
      presentNewMap: () => void this.presentNew(),
      createMapWith: (name, spriteSetId, floorSpriteId) => void this._createWith(name, spriteSetId, floorSpriteId),
      presentRenameMap: () => this._presentRename(),
      presentDuplicateMap: () => this._presentCopy(),
      confirmDeleteMap: () => this._confirmDelete(),
      startHere: () => this._startHere(),
    })
  }

  /** The map the verbs act on. */
  get selected(): { readonly id: string; readonly name: string } | null {
    const { scenes } = this._host
    return scenes.selectedAtlasSceneId ? scenes.getScene(scenes.selectedAtlasSceneId) : null
  }

  /** The World page says which map is selected. */
  picked(mapId: string | null): void {
    this._host.scenes.selectedAtlasSceneId = mapId
    this.refresh()
  }

  /** Select a map on the World page. */
  select(mapId: string): void {
    this._host.atlas().focusScene(mapId)
    this.picked(mapId)
  }

  /**
   * A verb without a map is insensitive, not a toast after the fact. The last
   * map cannot go, and the game cannot start anew on the map it starts on.
   */
  refresh(): void {
    if (!this._actions) return
    const { scenes, store } = this._host
    const { selected } = this
    const { renameMap, duplicateMap, deleteMap, startMap } = this._actions
    renameMap.set_enabled(selected !== null)
    duplicateMap.set_enabled(selected !== null)
    deleteMap.set_enabled(selected !== null && scenes.scenes.length > 1)
    startMap.set_enabled(selected !== null && store.maps.startMapId() !== selected.id)
  }

  /** Whether the map that is up now was just made here. It is new only once. */
  takeNew(mapId: string): boolean {
    const isNew = this._newMapId === mapId
    this._newMapId = null
    return isNew
  }

  /** `goOn`: what a door does with the map it asked for, instead of opening it. */
  async presentNew(goOn?: (mapId: string) => void): Promise<void> {
    if (!this._host.mayChangeMaps()) return
    const { store, scenes, window } = this._host
    const refs = store.data?.spriteSets ?? []
    const found = await Promise.all(refs.map((ref) => this._tilesetChoice(ref.id)))
    const tilesets = found.filter((choice) => choice !== null)
    // Preselect what the open map (else the start map) already paints with.
    const reference = store.mapDatas().find(({ id }) => id === (scenes.currentSceneId ?? store.maps.startMapId()))
    const selectedTilesetId = reference?.spriteSets?.find((r) => tilesets.some((t) => t.id === r.id))?.id ?? null
    presentNewMapDialog(
      window,
      {
        suggestedName: store.maps.suggestMapName(_('Map %d')),
        // Three named sizes are the whole choice a child has to make.
        fullView: this._host.isFullView(),
        tilesets: [...tilesets, ...choicesOfPacks(new Set(refs.map(({ id }) => id)))],
        selectedTilesetId,
      },
      (request) => void this.create(request, goOn),
    )
  }

  /**
   * Make the map and open it, once both lists of maps know it.
   *
   * Tiles the game does not have yet come first: a peer needs the sheet
   * before the map that is painted with it. No tiles, no map: its ground
   * would show nothing.
   */
  async create(
    { name, size, ground }: NewMapRequest,
    goOn = (mapId: string) => {
      this._newMapId = mapId
      this._host.scenes.open(mapId)
    },
  ): Promise<void> {
    const { store, lists } = this._host
    const { project } = store
    const pack = loadTilesetPacks().find(({ pack }) => pack.id === ground?.spriteSetId)
    // `isShown`: the map shows that it worked, but a failure is said.
    const isThere = !pack || (await store.comingSheets.addPack(pack.pack, pack.descriptorPath, null, { isShown: true }))
    if (!isThere || store.project !== project) return
    const id = store.maps.createMap(name, size, _('Ground'), ground)
    if (id) void lists.ready.then(() => goOn(id))
  }

  private async _createWith(name: string, spriteSetId: string, floorSpriteId: number): Promise<void> {
    if (!this._host.mayChangeMaps()) return
    const isInGame = this._host.store.data?.spriteSets.some(({ id }) => id === spriteSetId)
    const set = isInGame
      ? await this._tilesetChoice(spriteSetId)
      : choicesOfPacks(new Set()).find(({ id }) => id === spriteSetId)
    if (!set) return
    const ground = { spriteSetId: set.id, floorSpriteId: floorSpriteId >= 0 ? floorSpriteId : undefined }
    await this.create({ name, size: SMALL, ground })
  }

  /** A sheet of the game to paint a new map with; `null` for figures and clothes, or when it cannot be read. */
  private async _tilesetChoice(spriteSetId: string): Promise<TilesetChoice | null> {
    try {
      const engineSet = await this._host.store.resource?.getSpriteSet(spriteSetId)
      if (!engineSet || (engineSet.data.kind ?? 'tileset') !== 'tileset') return null
      return choiceOfSheet(spriteSetId, await GdkSpriteSetResource.fromEngineResource(engineSet))
    } catch (error) {
      console.warn('[MapVerbs] Tileset preview failed:', error)
      return null
    }
  }

  private _presentRename(): void {
    const { selected } = this
    if (!selected) return
    void promptRename(this._host.window, { heading: _('Rename map'), current: selected.name }).then((name) => {
      if (name) this._host.store.maps.renameMap(selected.id, name)
    })
  }

  /** The copy is not opened, that would lose the place on the World page: its card is shown there. */
  private _presentCopy(): void {
    const { selected } = this
    if (!selected || !this._host.mayChangeMaps()) return
    const { store, lists, window } = this._host
    const current = store.maps.suggestDuplicateName(selected.id, _('Copy of %s'))
    void promptRename(window, { heading: _('Copy map'), current, confirmLabel: _('Copy') }).then((name) => {
      const id = name && store.maps.duplicateMap(selected.id, name)
      if (!id) return
      void lists.ready.then(() => {
        this.select(id)
        this._host.atlas().showReturned(id)
      })
    })
  }

  /** The question names the maps with doors that break, and who is on the map. */
  private _confirmDelete(): void {
    const { selected } = this
    if (!selected || !this._host.mayChangeMaps()) return
    const { store, window, visitors, reportDeleted } = this._host
    const { id, name } = selected
    confirmMapDelete(window, { name, doorsOn: store.maps.mapsLeadingTo(id), visitors: visitors(id) }, () => {
      const offer = store.maps.removeMap(id)
      if (offer) reportDeleted(name, offer)
    })
  }

  private _startHere(): void {
    const { selected } = this
    if (!selected || !this._host.store.maps.setStartMap(selected.id)) return
    this._host.toasts.showToast(_('The game now starts on “%s”').replace('%s', () => selected.name))
  }
}
