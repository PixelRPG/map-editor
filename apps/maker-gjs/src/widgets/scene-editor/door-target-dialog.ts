import Adw from '@girs/adw-1'
import type Gdk from '@girs/gdk-4.0'
import Gtk from '@girs/gtk-4.0'
import type { GameProjectResource } from '@pixelrpg/engine'
import { addSearch, discardWhenClosed, MapPreview, type SearchableRow, signalsOf } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

/**
 * Step 1 of the REDESIGN § 6.2 "Goes to" flow: the picker that lists the
 * project's maps with thumbnails. Choosing one opens it in pick mode, so
 * the dialog has no confirm button — the row IS the choice.
 *
 * Built imperatively like `world/map-dialogs.ts`: a throwaway form with
 * no state to keep between presentations.
 */

/**
 * Side length of a row's map thumbnail, in px — the same square the
 * World view's map sidebar uses, so the two lists of maps look like one thing.
 */
const THUMB_PX = 56

/** Smallest size the dialog gets; the list scrolls inside it. */
const DIALOG_WIDTH = 360
const DIALOG_HEIGHT = 480

/** One map the door could lead to. */
export interface DoorTargetMapOption {
  readonly id: string
  readonly name: string
  /** Tile size and anything else worth stating, already translated. */
  readonly subtitle: string
  /** The door there that leads back already, by its name; `null` when none does. */
  readonly wayBack?: string | null
}

/** A map that one tap makes and furnishes, with a door back. */
export interface DoorRoomOption {
  /** What is in it, already translated. */
  readonly about: string
  readonly picture: Gdk.Paintable | null
  /** The door is one of a house, so what is wanted most is to go inside. */
  readonly isFirst: boolean
  make(): void
}

/** What the user asked for by tapping a map. */
export interface DoorTargetChoice {
  readonly targetMapId: string
  /** Whether to place the return door once the arrival tile is tapped. */
  readonly addDoorBack: boolean
}

/**
 * Present the map picker for a door or a teleport action.
 *
 * The "Add a door back" switch sits here rather than after the tap,
 * where § 6.2 words it: asking before means the whole flow is one
 * question and one tap, and the person is deciding about the door they
 * are still looking at. It is on by default — a door the hero cannot
 * walk back out of is nearly always a mistake, not a design. A map that has a
 * way back gets no second one: that led past locked gates, and nobody saw it.
 * The switch stays on for the maps without one, a new one above all: nobody
 * would get out of it again.
 *
 * The door's own map is NOT filtered out: a staircase between two floors
 * of the same map is a door to itself, and refusing it would be a rule
 * the data does not have.
 */
