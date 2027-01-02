import type Gio from '@girs/gio-2.0'
import type Gtk from '@girs/gtk-4.0'
import { isCharacterEntity } from '@pixelrpg/engine'
import { promptRename } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import { installCastActions } from '../actions/cast-actions.ts'
import { installObjectActions } from '../actions/object-actions.ts'
import { installTileActions } from '../actions/tile-actions.ts'
import type { LibraryView } from '../widgets/library-view.ts'
import type { SceneEditorView } from '../widgets/scene-editor-view.ts'
import { presentMoreTilesDialog } from '../widgets/tiles/more-tiles-dialog.ts'
import type { ViewName } from './view-mode-map.ts'
import type { WindowToasts } from '../widgets/window-toasts.ts'
import type { CastController } from './cast-controller.ts'
import { sheetsBehind } from './drawn-sheets.ts'
import { copiedName, copyEntity } from './entity-copy.ts'
import { isChipInTier, type LibraryChip, openingChip } from './library-chip.ts'
import { loadLibraryPage, saveLibraryPage } from './library-page-store.ts'
import { listedSheets, type MapSheet } from './map-sheets.ts'
import type { MapPictures } from './map-pictures.ts'
import type { ObjectsController } from './objects-controller.ts'
import type { ProjectStore } from './project-store.ts'
import type { SceneNavigator } from './scene-navigator.ts'
import { loadStarterPacks } from './starter-pack-catalog.ts'
import type { ViewRouter } from './view-router.ts'

export interface LibraryVerbsHost {
  readonly window: Gtk.Widget
  readonly store: ProjectStore
  readonly scenes: Pick<SceneNavigator, 'currentSceneId'>
  readonly router: Pick<ViewRouter, 'currentView' | 'setView'>
  readonly toasts: Pick<WindowToasts, 'showToast' | 'showUndoToast'>
  libraryView(): LibraryView
  mapView(): Pick<SceneEditorView, 'loadTileset' | 'setStarterPackBusy' | 'showAddedTileset' | 'showTilesOf'>
  /** Fills the page of the characters; `null` before there is a window to fill. */
  people(): Pick<CastController, 'refresh'> | null
  /** Likewise of the things. */
  things(): Pick<ObjectsController, 'createFromTemplate' | 'refresh' | 'toggleCastMember'> | null
  pictures(): Pick<MapPictures, 'draw' | 'drawGround' | 'import' | 'paintWith' | 'pullLarger'>
  isFullView(): boolean
  /** Turn it on for a page that only Full view has, and say so. */
  turnFullViewOn(): void
  /** Go to a map with an entity in the hand. */
  placeThing(entityId: string): void
  /** The map a new thing goes on at once; `null` where nobody can put one down now. */
  mapForNewThing(): string | null
  /** Run an action of the window. */
  act(name: string, target: string): void
}

/** The ways into the Library, what its actions do there, and the sheets of the open map. */
export class LibraryVerbs {
  /** While the app and not a person picks the page. */
  private _isOpening = false

  constructor(private readonly _host: LibraryVerbsHost) {}

  private get _library(): LibraryView {
    return this._host.libraryView()
  }

