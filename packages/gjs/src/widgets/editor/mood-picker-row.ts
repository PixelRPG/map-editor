import Gtk from '@girs/gtk-4.0'
import { type GameProjectResource, type MapMood, MOOD_COLOURS, N_ } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'

import { choicePickerRow, type PickerRow } from './choice-picker-row.ts'
import { MapPreview } from './map-preview.ts'
import { type MoodChoice, moodChoice, moodChoices, moodSeen, moodsOn } from './mood-picker.model.ts'

const PICTURE_WIDTH = 96
const PICTURE_HEIGHT = 64

const MOOD_WORDS: Readonly<Record<MapMood, string>> = {
  clear: N_('Full light'),
  evening: N_('Evening'),
  night: N_('Night'),
  cave: N_('Cave'),
  fog: N_('Fog'),
}

export interface MoodPickerOptions {
  /** The map the pictures show; read on every use. */
  map(): { readonly resource: GameProjectResource; readonly mapId: string } | null
  /** The row is about a zone of that map, which has the mood of the map unless it names one. */
  readonly ofZone: boolean
  /** What the map or the zone is called. */
  placeName(): string
  /** `null` = the place names no mood. */
  onPick(mood: MapMood | null): void
}

export interface MoodPickerRow {
  readonly row: PickerRow['row']
  /** Show a stored mood, and read the map and the game systems anew. Does not tell `onPick`. */
  select(stored: string | null | undefined): void
}

/**
 * "Which mood?" for a map or a zone: the mood by name, and on a tap this very
 * map once in each of them.
 */
export function moodPickerRow(options: MoodPickerOptions, stored?: string | null): MoodPickerRow {
  const { ofZone } = options
  const ofMap = () => {
    const place = options.map()
    return ofZone ? place?.resource.maps.get(place.mapId)?.mapData?.mood : undefined
  }
  const seen = (choice: string) => moodSeen(choice as MoodChoice, ofMap())
  const describe = (choice: string) => {
    const word = _(MOOD_WORDS[seen(choice)])
    // Translators: what an area looks like that has no mood of its own; %s is a mood, such as "Night".
    const line = choice === '' && ofZone ? _('Same as the map: %s').replace('%s', word) : word
    // The mood stays in the file while moods are off, so say why a run does not show it.
    const hidden = seen(choice) !== 'clear' && !moodsOn(options.map()?.resource.data)
    return hidden ? `${line}\n${_('Moods are off in this game')}` : line
  }

  const picker = choicePickerRow({
    title: _('Mood'),
    // Translators: the heading over a list of moods; %s is the name of a map or an area of it.
    heading: () => _('Mood of “%s”').replace('%s', () => options.placeName()),
    current: moodChoice(stored, ofZone),
    describe,
    choices: () =>
      moodChoices(ofZone).map((value) =>
        value === '' && ofZone
          ? { value, label: _('Same as the map'), detail: _(MOOD_WORDS[seen(value)]) }
          : { value, label: _(MOOD_WORDS[seen(value)]) },
      ),
    emptyText: '',
    clearable: false,
    choicePicture: (choice) => moodPicture(options.map(), seen(choice)),
    onPick: (choice) => options.onPick((choice || null) as MapMood | null),
  })
  return { row: picker.row, select: (next) => picker.select(moodChoice(next, ofZone)) }
}

/** The map in `mood`. All of them share one drawing of the map, and only the colour over it differs. */
function moodPicture(place: ReturnType<MoodPickerOptions['map']>, mood: MapMood): Gtk.Widget {
  const preview = new MapPreview()
  preview.widthRequest = PICTURE_WIDTH
  preview.heightRequest = PICTURE_HEIGHT
  preview.valign = Gtk.Align.CENTER
  preview.marginTop = preview.marginBottom = 6
  preview.tint = MOOD_COLOURS[mood]
  if (place) void preview.setFromResource(place.resource, place.mapId)
  return preview
}
