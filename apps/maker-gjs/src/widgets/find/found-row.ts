import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import type { SpriteRef } from '@pixelrpg/engine'
import { type ComponentRefOptions, itemPictureImage, MAP_PICTURE_PX, signalsOf } from '@pixelrpg/gjs'
import { gettext as _, ngettext } from 'gettext'

import { iconOf } from '../../services/entity-visuals.ts'
import type { FoundEntry } from '../../services/find-in-game.model.ts'
import type { ThingMark } from '../../services/tell-apart.ts'
import type { KeptRow } from '../game/kept-rows.ts'
import { usageTitle } from '../game/usage-title.ts'
import { pictureOf } from '../objects/object-gallery.ts'

/** What a found thing is drawn with. */
export interface FoundPictures {
  readonly pictureSheet: ComponentRefOptions['pictureSheet']
  mapPicture(mapId: string): Gtk.Widget
  itemPicture(itemId: string): SpriteRef | undefined
}

const ICONS = {
  map: 'map-symbolic',
  setting: 'weather-clear-night-symbolic',
  task: 'checkbox-checked-symbolic',
  item: 'package-x-generic-symbolic',
  scene: 'view-list-ordered-symbolic',
  flag: 'view-list-symbolic',
  sound: 'audio-volume-high-symbolic',
  words: 'chat-symbolic',
} as const

/** Where a door leads, in words. */
export const leadsToText = (mapName: string): string =>
  // Translators: %s is the name of a map; for a door.
  _('Goes to %s').replace('%s', () => mapName)

/** "Harbour", for a door "Harbour → Island", and "Harbour · 3 times" for something that stands there more often. */
export function placeText({
  mapName: from,
  leadsTo,
  placementIds,
}: Pick<FoundEntry, 'mapName' | 'placementIds' | 'leadsTo'>): string {
  if (from === null) return ''
  const mapName = leadsTo ? `${from} → ${leadsTo}` : from
  if (placementIds.length < 2) return mapName
  // Translators: %1$s is the name of a map, %2$s how often a thing stands on it, two or more.
  const text = _('%1$s · %2$s times')
  return text.replace('%2$s', String(placementIds.length)).replace('%1$s', () => mapName)
}

/** One name or two, then how many more: a row has one line for them. */
const namesText = ([first, ...others]: readonly string[]): string =>
  others.length < 2
    ? [first, ...others].join(', ')
    : // Translators: %s is a list of names in quotation marks; %d counts the ones that are not named.
      ngettext('%s and %d more', '%s and %d more', others.length)
        .replace('%d', String(others.length))
        .replace('%s', () => first)

/**
 * The second line of a thing in a long list: where it leads, where it stands. The way comes first,
 * because two doors often stand on one map and a phone cuts off the end.
 */
export function markText({ leadsTo, standsOn }: ThingMark): string {
  const place = standsOn && (standsOn.length > 0 ? namesText(standsOn) : _('On no map'))
  const lead = leadsTo.length > 0 ? leadsToText(namesText(leadsTo)) : ''
  return [lead, place].filter(Boolean).join(' · ')
}

function subtitleOf(entry: FoundEntry): string {
  switch (entry.kind) {
    case 'map':
      return _('Map')
    case 'setting':
      return entry.now ?? ''
    case 'task':
      return _('Task')
    case 'item':
      return _('Item')
    case 'scene':
      return _('Scene')
    case 'flag':
      return _('The game remembers it')
    case 'sound':
      return _('Sound')
    case 'words': {
      if (!entry.owner) return ''
      const who = usageTitle(entry.owner)
      return entry.mapName && entry.mapName !== who ? `${who} · ${entry.mapName}` : who
    }
    case 'thing':
      if (entry.mapName === null && entry.isHero) return _("That's you")
      if (entry.mapName === null)
        return entry.leadsTo ? `${_('On no map')} · ${leadsToText(entry.leadsTo)}` : _('On no map')
      return placeText(entry)
  }
}

/** One row of "Find": the picture, the name or the words, and where it is. */
export class FoundRow implements KeptRow<FoundEntry> {
  readonly widget = new Adw.ActionRow({ useMarkup: false, titleLines: 2, subtitleLines: 1, activatable: true })
  private _picture: Gtk.Widget | null = null
  private _drawn = ''
  private _entry: FoundEntry

  constructor(
    entry: FoundEntry,
    private readonly _pictures: FoundPictures,
    onOpen: (entry: FoundEntry) => void,
  ) {
    this._entry = entry
    signalsOf(this.widget).connect(this.widget, 'activated', () => onOpen(this._entry))
    this.show(entry)
  }

  show(entry: FoundEntry): void {
    this._entry = entry
    this.widget.set_title(entry.kind === 'words' ? _('“%s”').replace('%s', () => entry.title) : entry.title)
    this.widget.set_subtitle(subtitleOf(entry))
    this._showPicture(entry)
  }

  private _showPicture(entry: FoundEntry): void {
    const sprite = entry.itemId
      ? this._pictures.itemPicture(entry.itemId)
      : entry.definition && (pictureOf(entry.definition) ?? undefined)
    const drawn = JSON.stringify([entry.kind, entry.mapId, sprite])
    if (drawn === this._drawn) return
    this._drawn = drawn
    if (this._picture) this.widget.remove(this._picture)
    // As wide as a map, so that all the names begin at one line.
    this._picture = new Adw.Bin({ widthRequest: MAP_PICTURE_PX, child: this._make(entry, sprite) })
    this.widget.add_prefix(this._picture)
  }

  private _make(entry: FoundEntry, sprite: SpriteRef | undefined): Gtk.Widget {
    if (entry.kind === 'map' && entry.mapId) return this._pictures.mapPicture(entry.mapId)
    if (sprite) return itemPictureImage(sprite, this._pictures.pictureSheet)
    const icon =
      entry.kind === 'thing'
        ? (entry.definition?.editorData?.icon ?? iconOf(entry.definition ?? null) ?? 'view-grid-symbolic')
        : ICONS[entry.kind]
    return new Gtk.Image({ iconName: icon, pixelSize: 24, valign: Gtk.Align.CENTER })
  }
}
