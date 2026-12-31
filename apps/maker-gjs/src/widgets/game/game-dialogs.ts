import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { type GameProjectResource, localesToAdd } from '@pixelrpg/engine'
import {
  addSearch,
  type ComponentRefOptions,
  discardWhenClosed,
  itemPictureImage,
  MapPreview,
  type Picture,
  type SearchableRow,
  signalsOf,
} from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import type { GameRuleRow } from '../../services/game-rules-model.ts'
import { describeUsage } from './rule-usage.ts'

/**
 * The Game page's dialogs — the start-map picker, the hero picker and
 * the one confirmation the Rules group needs.
 *
 * Built imperatively like `world/map-dialogs.ts` and
 * `objects/new-thing-dialog.ts`: each is a throwaway form with no state
 * to keep between presentations.
 */

/**
 * Side length of a map row's thumbnail, in px — the same square the
 * atlas list and the door-target picker use, so every list of maps in
 * the app looks like one thing.
 */
const THUMB_PX = 56
/** As large as in every other choice of a person. */
const PERSON_PX = 40
/** A sign is no picture, and does not shout. */
const PERSON_ICON_PX = 24

/** Smallest size a picker gets; the list scrolls inside it. */
const DIALOG_WIDTH = 360
const DIALOG_HEIGHT = 480

/** One map the game could start on. */
export interface StartMapOption {
  readonly id: string
  readonly name: string
}

/** One character who could be the hero. */
export interface HeroOption {
  readonly id: string
  readonly name: string
  /** What they look like; without one the row shows the sign for a person. */
  readonly picture?: Picture | null
}

type PictureSheet = ComponentRefOptions['pictureSheet']

/**
 * Present the start-map picker (REDESIGN.md § 4.5 "Start"): the
 * project's maps with thumbnails, the current one ticked. The row IS the
 * choice, so there is no confirm button — picking a start map is a
 * one-field edit that undoes by picking another.
 */
export function presentStartMapDialog(
  parent: Gtk.Widget,
  options: {
    readonly maps: readonly StartMapOption[]
    readonly projectResource: GameProjectResource | null
    readonly currentMapId: string | null
  },
  onChoose: (mapId: string) => void,
): void {
  const hasMaps = options.maps.length > 0
  const description = hasMaps ? _('The map the hero wakes up on.') : _('This project has no map yet.')
  presentMapDialog(parent, { ...options, title: _('Start map'), description }, onChoose)
}

/**
 * The project's maps with their pictures, the current one first. The keyboard is
 * on that one, so Enter takes it, or in the search above a long list.
 */
export function presentMapDialog(
  parent: Gtk.Widget,
  options: {
    readonly title: string
    readonly description?: string
    readonly maps: readonly StartMapOption[]
    readonly projectResource: GameProjectResource | null
    readonly currentMapId: string | null
  },
  onChoose: (mapId: string) => void,
): void {
  const { title, description = '' } = options
  // Alone it would only say the header again.
  const group = new Adw.PreferencesGroup({ title: description && title, description })
  // Built before the rows so their handlers can close it — the rows go
  // into the group after it is already inside the page, which libadwaita
  // is happy with.
  const { dialog, search } = pickerDialog(title, group)
  const isCurrent = ({ id }: StartMapOption) => id === options.currentMapId
  const rows: SearchableRow[] = []
  for (const map of [...options.maps.filter(isCurrent), ...options.maps.filter((one) => !isCurrent(one))]) {
    const row = pickerRow(map.name, isCurrent(map))
    row.add_prefix(mapThumbnail(map.id, options.projectResource))
    signalsOf(row).connect(row, 'activated', () => {
      dialog.close()
      onChoose(map.id)
    })
    group.add(row)
    rows.push({ row, text: map.name })
    if (isCurrent(map)) dialog.set_focus(row)
  }
  search(rows, parent)
  dialog.present(parent)
}

/**
 * Present the hero picker: the project's characters, the current hero
 * ticked. Only a pick — there is deliberately no "nobody" row, because a
 * game without a hero cannot run and the Checkup already says so.
 */
