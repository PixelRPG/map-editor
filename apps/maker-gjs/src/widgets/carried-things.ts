import type Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import type Gtk from '@girs/gtk-4.0'
import { type Command, type Engine, resolvePlacementDefinition } from '@pixelrpg/engine'
import { forInput, loadPictureSheet, wordOfTile } from '@pixelrpg/gjs'
import { gettext as _, ngettext } from 'gettext'

import { installCarrying } from '../actions/carrying-actions.ts'
import {
  type CarriedHome,
  type CarriedRow,
  carriedRows,
  carryingRegistry,
  doesCarry,
  isCarried,
  type KindOf,
  setCarried,
  type TagsOf,
  whyNotCarried,
} from '../services/carried-things.ts'
import type { GroundCell } from '../services/ground-cell.ts'
import { PictureKind, pictureKind } from '../services/loose-picture.ts'
import type { MadeWithSteps } from '../services/made-with-steps.ts'
import { type PaintedPlace, placesOfPicture, thingInstead, thingMade } from '../services/painted-to-thing.ts'
import { visualOf } from '../services/entity-visuals.ts'
import type { ProjectStore } from '../services/project-store.ts'
import type { PictureRef } from '../services/sheet-users.ts'
import { searchedPicture } from '../services/starter-names.ts'
import { askWhichPainted, CarriedThingsDialog } from './carried-things-dialog.ts'
import type { SceneEditorView } from './scene-editor-view.ts'
import type { WindowToasts } from './window-toasts.ts'

export interface CarriedThingsHost {
  readonly window: Gtk.Widget
  readonly store: ProjectStore
  readonly toasts: Pick<WindowToasts, 'showUndoToast'>
  readonly madeWithSteps: Pick<MadeWithSteps, 'add'>
  engine(): Engine | null
  mapView(): Pick<SceneEditorView, 'selectedPlacementId' | 'placementNow'>
  /** Choose the thing that was just made on the open map. */
  choose(placementId: string): void
  /** Say something about the newest step of the open map, with the way back. */
  sayStep(message: string): void
  /** The game carries only because of what was just made; it goes off again with the last of it. */
  broughtCarrying(): void
}

/** What a menu says about the chosen thing. */
interface CarryChoice {
  readonly isCarried: boolean
}

/** Everything the maker offers about carrying: the list of the game, and the entries in the menus of a map. */
export class CarriedThings {
  private readonly store: ProjectStore
  private _action: Gio.SimpleAction | null = null
  private _list: CarriedThingsDialog | null = null

  constructor(private readonly host: CarriedThingsHost) {
    this.store = host.store
  }

  install(group: Gio.SimpleActionGroup): void {
    this._action = installCarrying(group, {
      presentList: () => this._present(),
      toggleChosen: () => this._toggle(),
      carryPainted: (cell, picture) => this._carryPainted(cell, picture),
    })
  }

  start(): void {
    for (const event of ['entity-library-changed', 'things-changed', 'game-systems-changed'] as const) {
      this.store.on(event, () => {
        this._list?.refresh()
        this.showChoice()
      })
    }
  }

  /** Another thing is chosen on the map, or none: the menu offers it for one that can be carried, and says whether it is. */
  showChoice(): void {
    const choice = this._choice()
    this._action?.set_enabled(choice !== null)
    this._action?.set_state(GLib.Variant.new_boolean(choice?.isCarried ?? false))
  }

  private _present(): void {
    if (!this.store.data || this._list) return
    const list = new CarriedThingsDialog({
      rows: () => this._rows(),
      pictureSheet: (id) => loadPictureSheet(this.store.resource?.spriteSets.get(id)),
      aboutPainted: forInput(this.host.window, {
        mouse: _(
          'What is only painted on a map is not in this list. Right-click it there and choose “Can be carried”.',
        ),
        finger: _('What is only painted on a map is not in this list. Hold it there and choose “Can be carried”.'),
      }),
      onCarried: (homes, on) => this._set(homes, on),
    })
    this._list = list
    list.dialog.connect('closed', () => (this._list = null))
    list.dialog.present(this.host.window)
  }

  private _rows(): readonly CarriedRow[] {
    const { data } = this.store
    return data ? carriedRows(data, this.store.mapDatas(), this._kindOf) : []
  }

  private _set(homes: readonly CarriedHome[], on: boolean): void {
    const change = setCarried(this.store, homes, on, this._tagsOf)
    if (!change) return
    const row = this._rowOf(homes)
    // A single switch that goes on is its own way back.
    if (row && on && !change.turnedOn) return
    this.host.toasts.showUndoToast(row ? wordsAboutOne(row, on) : wordsAboutMany(change.count, on), change)
  }

  private _rowOf(homes: readonly CarriedHome[]): CarriedRow | undefined {
    return this._rows().find((row) => homes.every((home) => row.homes.some((own) => isSame(own, home))))
  }

  private _chosen() {
    const view = this.host.mapView()
    const id = view.selectedPlacementId
    return id ? view.placementNow(id) : null
  }

  private _choice(): CarryChoice | null {
    const { data } = this.store
    const placement = this._chosen()
    const thing = data && placement && resolvePlacementDefinition(placement, this.store.entities())
    if (!thing || data.playerActorId === thing.id) return null
    const registry = carryingRegistry(data)
    const isOn = isCarried(thing, registry)
    const picture = visualOf(thing)
    const isPart = picture !== null && this._kindOf(picture) === PictureKind.Part
    return isOn || (!isPart && whyNotCarried(thing, registry) === null) ? { isCarried: isOn && doesCarry(data) } : null
  }