  install(group: Gio.SimpleActionGroup): void {
    const hasProject = () => this._host.store.project !== null
    const showToast = (message: string) => this._host.toasts.showToast(message)
    const { castView, objectsView, tilesView } = this._library
    installCastActions(group, {
      hasProject,
      showToast,
      showCharacters: () => this.show('characters'),
      presentNewCharacter: () => castView.presentNewCharacterDialog(),
      focusCharacter: (id) => castView.focusCharacter(id),
      focusCharacterBySheet: (sheetId) => castView.focusCharacterBySheet(sheetId),
      presentNewAnimation: (sheetId) => castView.presentNewAnimationForSheet(sheetId),
      placeOnMap: (defId) => this._host.placeThing(defId),
      showAnimationMenu: (animId) => castView.popupAnimationMenu(animId),
      deleteCharacter: (id) => castView.deleteCharacter(id),
      copyCharacter: (id) => this._presentCopy('cast', id || castView.activeItemId),
    })

    installTileActions(group, {
      hasProject,
      showToast,
      showGraphics: () => this.show('graphics'),
      presentAppearanceImport: () => tilesView.presentAppearanceImportDialog(),
      presentTilesetImport: () => {
        if (this._host.router.currentView === 'map') this._host.pictures().import()
        else tilesView.presentTilesetImportDialog()
      },
      drawTiles: () => this._host.pictures().draw(),
      drawGround: () => this._host.pictures().drawGround(),
      pullLarger: () => void this._host.pictures().pullLarger(),
      presentMoreTiles: () => this._presentMoreTiles(),
      paintWithSheet: (spriteSetId) => void this._host.pictures().paintWith(spriteSetId),
      presentAddGraphics: () => tilesView.presentAddGraphicsDialog(),
      focusTileset: (id) => tilesView.focusTileset(id),
      focusAppearance: (id) => tilesView.focusAppearance(id),
      selectTileset: (spriteSetId) => this._selectTileset(spriteSetId),
      addStarterPack: (packId) => void this._addStarterPack(packId),
      editTerrains: (target) => tilesView.editTerrains(target),
    })

    installObjectActions(group, {
      hasProject,
      showToast,
      showThings: () => this.show('things'),
      presentNewThing: () => {
        this.prepare('library')
        objectsView.presentNewThing(undefined, () => {
          if (this._host.mapForNewThing() === null) this.show('things')
        })
      },
      createFromTemplate: (templateId) => this._host.things()?.createFromTemplate(templateId),
      focusObject: (id) => objectsView.focusObject(id),
      toggleCastMember: (id) => this._host.things()?.toggleCastMember(id),
      deleteThing: (id) => objectsView.deleteThing(id),
      copyThing: (id) => this._presentCopy('things', id || objectsView.activeItemId),
      placeOnMap: (defId) => this._host.placeThing(defId),
    })
  }

  /** Re-hydrate the lenses behind `view` before the router shows it. */
  prepare(view: ViewName): void {
    if (view !== 'library') return
    void this._host.people()?.refresh()
    this._host.things()?.refresh()
  }

  /**
   * The deep links' landing: `win.mode('library')` plus the chip. Goes
   * through the router (rail highlight, engine teardown) exactly like a
   * rail click, then picks the page.
   */
  show(chip: LibraryChip): void {
    this.prepare('library')
    this._host.router.setView('library')
    this.landOn(chip)
  }

  /** Show the page the Library opens on. It counts as used once somebody picks a page. */
  openPage(): void {
    const project = this._host.store.project
    const data = project?.resource.data
    if (!project || !data) return
    const last = loadLibraryPage(project.projectPath)
    this._isOpening = true
    this._library.chip = openingChip(last, data.entityLibrary ?? [], data.playerActorId, this._host.isFullView())
    this._isOpening = false
  }

  /**
   * The one way onto a Library chip from outside the header: the
   * `win.library-chip` action and every deep link. A chip the current
   * tier does not show (Graphics in Simple view) counts as a wall hit —
   * the link flips to Full view first, with the same toast-and-Undo as
   * the other reveals, and then lands. Dropping the link instead would
   * be a deep link that silently does nothing, which is the worse of
   * the two: `win.open-appearance` from tooling, `win.new-spriteset`
   * from the MCP bridge and `set_view library graphics` all arrive
   * here without a person who could read a refusal.
   */
  landOn(chip: LibraryChip): void {
    if (!isChipInTier(chip, this._host.isFullView())) this._host.turnFullViewOn()
    this._library.chip = chip
  }

  /** Another page of the Library is shown, by whoever: one that a person picked is where it opens next time. */
  pageTurned(): void {
    const path = this._host.store.project?.projectPath
    if (path && !this._isOpening) saveLibraryPage(path, this._library.chip)
  }

  /**
   * `win.select-tileset(s)` — paint from another of the active scene's
   * tilesets, as picked by a Brush-page chip. The sheets of the
   * map are handed over because they hang off the project, which the
   * scene view deliberately does not hold.
   */
  private _selectTileset(spriteSetId: string): void {
    const project = this._host.store.project
    const sceneId = this._host.scenes.currentSceneId
    if (!project || !sceneId) return
    const references = project.resource.maps.get(sceneId)?.mapData?.spriteSets
    void this._host.mapView().loadTileset(project, spriteSetId, references)
  }

  /** `win.add-tiles` — what else the open map could be painted with. */
  private _presentMoreTiles(): void {
    const project = this._host.store.project
    const mapId = this._host.scenes.currentSceneId
    if (!project || !mapId) return
    void presentMoreTilesDialog(this._host.window, project, mapId, this._sheetsOn(mapId), {
      sheet: (id) => this._host.act('add-tileset', id),
      takeOff: (id) => this._takeOffMap(mapId, id),
      onMap: () => this._sheetsOn(mapId),
      showTiles: (id) => this._showTilesOf(mapId, id),
      pack: (id) => this._host.act('add-starter-pack', id),
      import: () => this._host.pictures().import(),
      draw: () => this._host.pictures().draw(),
    })
  }

