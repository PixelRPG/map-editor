import type Adw from '@girs/adw-1'
import type Gtk from '@girs/gtk-4.0'
import { isCharacterEntity } from '@pixelrpg/engine'
import type { ActionPlace, AskingPlace } from '@pixelrpg/gjs'

import type { GameView } from '../widgets/game-view.ts'
import type { LibraryView } from '../widgets/library-view.ts'
import { revealRow } from '../widgets/reveal-row.ts'
import type { SceneEditorView } from '../widgets/scene-editor-view.ts'
import type { ActionHome } from './action-asker.ts'
import { placeOf } from './find-controller.ts'
import type { CheckupLink } from './game-checkup.model.ts'
import type { LibraryChip } from './library-chip.ts'
import { holderOf, stepOf } from './link-row.ts'
import type { ProjectStore } from './project-store.ts'
import type { SceneNavigator } from './scene-navigator.ts'
import type { ViewRouter } from './view-router.ts'

export interface WaysHost {
  readonly window: Pick<Adw.ApplicationWindow, 'get_visible_dialog'>
  readonly store: Pick<ProjectStore, 'data' | 'findEntity' | 'mapDatas'>
  readonly scenes: Pick<SceneNavigator, 'currentSceneId' | 'open'>
  readonly router: Pick<ViewRouter, 'currentView' | 'setView'>
  mapView(): SceneEditorView
  libraryView(): LibraryView
  gameView(): GameView
  /** Do the action `name` of the window. */
  act(name: string, target: unknown): void
  /** Make it the chosen thing of the open map. */
  choose(placementId: string): void
  /** Nothing in the hand would paint with the next tap. */
  takeArrow(): void
  showLibrary(chip: LibraryChip): void
}

/** The ways to a thing, a character, a step or a row, from wherever somebody is. */
export class Ways {
  constructor(private readonly _host: WaysHost) {}

  /**
   * THE way to what a link is about, wherever somebody taps it: "Find", the
   * Checkup, "Used in", the texts of a language. The page opens, and the row the
   * link means is open, in sight, and has the focus.
   */
  toLink(link: CheckupLink): void {
    const { action, target, row } = link
    if (action === 'win.focus-placement' && Array.isArray(target)) {
      const [mapId, placementId] = target
      this.toPlacement(mapId, placementId, () => this._revealRow(link))
      return
    }
    // The pages of a task and an item lie on the Game page, and do not lead there by themselves.
    if (placeOf(link)?.view === 'game') this._host.router.setView('game')
    this._host.act(action.replace('win.', ''), target)
    if (row) this._revealRow(link)
  }

  /**
   * `win.focus-placement(mapId, placementId)` — land on one thing on one map:
   * chosen, marked, its page open, and nothing in the hand that would paint with
   * the next tap (REDESIGN.md § 3.4). Only once the map is up, also for the one
   * on screen: a selection is state of the ACTIVE SCENE, and one written while
   * that scene is still loading goes with it.
   */
  toPlacement(mapId: string, placementId: string, then: () => void = () => {}): void {
    const { scenes, router } = this._host
    scenes.open(mapId, () => {
      if (scenes.currentSceneId !== mapId || router.currentView !== 'map') return
      this._host.takeArrow()
      this._host.mapView().arriveAt(placementId)
      then()
    })
  }

  /** To the page of a character or a thing; nowhere when it is gone. */
  toEntity(id: string): void {
    const entity = this._host.store.findEntity(id)
    if (entity) this._host.act(isCharacterEntity(entity) ? 'open-character' : 'open-object', id)
  }

  /** Back to the page or dialog `home` names, where what asked at `place` is open. */
  toAction(home: ActionHome, place: AskingPlace, then: () => void): void {
    const { router, store } = this._host
    switch (home.kind) {
      case 'placement':
        this._host.choose(home.placementId)
        this._host.mapView().revealAction(place, then)
        return
      case 'entity': {
        const { castView, objectsView } = this._host.libraryView()
        const entity = store.findEntity(home.id)
        const isCharacter = !!entity && isCharacterEntity(entity)
        this._host.showLibrary(isCharacter ? 'characters' : 'things')
        if (isCharacter) castView.focusCharacter(home.id)
        else objectsView.focusObject(home.id)
        ;(isCharacter ? castView : objectsView).revealAction(place, then)
        return
      }
      case 'routine':
        router.setView('game')
        if (place) this._host.gameView().showRoutineAction(home.id, place, then)
        return
      case 'item':
        router.setView('game')
        if (place) this._host.gameView().showItemAction(home, place, then)
    }
  }

  private _revealRow(link: CheckupLink): void {
    const { row } = link
    const { store, router, window } = this._host
    if (!row || !store.data) return
    const { currentView } = router
    const isStillHere = () => router.currentView === currentView
    const show = () => revealRow(row, () => window.get_visible_dialog() ?? this._openPage(), isStillHere)
    const step = stepOf(holderOf(link, store.data, store.mapDatas()), row)
    if (step) {
      this._revealStep(link, step, show)
      return
    }
    if (currentView === 'map') this._host.mapView().showSheetPage('selected')
    show()
  }

  /** Show the step at `place` of what `link` has just opened. */
  private _revealStep({ action, target }: CheckupLink, place: ActionPlace, then: () => void): void {
    switch (action) {
      case 'win.focus-placement':
        this._host.mapView().revealAction(place, then)
        return
      case 'win.open-character':
        this._host.libraryView().castView.revealAction(place, then)
        return
      case 'win.open-object':
        this._host.libraryView().objectsView.revealAction(place, then)
        return
      case 'win.edit-routine':
        this._host.gameView().showRoutineAction(String(target), place, then)
        return
      case 'win.edit-item':
        this._host.gameView().revealItemAction(place, then)
    }
  }

  private _openPage(): Gtk.Widget | null {
    switch (this._host.router.currentView) {
      case 'map':
        return this._host.mapView()
      case 'library':
        return this._host.libraryView()
      case 'game':
        return this._host.gameView()
      default:
        return null
    }
  }
}
