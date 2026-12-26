import Adw from '@girs/adw-1'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import { type OwnOnMaps, signalsOf } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import { placeText } from './found-row.ts'
import type { PlaceOnMap } from '../../services/find-in-game.model.ts'

/** What the group asks of the app. */
export interface OnMapsHost {
  placesOf(entityId: string): readonly PlaceOnMap[]
  /** What the thing has for itself on them. */
  ownOnMaps(entityId: string): OwnOnMaps
  mapPicture(mapId: string): Gtk.Widget
  go(entityId: string, mapId: string): void
}

/** "On maps: Harbour (2), Island" on the page of a thing or a figure; a tap leads there. */
export class OnMapsGroup extends Adw.PreferencesGroup {
  /** Set once by the window; without it the group stays away. */
  host: OnMapsHost | null = null
  /** Hears what is set for itself on the maps each time it is looked up, for the page around. */
  tellOwn: (own: OwnOnMaps) => void = () => {}
  private _entityId = ''
  private _shown = ''
  private _row: Gtk.Widget | null = null

  static {
    GObject.registerClass({ GTypeName: 'PixelRpgOnMapsGroup' }, OnMapsGroup)
  }

  showPlaces(entityId: string): void {
    this._entityId = entityId
    this.refresh()
  }

  /** Something was put on a map or taken off it. An open list stays open. */
  refresh(): void {
    if (this._entityId && this.host) this.tellOwn(this.host.ownOnMaps(this._entityId))
    const places = this._entityId ? (this.host?.placesOf(this._entityId) ?? []) : []
    this.set_visible(places.length > 0)
    const shown = JSON.stringify([this._entityId, places.map((place) => [place.mapId, placeText(place)])])
    if (shown === this._shown) return
    this._shown = shown
    const wasOpen = this._row instanceof Adw.ExpanderRow && this._row.get_expanded()
    if (this._row) this.remove(this._row)
    this._row = null
    if (places.length === 0) return
    this._row = places.length === 1 ? this._placeRow(places[0], true) : this._manyRow(places, wasOpen)
    this.add(this._row)
  }

  private _manyRow(places: readonly PlaceOnMap[], isOpen: boolean): Adw.ExpanderRow {
    const row = new Adw.ExpanderRow({ title: _('On maps'), subtitleLines: 2, expanded: isOpen, useMarkup: false })
    row.set_subtitle(
      places
        .map(({ mapName, placementIds: { length } }) => (length > 1 ? `${mapName} (${length})` : mapName))
        .join(', '),
    )
    for (const place of places) row.add_row(this._placeRow(place, false))
    return row
  }

  private _placeRow(place: PlaceOnMap, isAlone: boolean): Adw.ActionRow {
    const row = new Adw.ActionRow({ title: placeText(place), activatable: true, useMarkup: false })
    if (isAlone) {
      row.set_title(_('On a map'))
      row.set_subtitle(placeText(place))
    }
    if (this.host) row.add_prefix(this.host.mapPicture(place.mapId))
    row.add_suffix(new Gtk.Image({ iconName: 'go-next-symbolic', valign: Gtk.Align.CENTER }))
    signalsOf(row).connect(row, 'activated', () => this.host?.go(this._entityId, place.mapId))
    return row
  }
}

GObject.type_ensure(OnMapsGroup.$gtype)