export function presentHeroDialog(
  parent: Gtk.Widget,
  options: {
    readonly characters: readonly HeroOption[]
    readonly currentHeroId: string | null
    readonly pictureSheet: PictureSheet
  },
  onChoose: (characterId: string) => void,
): void {
  const description = _('The character the player moves around.')
  presentCharacters(parent, { ...options, title: _('Hero'), description, currentId: options.currentHeroId }, onChoose)
}

/** Who a further player is. The first row is nobody of their own: they look like the hero. */
export function presentPlayerDialog(
  parent: Gtk.Widget,
  options: {
    readonly title: string
    readonly characters: readonly HeroOption[]
    readonly currentId: string | null
    readonly hero: HeroOption | null
    readonly pictureSheet: PictureSheet
  },
  onChoose: (characterId: string | null) => void,
): void {
  const description = _('Every character has hearts and a weapon of their own, or none.')
  const like = { title: _('Like the hero'), picture: options.hero?.picture, press: () => onChoose(null) }
  presentCharacters(parent, { ...options, description, like }, onChoose)
}

function presentCharacters(
  parent: Gtk.Widget,
  options: {
    readonly title: string
    readonly description: string
    readonly characters: readonly HeroOption[]
    readonly currentId: string | null
    readonly pictureSheet: PictureSheet
    /** A row before the characters, ticked while none of them is. */
    readonly like?: { readonly title: string; readonly picture?: Picture | null; readonly press: () => void }
  },
  onChoose: (characterId: string) => void,
): void {
  const { title, characters, currentId, like } = options
  const group = new Adw.PreferencesGroup({ title })
  group.set_description(characters.length === 0 ? _('This project has no character yet.') : options.description)
  const { dialog, search } = pickerDialog(title, group)
  const rows: SearchableRow[] = []
  const add = (text: string, picture: Picture | null | undefined, isCurrent: boolean, choose: () => void) => {
    const row = pickerRow(text, isCurrent)
    row.add_prefix(personImage(picture, options.pictureSheet))
    signalsOf(row).connect(row, 'activated', () => {
      dialog.close()
      choose()
    })
    group.add(row)
    rows.push({ row, text })
  }
  if (like) add(like.title, like.picture, currentId === null, like.press)
  for (const { id, name, picture } of characters) {
    add(name, picture, id === currentId, () => onChoose(id))
  }
  search(rows, parent)
  dialog.present(parent)
}

/** What somebody looks like, or the sign for a person, all as wide so that the names begin at one line. */
function personImage(picture: Picture | null | undefined, pictureSheet: PictureSheet): Gtk.Image {
  const image = picture
    ? itemPictureImage(picture, pictureSheet)
    : new Gtk.Image({ iconName: 'avatar-default-symbolic', valign: Gtk.Align.CENTER })
  image.set_pixel_size(picture ? PERSON_PX : PERSON_ICON_PX)
  image.set_size_request(PERSON_PX, PERSON_PX)
  return image
}

/**
 * Present the "Add a language" picker: the hand-written locale list,
 * minus what the game already has, each named in its own language. The
 * row IS the choice, so there is no confirm button — adding a language
 * undoes by removing it.
 */
export function presentLanguagePicker(
  parent: Gtk.Widget,
  taken: readonly string[],
  onChoose: (code: string) => void,
): void {
  const group = new Adw.PreferencesGroup({ title: _('Add a language') })
  const { dialog, search } = pickerDialog(_('Add a language'), group)
  const rows: SearchableRow[] = []
  for (const locale of localesToAdd(taken)) {
    const row = pickerRow(locale.endonym, false)
    signalsOf(row).connect(row, 'activated', () => {
      dialog.close()
      onChoose(locale.code)
    })
    group.add(row)
    rows.push({ row, text: locale.endonym })
  }
  search(rows, parent)
  dialog.present(parent)
}

