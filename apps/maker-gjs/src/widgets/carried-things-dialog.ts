import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { type ComponentRefOptions, discard, discardWhenClosed, itemPictureImage, signalsOf } from '@pixelrpg/gjs'
import { gettext as _, ngettext } from 'gettext'

import { type CarriedHome, type CarriedRow, NotCarried } from '../services/carried-things.ts'
import { thingIcon } from '../services/entity-visuals.ts'
import { pictureOf } from './objects/object-gallery.ts'

const PICTURE_PX = 40
const ICON_PX = 24

/** Beside each thing that cannot be carried. */
const WHY_NOT: Readonly<Record<NotCarried, () => string>> = {
  [NotCarried.Somebody]: () => _('People are not carried'),
  [NotCarried.Enemy]: () => _('This is an enemy'),
  [NotCarried.PickedUp]: () => _('Your hero picks it up and keeps it'),
  [NotCarried.LeadsAway]: () => _('It leads somewhere'),
  [NotCarried.Sells]: () => _('Things are sold here'),
  [NotCarried.Bed]: () => _('Your hero sleeps here'),
  [NotCarried.Opens]: () => _('It opens and lets your hero through'),
  [NotCarried.SteppedOn]: () => _('Something happens when your hero steps on it'),
  [NotCarried.DoesSomething]: () => _('The button does something else here'),
  [NotCarried.Unseen]: () => _('It has no picture yet'),
  [NotCarried.PartOfMore]: () => _('It is part of something bigger'),
}

export interface CarriedThingsOptions {
  /** As it is now; asked again after every change. */
  rows(): readonly CarriedRow[]
  readonly pictureSheet: ComponentRefOptions['pictureSheet']
  /** How one gets at what is only painted, with the finger or the mouse. */
  readonly aboutPainted: string
  onCarried(homes: readonly CarriedHome[], on: boolean): void
}

/** A row with a switch, and the homes it speaks for. */
interface Switch {
  readonly homes: readonly CarriedHome[]
  readonly row: Adw.SwitchRow
}

/**
 * All that stands about in the game and could be carried, each with a switch, and one for everything that is
 * loose. What hangs, lies flat or changes with the story is folded away below, and what cannot be says why.
 */
export class CarriedThingsDialog {
  readonly dialog = discardWhenClosed(
    new Adw.Dialog({ title: _('What can be carried'), contentWidth: 420, contentHeight: 640 }),
  )
  private readonly _all = new Adw.SwitchRow({ title: _('Everything that is loose') })
  private readonly _first = new Adw.PreferencesGroup()
  private readonly _things = new Adw.PreferencesGroup()
  private readonly _rest = new Adw.PreferencesGroup()
  // Translators: things in the game that one could let the hero carry as well, like a lamp or a flower on the ground.
  private readonly _others = new Adw.ExpanderRow({ title: _('This would work, too') })
  private readonly _cannot = new Adw.ExpanderRow({ title: _('What cannot be carried') })
  private _loose: Switch[] = []
  private _possible: Switch[] = []
  private _reasons: Adw.ActionRow[] = []
  /** What the rows were made of: a switch made anew while somebody presses it would swallow the press. */
  private _made = ''
  /** The rows are told something, and nobody pressed one. */
  private _showing = false

  constructor(private readonly options: CarriedThingsOptions) {
    this._first.add(this._all)
    this._rest.add(this._others)
    this._rest.add(this._cannot)
    this._rest.set_description(options.aboutPainted)
    signalsOf(this._all).connect(this._all, 'notify::active', () => {
      const homes = this._loose.flatMap((one) => one.homes)
      if (!this._showing) this._press(homes, this._all.get_active())
    })
    const page = new Adw.PreferencesPage()
    for (const group of [this._first, this._things, this._rest]) page.add(group)
    const view = new Adw.ToolbarView({ content: page })
    view.add_top_bar(new Adw.HeaderBar())
    this.dialog.set_child(view)
    this.refresh()
  }

  /** Something in the game changed, here or at a friend. */
  refresh(): void {
    const rows = this.options.rows()
    const loose = rows.filter(({ isLoose }) => isLoose)
    // One that the author let somebody carry all the same can be switched off.
    const possible = rows.filter(({ isLoose, isCarried, whyNot }) => !isLoose && (isCarried || whyNot === null))
    const cannot = rows.filter((row) => !loose.includes(row) && !possible.includes(row))
    const looks = ({ thing, places, whyNot }: CarriedRow) => [thing.id, thing.name, pictureOf(thing), places, whyNot]
    const made = JSON.stringify([loose, possible, cannot].map((some) => some.map(looks)))
    this._showing = true
    if (made !== this._made) this._make(loose, possible, cannot)
    this._made = made
    this._all.set_active(loose.every(({ isCarried }) => isCarried))
    this._all.set_subtitle(show(this._loose, loose))
    this._others.set_subtitle(show(this._possible, possible))
    this._showing = false
  }