  /** A thing of the library in all its places, one that only this map has there. */
  private _toggle(): void {
    const placement = this._chosen()
    const now = this._choice()
    const mapId = this.host.engine()?.currentMapId
    if (!placement || !now || !mapId) return
    const home: CarriedHome = placement.defId
      ? { kind: 'thing', id: placement.defId }
      : { kind: 'placement', mapId, id: placement.id }
    const change = setCarried(this.store, [home], !now.isCarried, this._tagsOf)
    if (!change) return
    const row = this._rowOf([home])
    // Others that look the same on this map stay as they are.
    const places = home.kind === 'thing' ? row?.places : 1
    if (row) this.host.toasts.showUndoToast(wordsAboutOne({ ...row, places: places ?? 1 }, !now.isCarried), change)
  }

  /** Whether what is painted at `cell` of the open map can become a thing to carry. */
  offersFor(cell: GroundCell, picture: PictureRef): boolean {
    return this._placesLike(cell, picture).length > 0
  }

  private _carryPainted(cell: GroundCell, picture: PictureRef): void {
    const count = this._placesLike(cell, picture).length
    if (count === 0) return
    if (count === 1) this._makeThings(cell, picture, false)
    else askWhichPainted(this.host.window, this._nameOf(picture), count, (all) => this._makeThings(cell, picture, all))
  }

  /** The place itself first, then the others like it; none where it cannot be taken off. */
  private _placesLike(cell: GroundCell, picture: PictureRef): PaintedPlace[] {
    const engine = this.host.engine()
    const mapId = engine?.currentMapId
    const sheet = this.store.resource?.spriteSets.get(picture.spriteSetId)?.data
    if (!engine || !mapId || !sheet || this._kindOf(picture) !== PictureKind.Alone) return []
    // What was painted is only on the screen until somebody asks for it.
    engine.releaseMap(mapId)
    const map = this.store.resource?.maps.get(mapId)?.mapData
    if (!map) return []
    const isSolid = sheet.sprites.find(({ id }) => id === picture.spriteId)?.solid === true
    const places = placesOfPicture(map, picture, isSolid)
    const own = places.find(
      (one) => one.tileX === cell.tileX && one.tileY === cell.tileY && one.layerId === cell.layerId,
    )
    return own ? [own, ...places.filter((one) => one !== own)] : []
  }

  private _makeThings(cell: GroundCell, picture: PictureRef, all: boolean): void {
    // Asked again: a friend may have painted while the question was open.
    const places = this._placesLike(cell, picture).slice(0, all ? undefined : 1)
    const engine = this.host.engine()
    const map = this.store.resource?.maps.get(engine?.currentMapId ?? '')?.mapData
    if (!engine || !map || places.length === 0) return
    const run = (command: Command, partOf?: Command) => engine.executeCommand(command, undefined, partOf)
    const about = { ...picture, name: this._nameOf(picture), tags: this._tagsOf(picture) }
    const done = thingInstead(this.store, { map, places, run }, about, _)
    if (!done) return
    if (done.made) this.host.madeWithSteps.add(done.step, thingMade(this.store, done.made))
    if (done.turnedOn) this.host.broughtCarrying()
    const { name = '' } = this.store.findEntity(done.entityId) ?? {}
    const sentence = all
      ? // Translators: first the name of something that was only painted until now, like “Barrel”, then in how many places.
        _('“%s” is a thing now in %d places, and your hero can carry it')
      : _('“%s” is a thing now, and your hero can carry it')
    this.host.sayStep(sentence.replace('%d', String(places.length)).replace('%s', () => name))
    if (!all) this.host.choose(done.placementIds[0])
  }

  private readonly _tagsOf: TagsOf = (picture) => searchedPicture(this.store.resource, picture)?.tags ?? []

  private readonly _kindOf: KindOf = (picture) => {
    const sheet = this.store.resource?.spriteSets.get(picture.spriteSetId)?.data
    return sheet ? pictureKind(sheet, picture.spriteId, this._tagsOf(picture)) : PictureKind.Alone
  }

  private _nameOf(picture: PictureRef): string {
    return wordOfTile(searchedPicture(this.store.resource, picture) ?? {}) ?? _('Something to carry')
  }
}

const isSame = (a: CarriedHome, b: CarriedHome): boolean =>
  a.kind === b.kind && a.id === b.id && (a.kind === 'thing' || (b.kind === 'placement' && a.mapId === b.mapId))

function wordsAboutMany(count: number, on: boolean): string {
  const words = on
    ? ngettext('%d more thing can be carried now', '%d more things can be carried now', count)
    : ngettext('%d thing stays where it is now', '%d things stay where they are now', count)
  return words.replace('%d', String(count))
}

function wordsAboutOne({ thing, places, isLater }: CarriedRow, on: boolean): string {
  const sentence = () => {
    if (!on) return _('“%s” stays where it is now')
    // Translators: %s is a chest or a barrel with something in it, for example.
    if (isLater) return _('“%s” can be carried once it is open or used')
    // Translators: first the name of a thing, then a number: it stands in so many places, and in all of them it can be carried.
    if (places > 1) return _('“%s” can be carried now, in all %d places')
    return _('“%s” can be carried now')
  }
  return sentence()
    .replace('%d', String(places))
    .replace('%s', () => thing.name || thing.id)
}