  private _sheetsOn(mapId: string): MapSheet[] {
    return listedSheets(this._host.store.mapSheets.of(mapId))
  }

  /** Of all that somebody drew, go to what lies there. */
  private _showTilesOf(mapId: string, spriteSetId: string): void {
    const onMap = this._host.store.mapSheets.of(mapId)
    const behind = sheetsBehind(spriteSetId, onMap)
    const laid = onMap.find(({ id, tiles }) => tiles > 0 && behind.includes(id))
    this._host.mapView().showTilesOf(laid?.id ?? spriteSetId)
  }

  /** Answers whether it is off now. */
  private _takeOffMap(mapId: string, spriteSetId: string): boolean {
    const name = this._sheetsOn(mapId).find(({ id }) => id === spriteSetId)?.name
    const { mapSheets } = this._host.store
    const offer = mapSheets.takeOff(mapId, ...sheetsBehind(spriteSetId, mapSheets.of(mapId)))
    // Translators: %s is the name of a sheet of tiles that was just taken off the open map.
    if (offer)
      this._host.toasts.showUndoToast(
        _('“%s” is off this map').replace('%s', () => name ?? spriteSetId),
        offer,
      )
    return offer !== null || !mapSheets.has(mapId, spriteSetId)
  }

  /**
   * `win.add-starter-pack(id)` — put a starter pack on the open scene's
   * map and paint with it. The store does the copy, the credit and the
   * map reference (each idempotent); this shows the spinner and re-points
   * the Brush page afterwards.
   */
  private async _addStarterPack(packId: string): Promise<void> {
    const project = this._host.store.project
    const sceneId = this._host.scenes.currentSceneId
    const entry = loadStarterPacks().find((e) => e.pack.id === packId)
    if (!project || !entry) return
    // No open map (the Graphics empty state), or nothing to paint with: the
    // pack joins the project only, and the Graphics view lights it up.
    if (!sceneId || entry.pack.figure) {
      this._library.tilesView.setStarterPackBusy(packId)
      try {
        const added = await this._host.store.comingSheets.addPack(entry.pack, entry.descriptorPath, null)
        if (added && entry.pack.figure) this._library.tilesView.focusAppearance(added.spriteSetId)
        else if (added) this._library.tilesView.focusTileset(added.spriteSetId)
      } finally {
        this._library.tilesView.setStarterPackBusy(null)
      }
      return
    }
    this._host.mapView().setStarterPackBusy(packId)
    try {
      const added = await this._host.store.comingSheets.addPack(entry.pack, entry.descriptorPath, sceneId)
      if (added) await this._host.mapView().showAddedTileset(project, sceneId, added.spriteSetId)
    } finally {
      this._host.mapView().setStarterPackBusy(null)
    }
  }

  /** Open the page of something that was just made. */
  showNew(id: string): void {
    const entity = this._host.store.findEntity(id)
    if (entity && isCharacterEntity(entity)) {
      this.landOn('characters')
      this._showPerson(id)
    } else this._library.objectsView.focusNewObject(id)
  }

  /** Their page is filled from the game first: it reads the sheets. */
  private _showPerson(id: string): void {
    void this._host
      .people()
      ?.refresh()
      .then(() => this._library.castView.focusCharacter(id))
  }

  /** `win.copy-character` / `win.copy-thing`: ask for the name of the second one, and show it. */
  private _presentCopy(kind: 'cast' | 'things', id: string): void {
    const store = this._host.store
    const original = store.findEntity(id)
    if (!original) return
    void promptRename(this._host.window, {
      heading: kind === 'cast' ? _('Copy character') : _('Copy thing'),
      current: copiedName(store, id, _('Copy of %s')),
      confirmLabel: _('Copy'),
    }).then((name) => {
      const made = name && copyEntity(store, id, name)
      if (!made) return
      if (kind === 'cast') this._showPerson(made.id)
      else this._library.objectsView.focusObject(made.id)
      this._host.toasts.showUndoToast(
        _('Copied “%s”').replace('%s', () => original.name),
        made.offer,
      )
    })
  }
}