  private _press(homes: readonly CarriedHome[], on: boolean): void {
    this.options.onCarried(homes, on)
    this.refresh()
  }

  private _make(loose: readonly CarriedRow[], possible: readonly CarriedRow[], cannot: readonly CarriedRow[]): void {
    for (const { row } of this._loose) discard(this._things, row)
    for (const { row } of this._possible) discard(this._others, row)
    for (const row of this._reasons) discard(this._cannot, row)
    this._loose = loose.map((one) => this._switchFor(one, (row) => this._things.add(row)))
    this._possible = possible.map((one) => this._switchFor(one, (row) => this._others.add_row(row)))
    this._reasons = cannot.map((one) => {
      const subtitle = one.whyNot === null ? '' : WHY_NOT[one.whyNot]()
      const row = new Adw.ActionRow({ title: one.thing.name || one.thing.id, subtitle, useMarkup: false })
      row.add_prefix(this._pictureOf(one))
      this._cannot.add_row(row)
      return row
    })
    for (const group of [this._first, this._things]) group.set_visible(loose.length > 0)
    this._others.set_visible(possible.length > 0)
    this._cannot.set_visible(cannot.length > 0)
  }

  private _switchFor(one: CarriedRow, add: (row: Adw.SwitchRow) => void): Switch {
    const { homes, thing } = one
    const row = new Adw.SwitchRow({ title: thing.name || thing.id, subtitle: whereWords(one), useMarkup: false })
    row.add_prefix(this._pictureOf(one))
    signalsOf(row).connect(row, 'notify::active', () => {
      if (!this._showing) this._press(homes, row.get_active())
    })
    add(row)
    return { homes, row }
  }

  private _pictureOf({ thing }: CarriedRow): Gtk.Widget {
    const picture = pictureOf(thing)
    if (!picture) return new Gtk.Image({ iconName: thingIcon(thing), pixelSize: ICON_PX, widthRequest: PICTURE_PX })
    const image = itemPictureImage(picture, this.options.pictureSheet)
    image.set_pixel_size(PICTURE_PX)
    image.set_margin_top(4)
    image.set_margin_bottom(4)
    return image
  }
}

/** Set `switches` as `rows` are, and say how many of them are on. */
function show(switches: readonly Switch[], rows: readonly CarriedRow[]): string {
  for (const [i, { isCarried }] of rows.entries()) switches[i].row.set_active(isCarried)
  const carried = rows.filter(({ isCarried }) => isCarried).length
  // Translators: how many of the things that stand about can be carried; first how many of them, then how many there are.
  return _('%d of %d').replace('%d', String(carried)).replace('%d', String(rows.length))
}

function whereWords({ places, mapName, isLater }: CarriedRow): string {
  const where = placeWords(places, mapName)
  // Translators: such a chest or switch can be carried, but only after the hero has opened or pressed it.
  return isLater ? `${where} · ${_('only once it is open or used')}` : where
}

function placeWords(places: number, mapName: string | null): string {
  if (mapName !== null) {
    const words =
      places > 1
        ? // Translators: things that only one map has; %s is the name of that map, %d how many of them are there.
          _('Only on “%s”, in %d places')
        : // Translators: a thing that only one map has; %s is the name of that map.
          _('Only on “%s”')
    return words.replace('%d', String(places)).replace('%s', () => mapName)
  }
  if (places === 0) return _('Stands nowhere yet')
  return ngettext('Stands in %d place', 'Stands in %d places', places).replace('%d', String(places))
}

/**
 * The same picture is painted several times on the map: ask whether only this one shall be a thing that can be
 * carried, or all of them.
 */
export function askWhichPainted(
  parent: Gtk.Widget,
  name: string,
  count: number,
  onChosen: (all: boolean) => void,
): void {
  const dialog = discardWhenClosed(
    new Adw.AlertDialog({
      heading: _('Only this one?'),
      // Translators: first the name of something painted, like “Barrel”, then how often it is on this map.
      body: _('“%s” is painted in %d places of this map.')
        .replace('%d', String(count))
        .replace('%s', () => name),
      preferWideLayout: true,
    }),
  )
  dialog.add_response('cancel', _('Cancel'))
  dialog.add_response('one', _('Only this one'))
  // Translators: a button beside “Only this one”; %d is how often it is painted on this map.
  dialog.add_response('all', _('All %d').replace('%d', String(count)))
  dialog.set_default_response('one')
  dialog.set_close_response('cancel')
  signalsOf(dialog).connect(dialog, 'response', (_dialog: Adw.AlertDialog, response: string) => {
    if (response === 'one' || response === 'all') onChosen(response === 'all')
  })
  dialog.present(parent)
}