/** Removing a language that has words asks once, saying out loud that they stay in the game's files. */
export function confirmLanguageRemoval(parent: Gtk.Widget, label: string, onConfirmed: () => void): void {
  const dialog = discardWhenClosed(
    new Adw.AlertDialog({
      heading: _('Remove %s?').replace('%s', () => label),
      body: _('Words written in it stay in your game files. Players only see them where nothing else is written.'),
    }),
  )
  dialog.add_response('cancel', _('Cancel'))
  dialog.add_response('remove', _('Remove'))
  dialog.set_response_appearance('remove', Adw.ResponseAppearance.DESTRUCTIVE)
  dialog.set_default_response('cancel')
  dialog.set_close_response('cancel')
  dialog.connect('response', (_d: Adw.AlertDialog, response: string) => {
    if (response === 'remove') onConfirmed()
  })
  dialog.present(parent)
}

/**
 * Confirm switching a game system OFF while the project uses it.
 *
 * Not a destructive confirmation: switching off is dormant, so the
 * dialog's whole job is to say that out loud — nothing is deleted, the
 * settings stay on disk, and the only change is that they stop doing
 * anything. Switching a system off that nothing uses asks nothing at
 * all; the caller skips this dialog entirely.
 */
export function confirmRuleSwitchOff(
  parent: Gtk.Widget,
  rule: GameRuleRow,
  onDecided: (confirmed: boolean) => void,
): void {
  const dialog = discardWhenClosed(
    new Adw.AlertDialog({
      heading: _('Turn off %s?').replace('%s', () => _(rule.label)),
      body: `${_('Used by: %s.').replace('%s', () => describeUsage(rule.stops))} ${_('Nothing is deleted — their settings stay, and start working again the moment you turn this back on.')}`,
    }),
  )
  dialog.add_response('cancel', _('Cancel'))
  dialog.add_response('turn-off', _('Turn off'))
  dialog.set_default_response('cancel')
  dialog.set_close_response('cancel')
  dialog.connect('response', (_d: Adw.AlertDialog, response: string) => onDecided(response === 'turn-off'))
  dialog.present(parent)
}

/** A pickable row: the name, and a tick when it is the current choice. */
export function pickerRow(name: string, current: boolean): Adw.ActionRow {
  const row = new Adw.ActionRow({
    title: name,
    // Map and character names are user data — see `door-target-dialog.ts`.
    useMarkup: false,
    activatable: true,
  })
  if (current) row.add_suffix(new Gtk.Image({ iconName: 'object-select-symbolic', valign: Gtk.Align.CENTER }))
  return row
}

interface PickerDialog {
  readonly dialog: Adw.Dialog
  /** A field above the rows once there are many; call it when they are all in the group. */
  search(rows: readonly SearchableRow[], opener: Gtk.Widget): void
}

/** The shared shell all pickers present: a header bar over one group. */
export function pickerDialog(title: string, group: Adw.PreferencesGroup): PickerDialog {
  const page = new Adw.PreferencesPage()
  page.add(group)
  const view = new Adw.ToolbarView({ content: page })
  view.add_top_bar(new Adw.HeaderBar())
  const dialog = new Adw.Dialog({ title, contentWidth: DIALOG_WIDTH, contentHeight: DIALOG_HEIGHT })
  dialog.set_child(view)
  return {
    dialog: discardWhenClosed(dialog),
    search: (rows, opener) => void addSearch(dialog, view, page, [{ widget: group, rows }], opener),
  }
}

/**
 * A row's map thumbnail — the project's real tiles, or a map icon when
 * the resource holds no map under that id. `MapPreview` fits the whole
 * map into the square itself.
 */
function mapThumbnail(mapId: string, projectResource: GameProjectResource | null): Gtk.Widget {
  const bin = new Adw.Bin({
    widthRequest: THUMB_PX,
    heightRequest: THUMB_PX,
    valign: Gtk.Align.CENTER,
    overflow: Gtk.Overflow.HIDDEN,
  })
  if (projectResource?.maps.get(mapId)) {
    const preview = new MapPreview()
    bin.child = preview
    void preview.setFromResource(projectResource, mapId)
    return bin
  }
  bin.child = new Gtk.Image({ iconName: 'map-symbolic', pixelSize: 24 })
  return bin
}