export function presentDoorTargetDialog(
  parent: Gtk.Widget,
  options: {
    readonly maps: readonly DoorTargetMapOption[]
    readonly projectResource: GameProjectResource | null
    /** The map it leads to today, marked in the list. */
    readonly currentTargetMapId: string | null
    /** Only a door can have a door back, and only if the hero can come out beside it. */
    readonly doorBack: 'none' | 'offered' | 'no-room'
    readonly title?: string
    /** A room that is not there yet, for a door that has room for the way back. */
    readonly room?: DoorRoomOption | null
  },
  onChoose: (choice: DoorTargetChoice) => void,
  /** Make a map first and go on with it; `choose` takes its id. `null` offers none. */
  onNewMap: ((choose: (targetMapId: string) => void) => void) | null,
): void {
  const dialog = new Adw.Dialog({
    title: options.title ?? _('Goes to'),
    contentWidth: DIALOG_WIDTH,
    contentHeight: DIALOG_HEIGHT,
  })

  const doorBack = new Adw.SwitchRow({
    title: _('Add a door back'),
    subtitle:
      options.doorBack === 'no-room'
        ? _('There is no free tile next to this door for the hero to come out on.')
        : _('Place a door on the other map that leads back here, unless there is one.'),
    active: options.doorBack === 'offered',
    sensitive: options.doorBack === 'offered',
  })
  const doorBackGroup = new Adw.PreferencesGroup()
  doorBackGroup.add(doorBack)

  const choiceOf = (targetMapId: string, wayBack: string | null = null): DoorTargetChoice => ({
    targetMapId,
    addDoorBack: doorBack.get_active() && wayBack === null,
  })
  const mapsGroup = new Adw.PreferencesGroup({ title: _('Maps') })
  if (options.maps.length === 0) {
    // Only reachable with a one-map project, and then the honest answer
    // is that there is nowhere to go yet.
    mapsGroup.set_description(_('This project has no other map yet.'))
  }
  const mapRows: SearchableRow[] = []
  // What is chosen stands first: nobody scrolls through thirty maps to see it.
  const isChosen = ({ id }: DoorTargetMapOption) => id === options.currentTargetMapId
  for (const map of [...options.maps.filter(isChosen), ...options.maps.filter((one) => !isChosen(one))]) {
    const row = new Adw.ActionRow({
      title: map.name,
      subtitle: map.wayBack == null ? map.subtitle : wayBackText(map.wayBack),
      // Map names are user data: a map called "Cliffs <of> Doom" must
      // read as itself, not vanish into a broken tag.
      useMarkup: false,
      activatable: true,
    })
    row.add_prefix(thumbnail(map.id, options.projectResource))
    if (isChosen(map)) {
      row.add_suffix(new Gtk.Image({ iconName: 'object-select-symbolic', valign: Gtk.Align.CENTER }))
    }
    signalsOf(row).connect(row, 'activated', () => {
      // Close first: pick mode strips the editor down to its banner, and
      // a dialog still standing over it would hide the map to tap.
      dialog.close()
      onChoose(choiceOf(map.id, map.wayBack))
    })
    mapsGroup.add(row)
    mapRows.push({ row, text: map.name })
  }
  const roomRow = options.room && makeRoomRow(options.room, dialog)
  if (roomRow && !options.room?.isFirst) mapsGroup.add(roomRow)
  if (onNewMap) {
    // The first door of a game is made before the house it leads to.
    const newMap = new Adw.ButtonRow({ title: _('New map'), startIconName: 'list-add-symbolic' })
    signalsOf(newMap).connect(newMap, 'activated', () => {
      dialog.close()
      onNewMap((targetMapId) => onChoose(choiceOf(targetMapId)))
    })
    mapsGroup.add(newMap)
  }

  const page = new Adw.PreferencesPage()
  if (roomRow && options.room?.isFirst) {
    const roomGroup = new Adw.PreferencesGroup()
    roomGroup.add(roomRow)
    page.add(roomGroup)
  }
  if (options.doorBack !== 'none') page.add(doorBackGroup)
  page.add(mapsGroup)

  const view = new Adw.ToolbarView({ content: page })
  view.add_top_bar(new Adw.HeaderBar())
  addSearch(dialog, view, page, [{ widget: mapsGroup, rows: mapRows, stays: onNewMap !== null }], parent)
  dialog.set_child(view)
  discardWhenClosed(dialog).present(parent)
}

function wayBackText(name: string): string {
  if (!name) return _('There is a way back already.')
  // Translators: below the name of a map; %s is the name of a door on it.
  return _('There is a way back already: %s').replace('%s', () => name)
}

function makeRoomRow(room: DoorRoomOption, dialog: Adw.Dialog): Gtk.Widget {
  const row = new Adw.ActionRow({ title: _('Make a room inside'), subtitle: room.about, activatable: true })
  const picture = new Gtk.Image({ pixelSize: THUMB_PX, valign: Gtk.Align.CENTER })
  if (room.picture) picture.set_from_paintable(room.picture)
  else picture.set_from_icon_name('list-add-symbolic')
  row.add_prefix(picture)
  signalsOf(row).connect(row, 'activated', () => {
    dialog.close()
    room.make()
  })
  return row
}

/**
 * The row's map thumbnail — the project's real tiles, or a map icon when
 * the resource has no map under that id (a reference the loader could
 * not resolve). `MapPreview` fits the whole map into the square itself.
 */
function thumbnail(mapId: string, projectResource: GameProjectResource | null): Gtk.Widget {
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
