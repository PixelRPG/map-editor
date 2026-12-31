import type Gtk from '@girs/gtk-4.0'
import { type Command, type Engine, type ObjectPlacement, resolvePlacementDefinition } from '@pixelrpg/engine'
import { forInput, loadPictureSheet, wordOfTile } from '@pixelrpg/gjs'
import { gettext as _, ngettext } from 'gettext'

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
import { type PaintedPlace, placesOfPicture, thingInstead, ThingsMade } from '../services/painted-to-thing.ts'
import { visualOf } from '../services/entity-visuals.ts'
import type { ProjectStore } from '../services/project-store.ts'
import type { PictureRef } from '../services/sheet-users.ts'
import { searchedPicture } from '../services/starter-names.ts'
import type { UndoOffer } from '../services/undo-toasts.ts'
import { askWhichPainted, CarriedThingsDialog } from './carried-things-dialog.ts'

/** The window's side of it. */
export interface CarriedThingsHost {
  /** The map that is open to be built on; `null` on any other page. */
  map(): { readonly mapId: string; readonly engine: Engine } | null
  /** The thing that is chosen on that map, as it is now. */
  chosen(): ObjectPlacement | null
  /** Choose the thing that was just made there. */
  choose(placementId: string): void
  /** Whether the menu of the chosen thing offers it, and as what; `null` for one that cannot be carried. */
  showChoice(choice: CarryChoice | null): void
  sayWithUndo(message: string, offer: UndoOffer): void
  /** The same about the newest step of the map. */
  sayStep(message: string): void
  /** The game carries only because of what was just made; it goes off again with the last of it. */
  broughtCarrying(): void
}

/** What a menu says about the chosen thing. */
export interface CarryChoice {
  readonly isCarried: boolean
}

/** Everything the maker offers about carrying: the list of the game, and the entries in the menus of a map. */
export class CarriedThings {
  private readonly _made: ThingsMade
  private _list: CarriedThingsDialog | null = null

  constructor(
    private readonly window: Gtk.Widget,
    private readonly store: ProjectStore,
    private readonly host: CarriedThingsHost,
  ) {
    this._made = new ThingsMade(store)
  }

  /** `win.carried-things`. */
  present(): void {
    if (!this.store.data || this._list) return
    const list = new CarriedThingsDialog({
      rows: () => this._rows(),
      pictureSheet: (id) => loadPictureSheet(this.store.resource?.spriteSets.get(id)),
      aboutPainted: forInput(this.window, {
        mouse: _(
          'What is only painted on a map is not in this list. Right-click it there and choose “Can be carried”.',
        ),
        finger: _('What is only painted on a map is not in this list. Hold it there and choose “Can be carried”.'),
      }),
      onCarried: (homes, on) => this._set(homes, on),
    })
    this._list = list
    list.dialog.connect('closed', () => (this._list = null))
    list.dialog.present(this.window)
  }

  /** The game is another now. */
  refresh(): void {
    this._list?.refresh()
    this.showChoice()
  }

  /** Another thing is chosen on the map, or none. */
  showChoice(): void {
    this.host.showChoice(this._choice())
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
    this.host.sayWithUndo(row ? wordsAboutOne(row, on) : wordsAboutMany(change.count, on), change)
  }

  private _rowOf(homes: readonly CarriedHome[]): CarriedRow | undefined {
    return this._rows().find((row) => homes.every((home) => row.homes.some((own) => isSame(own, home))))
  }

  private _choice(): CarryChoice | null {
    const { data } = this.store
    const placement = this.host.chosen()
    const thing = data && placement && resolvePlacementDefinition(placement, this.store.entities())
    if (!thing || data.playerActorId === thing.id) return null
    const registry = carryingRegistry(data)
    const isOn = isCarried(thing, registry)
    const picture = visualOf(thing)
    const isPart = picture !== null && this._kindOf(picture) === PictureKind.Part
    return isOn || (!isPart && whyNotCarried(thing, registry) === null) ? { isCarried: isOn && doesCarry(data) } : null
  }

  /** `win.carry-placement`: a thing of the library in all its places, one that only this map has there. */
  toggle(): void {
    const placement = this.host.chosen()
    const now = this._choice()
    const mapId = this.host.map()?.mapId
    if (!placement || !now || !mapId) return
    const home: CarriedHome = placement.defId
      ? { kind: 'thing', id: placement.defId }
      : { kind: 'placement', mapId, id: placement.id }
    const change = setCarried(this.store, [home], !now.isCarried, this._tagsOf)
    if (!change) return
    const row = this._rowOf([home])
    // Others that look the same on this map stay as they are.
    const places = home.kind === 'thing' ? row?.places : 1
    if (row) this.host.sayWithUndo(wordsAboutOne({ ...row, places: places ?? 1 }, !now.isCarried), change)
  }

  /** Whether what is painted at `cell` of the open map can become a thing to carry. */
  offersFor(cell: GroundCell, picture: PictureRef): boolean {
    return this._placesLike(cell, picture).length > 0
  }

  /** `win.carry-tile`. */
  carryPainted(cell: GroundCell, picture: PictureRef): void {
    const count = this._placesLike(cell, picture).length
    if (count === 0) return
    if (count === 1) this._makeThings(cell, picture, false)
    else askWhichPainted(this.window, this._nameOf(picture), count, (all) => this._makeThings(cell, picture, all))
  }

  /** The place itself first, then the others like it; none where it cannot be taken off. */
  private _placesLike(cell: GroundCell, picture: PictureRef): PaintedPlace[] {
    const { mapId, engine } = this.host.map() ?? {}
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
    const { mapId = '', engine } = this.host.map() ?? {}
    const map = this.store.resource?.maps.get(mapId)?.mapData
    if (!engine || !map || places.length === 0) return
    const run = (command: Command, partOf?: Command) => engine.executeCommand(command, undefined, partOf)
    const about = { ...picture, name: this._nameOf(picture), tags: this._tagsOf(picture) }
    const done = thingInstead(this.store, { map, places, run }, about, _)
    if (!done) return
    if (done.made) this._made.made(done.step, done.made)
    if (done.turnedOn) this.host.broughtCarrying()
    const { name = '' } = this.store.findEntity(done.entityId) ?? {}
    const sentence = all
      ? // Translators: first the name of something that was only painted until now, like “Barrel”, then in how many places.
        _('“%s” is a thing now in %d places, and your hero can carry it')
      : _('“%s” is a thing now, and your hero can carry it')
    this.host.sayStep(sentence.replace('%d', String(places.length)).replace('%s', () => name))
    if (!all) this.host.choose(done.placementIds[0])
  }

  /** An undo or redo of the open map is about to happen, or has. */
  beforeRedo(step: Command | null): void {
    this._made.beforeRedo(step)
  }

  undone(step: Command | null): void {
    this._made.undone(step)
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
