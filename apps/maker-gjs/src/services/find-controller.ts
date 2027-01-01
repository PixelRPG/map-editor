import GLib from '@girs/glib-2.0'
import type Gtk from '@girs/gtk-4.0'
import { isCharacterEntity, itemPicture } from '@pixelrpg/engine'
import { mapPicture, moodName } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import { FindInGame } from '../widgets/find/find-dialog.ts'
import { type FoundSetting, GameIndex, linkOf, type PlaceOnMap, placesOnMaps } from './find-in-game.model.ts'
import { type FindPlace, FindReturn } from './find-return.ts'
import type { CheckupLink } from './game-checkup.model.ts'
import type { GameSection } from './game-section.ts'
import type { LibraryChip } from './library-chip.ts'
import { pictureOptions } from './picture-options.ts'
import type { ProjectStore } from './project-store.ts'

/** All that is needed to come back to where somebody searched. */
export interface FindOrigin extends FindPlace {
  readonly selection: readonly string[]
  readonly chip: LibraryChip
  readonly section: GameSection
}

export interface FindControllerHost {
  readonly window: Gtk.Widget
  readonly store: ProjectStore
  origin(): FindOrigin | null
  selection(): readonly string[]
  mapOrder(): readonly string[]
  activate(link: CheckupLink): void
  goBack(origin: FindOrigin): void
  /** The page in front has no button that leads back. */
  offerBack(origin: FindOrigin): { dismiss(): void } | null
}

/** Where `link` leads. */
export function placeOf({ action, target }: CheckupLink): FindPlace | null {
  switch (action) {
    case 'win.focus-placement':
      return Array.isArray(target) ? { view: 'map', id: target[0] } : null
    case 'win.open-scene-by-id':
      return { view: 'map', id: String(target) }
    case 'win.open-character':
    case 'win.open-object':
      return { view: 'library', id: String(target) }
    case 'win.map-mood':
      // A list over the page one is on.
      return null
    default:
      return { view: 'game' }
  }
}

/** "Find" with its list kept up to the game, and the way back from what it led to. */
export class FindController {
  private _open: FindInGame | null = null
  private _lastTyped = ''
  private _refreshId = 0
  private _foundId: string | null = null
  private _offer: { dismiss(): void } | null = null
  private readonly _return: FindReturn<FindOrigin>

  constructor(private readonly _host: FindControllerHost) {
    this._return = new FindReturn(() => _host.origin())
    const { store } = _host
    const changed = () => this._refreshSoon()
    store.onChoicesChanged(changed)
    store.on('tasks-changed', changed)
    store.on('project-meta-changed', changed)
    store.on('project-changed', () => {
      this._lastTyped = ''
      this._return.forget()
      this._open?.dialog.force_close()
    })
  }

  /** `typed`: what to look for; without it what was looked for last. */
  present(typed = this._lastTyped): void {
    if (this._open || !this._host.store.data) return
    const { store } = this._host
    const find = new FindInGame(
      {
        index: () => this._index(),
        mapOrder: () => this._host.mapOrder(),
        selected: () => this._selected(),
        pictures: {
          pictureSheet: pictureOptions(store).pictureSheet,
          mapPicture: (mapId) => mapPicture(store.resource, mapId),
          itemPicture: (itemId) => {
            const item = store.items().find(({ id }) => id === itemId)
            return item && itemPicture(item, store.data?.entityLibrary)
          },
        },
        go: (link) => this._go(link),
      },
      typed,
    )
    this._open = find
    find.dialog.connect('closed', () => {
      this._lastTyped = find.typed
      this._open = null
    })
    find.present(this._host.window)
  }

  /** To the thing `entityId` on the map `mapId`; to the next one with every tap. */
  goToThing(entityId: string, mapId: string): void {
    const place = this.placesOf(entityId).find((one) => one.mapId === mapId)
    const link = place && linkOf(place, this._selected())
    if (link) this._go(link)
  }

  placesOf(entityId: string): readonly PlaceOnMap[] {
    return placesOnMaps(entityId, this._host.store.mapDatas())
  }

  private _selected(): string | null {
    return this._host.selection()[0] ?? this._foundId
  }

  /** The page changed. */
  moved(): void {
    this._return.moved()
    if (this._offer && !this._return.hasWay) this._dropOffer()
  }

  /** Whether a back leads to where somebody searched. */
  get isFoundHere(): boolean {
    return this._return.isOpen
  }

  /** Whether nothing else was chosen since. */
  get isFoundSelected(): boolean {
    const [selected] = this._host.selection()
    return selected !== undefined && selected === this._foundId
  }

  /** Back to where somebody searched; `false` when they were led nowhere. */
  goBack(): boolean {
    const origin = this._return.take()
    if (!origin) return false
    this._dropOffer()
    this._host.goBack(origin)
    return true
  }

  private _go(link: CheckupLink): void {
    const from = this._host.origin()
    const to = placeOf(link)
    this._foundId = Array.isArray(link.target) ? link.target[1] : null
    const isSamePage = from?.view === to?.view && (to?.id === undefined || from?.id === to.id)
    this._dropOffer()
    if (from && to && !isSamePage) {
      this._return.goes(from, to)
      if (from.view === 'map' && to.view !== 'map') this._offer = this._host.offerBack(from)
    }
    this._host.activate(link)
    this.moved()
  }

  private _dropOffer(): void {
    this._offer?.dismiss()
    this._offer = null
  }

  private _index(): GameIndex {
    const { data } = this._host.store
    if (!data) throw new Error('No game is open')
    const characterIds = (data.entityLibrary ?? []).filter(isCharacterEntity).map(({ id }) => id)
    return new GameIndex({ project: data, maps: this._host.store.mapDatas(), characterIds, settings: this._settings() })
  }

  /** The mood, for the map worked on last. */
  private _settings(): FoundSetting[] {
    const { store } = this._host
    const [mapId] = this._host.mapOrder()
    const map = store.mapDatas().find(({ id }) => id === mapId)
    if (!map) return []
    return [
      {
        id: 'mood',
        title: _('Mood of “%s”').replace('%s', () => map.name),
        now: moodName(store.maps.mapMood(map.id)),
        // Translators: never shown: words somebody may type who wants a place to be dark, as many as you like, with spaces between them.
        words: _('mood dark darkness light bright night evening cave fog'),
        link: { action: 'win.map-mood', target: map.id },
      },
    ]
  }

  /** Once for a burst of changes. */
  private _refreshSoon(): void {
    if (!this._open || this._refreshId) return
    this._refreshId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
      this._refreshId = 0
      if (this._host.store.data) this._open?.refresh()
      return GLib.SOURCE_REMOVE
    })
  }
}
