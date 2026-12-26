import Adw from '@girs/adw-1'
import type Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import { MAX_MAP_SIDE, MIN_MAP_SIDE } from '@pixelrpg/engine'
import {
  calmNumberRow,
  confirmDestructive,
  discardChildren,
  enterPressesBlue,
  presentWithField,
  signalsOf,
} from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'
import { nameList } from '../name-list.ts'
import { KEPT_DAYS } from '../../services/deleted-parts.ts'
import type { EntityUses } from '../../services/entity-deletion.ts'
import {
  MAP_SIZE_PRESETS,
  type MapGround,
  type MapSize,
  type MapSizePresetKey,
} from '../../services/project-store-maps.ts'

/**
 * The World view's map dialogs — New map, Delete map.
 * Built imperatively like `objects/object-dialogs.ts` rather than as
 * composite templates, because each one is a single throwaway form
 * with no state to keep between presentations.
 *
 * Rename and Duplicate are not here: both are a name prompt, which
 * `promptRename` from `@pixelrpg/gjs` already is.
 */

/** `name` of the Custom toggle — not a {@link MAP_SIZE_PRESETS} key. */
const CUSTOM = 'custom'

/** What the user asked for in the New map dialog. */
export interface NewMapRequest {
  name: string
  size: MapSize
  /** The Tiles + Floor answer; absent when the project has no tileset. */
  ground?: MapGround
}

/** A tileset the Tiles row offers, with the pictures its Floor row shows. */
export interface TilesetChoice {
  id: string
  name: string
  /** One tile standing for the whole set. */
  preview: Gdk.Paintable | null
  /** `name` is `null` for a tile nobody gave one. */
  floors: readonly { spriteId: number; name: string | null; paintable: Gdk.Paintable }[]
  /** The floor chosen to begin with: the ground the set declares, else Empty. */
  ground?: number
}

/** A starter pack the dialog offers while the project has no tileset. */
export interface StarterOffer {
  id: string
  name: string
  preview: Gdk.Paintable | null
}

/** Side of a Tiles / Floor picture, px — big enough for a fingertip. */
const PICK_SIZE = 56

/** Of a longer name under a picture the rest is in its tooltip. */
const CAPTION_CHARS = 14

/** A flat toggle holding a picture (and optionally a caption). */
function pickButton(paintable: Gdk.Paintable | null, caption: string | null, tooltip: string): Gtk.ToggleButton {
  const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 4, halign: Gtk.Align.CENTER })
  const image = paintable ? Gtk.Image.new_from_paintable(paintable) : new Gtk.Image()
  image.set_pixel_size(PICK_SIZE)
  box.append(image)
  if (caption) {
    // One line: a row that scrolls sideways takes its height from one, and cuts off a second.
    const label = new Gtk.Label({
      label: caption,
      ellipsize: 3,
      widthChars: Math.min(caption.length, CAPTION_CHARS),
      maxWidthChars: CAPTION_CHARS,
    })
    label.add_css_class('caption')
    box.append(label)
  }
  // The ring goes with the choice, not with a finger that only scrolls the row.
  const button = new Gtk.ToggleButton({ child: box, tooltipText: tooltip, focusOnClick: false })
  signalsOf(button).connect(button, 'toggled', () => {
    if (button.get_active()) button.grab_focus()
  })
  button.add_css_class('flat')
  button.update_property([Gtk.AccessibleProperty.LABEL], [tooltip])
  return button
}

/** Display order of the size presets, with the caption § 6.1 gives each. */
const PRESETS: readonly { key: MapSizePresetKey; label: () => string; caption: () => string }[] = [
  { key: 'small', label: () => _('Small'), caption: () => _('one screen') },
  { key: 'medium', label: () => _('Medium'), caption: () => _('a village') },
  { key: 'large', label: () => _('Large'), caption: () => _('a forest') },
]

/** `20 × 14` — the tile dimensions, with the typographic multiplication sign. */
export function sizeText(size: MapSize): string {
  return `${size.columns} × ${size.rows}`
}

/**
 * A tap into the suggested name takes all of it, so typing replaces it. The
 * second tap sets the cursor as ever.
 */
export function selectOnFirstTap(row: Adw.EntryRow): void {
  const suggested = row.get_text()
  let first = true
  const tap = new Gtk.GestureClick()
  tap.set_propagation_phase(Gtk.PropagationPhase.CAPTURE)
  // The text sets its cursor for the mouse at the press, for a finger when it lifts: after both.
  const take = () => {
    if (!first) return
    first = false
    if (row.get_text() !== suggested) return
    GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
      row.select_region(0, -1)
      return GLib.SOURCE_REMOVE
    })
  }
  signalsOf(row).connect(tap, 'end', take)
  signalsOf(row).connect(tap, 'cancel', take)
  row.add_controller(tap)
}

/**
 * Present the New map dialog (REDESIGN.md § 6.1): a name, pre-filled
 * with the next free number and selected for overtyping, plus the three
 * size presets. Full view adds a Custom toggle revealing two spin rows,
 * so the preset buttons stay the only size control a child has to read.
 *
 * Tiles picks the tileset the map paints with (the one the open map
 * uses is preselected) and Floor the tile that fills the ground, or
 * Empty; the ground the tileset declares is preselected. A project with no tileset shows the starter packs instead;
 * tapping one adds it and turns the row into the normal Tiles choice.
 *
 * `onCreate` runs with a trimmed, non-empty name; cancelling calls
 * nothing.
 */
export function presentNewMapDialog(
  parent: Gtk.Widget,
  options: {
    suggestedName: string
    fullView: boolean
    tilesets: readonly TilesetChoice[]
    selectedTilesetId: string | null
    starterOffers: readonly StarterOffer[]
    addStarterPack: (packId: string) => Promise<TilesetChoice | null>
  },
  onCreate: (request: NewMapRequest) => void,
): void {
  const dialog = enterPressesBlue(new Adw.AlertDialog({ heading: _('New map') }))

  const nameRow = new Adw.EntryRow({ title: _('Name'), text: options.suggestedName, activatesDefault: true })
  selectOnFirstTap(nameRow)
  const nameGroup = new Adw.PreferencesGroup()
  nameGroup.add(nameRow)

  const toggles = new Adw.ToggleGroup({ canShrink: true })
  for (const preset of PRESETS) toggles.add(new Adw.Toggle({ name: preset.key, label: preset.label() }))
  if (options.fullView) toggles.add(new Adw.Toggle({ name: CUSTOM, label: _('Custom') }))
  toggles.set_active_name('small')

  // Echoes the chosen preset in words and tiles. The captions are a
  // label rather than each toggle's tooltip alone: a touch user never
  // sees a tooltip, and "one screen" is the part that makes the choice
  // mean something.
  const caption = new Gtk.Label({ halign: Gtk.Align.CENTER, marginTop: 6 })
  caption.add_css_class('caption')
  caption.add_css_class('dim-label')

  const sizeBox = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL })
  sizeBox.append(toggles)
  sizeBox.append(caption)
  const sizeGroup = new Adw.PreferencesGroup({ title: _('Size') })
  sizeGroup.add(sizeBox)

  const columnsRow = calmNumberRow(
    new Adw.SpinRow({
      title: _('Columns'),
      adjustment: new Gtk.Adjustment({ lower: MIN_MAP_SIDE, upper: MAX_MAP_SIDE, stepIncrement: 1, pageIncrement: 10 }),
    }),
  )
  const rowsRow = calmNumberRow(
    new Adw.SpinRow({
      title: _('Rows'),
      adjustment: new Gtk.Adjustment({ lower: MIN_MAP_SIDE, upper: MAX_MAP_SIDE, stepIncrement: 1, pageIncrement: 10 }),
    }),
  )
  columnsRow.set_value(MAP_SIZE_PRESETS.small.columns)
  rowsRow.set_value(MAP_SIZE_PRESETS.small.rows)
  const customGroup = new Adw.PreferencesGroup({ visible: false })
  customGroup.add(columnsRow)
  customGroup.add(rowsRow)

  const chosenSize = (): MapSize => {
    const key = toggles.get_active_name()
    // Rounded because a spin row's value is a double: `digits: 0` only
    // controls what it DISPLAYS, and 3.5 columns breaks tile math.
    if (key === CUSTOM) {
      return { columns: Math.round(columnsRow.get_value()), rows: Math.round(rowsRow.get_value()) }
    }
    return MAP_SIZE_PRESETS[(key ?? 'small') as MapSizePresetKey]
  }

  const refreshSize = () => {
    const key = toggles.get_active_name()
    const custom = key === CUSTOM
    customGroup.set_visible(custom)
    if (custom) {
      caption.set_label(sizeText(chosenSize()))
      return
    }
    const preset = PRESETS.find((p) => p.key === key) ?? PRESETS[0]
    caption.set_label(`${preset.caption()} · ${sizeText(MAP_SIZE_PRESETS[preset.key])}`)
  }
  signalsOf(toggles).connect(toggles, 'notify::active-name', refreshSize)
  signalsOf(columnsRow).connect(columnsRow, 'notify::value', refreshSize)
  signalsOf(rowsRow).connect(rowsRow, 'notify::value', refreshSize)
  refreshSize()

  // Tiles + Floor. `tilesets` grows when a starter pack is added.
  const tilesets: TilesetChoice[] = [...options.tilesets]
  let tilesetId = tilesets.find((t) => t.id === options.selectedTilesetId)?.id ?? tilesets[0]?.id ?? null
  let floorSpriteId: number | undefined

  const tilesGroup = new Adw.PreferencesGroup({ title: _('Tiles') })
  const floorGroup = new Adw.PreferencesGroup({ title: _('Floor') })
  const rowOf = (): Gtk.Box => new Gtk.Box({ orientation: Gtk.Orientation.HORIZONTAL, spacing: 6 })
  const scroller = (child: Gtk.Widget): Gtk.ScrolledWindow =>
    new Gtk.ScrolledWindow({
      child,
      hscrollbarPolicy: Gtk.PolicyType.AUTOMATIC,
      vscrollbarPolicy: Gtk.PolicyType.NEVER,
      propagateNaturalHeight: true,
    })

  const buildFloor = () => {
    const set = tilesets.find((t) => t.id === tilesetId)
    floorGroup.set_visible(set != null)
    if (!set) return
    const row = rowOf()
    const empty = pickButton(null, _('Empty'), _('Empty'))
    row.append(empty)
    const choices: [Gtk.ToggleButton, number | undefined][] = [[empty, undefined]]
    for (const floor of set.floors) {
      const button = pickButton(floor.paintable, floor.name, floor.name ?? _('Floor tile'))
      button.set_group(empty)
      row.append(button)
      choices.push([button, floor.spriteId])
    }
    const [chosen, id] = choices.find(([, spriteId]) => spriteId === set.ground) ?? choices[0]
    chosen.set_active(true)
    floorSpriteId = id
    for (const [button, id] of choices) {
      signalsOf(button).connect(button, 'toggled', () => {
        if (button.get_active()) floorSpriteId = id
      })
    }
    // Replace the previous row.
    discardChildren(floorGroupBox)
    floorGroupBox.append(scroller(row))
  }
  const floorGroupBox = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL })
  floorGroup.add(floorGroupBox)

  const buildTiles = () => {
    discardChildren(tilesGroupBox)
    const row = rowOf()
    if (tilesets.length > 0) {
      let first: Gtk.ToggleButton | null = null
      for (const set of tilesets) {
        const button = pickButton(set.preview, set.name, set.name)
        if (first) button.set_group(first)
        else first = button
        button.set_active(set.id === tilesetId)
        signalsOf(button).connect(button, 'toggled', () => {
          if (!button.get_active() || tilesetId === set.id) return
          tilesetId = set.id
          buildFloor()
        })
        row.append(button)
      }
    } else {
      // Nothing to pick yet: one tap on a pack adds it and the row becomes the choice above.
      for (const offer of options.starterOffers) {
        const button = pickButton(offer.preview, offer.name, _('Add %s').replace('%s', offer.name))
        signalsOf(button).connect(button, 'clicked', () => {
          button.set_sensitive(false)
          void options.addStarterPack(offer.id).then((added) => {
            if (!added) {
              button.set_sensitive(true)
              return
            }
            tilesets.push(added)
            tilesetId = added.id
            buildTiles()
            buildFloor()
          })
        })
        row.append(button)
      }
    }
    tilesGroupBox.append(scroller(row))
    tilesGroup.set_visible(tilesets.length > 0 || options.starterOffers.length > 0)
  }
  const tilesGroupBox = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL })
  tilesGroup.add(tilesGroupBox)
  buildTiles()
  buildFloor()

  const body = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 12 })
  body.append(nameGroup)
  body.append(sizeGroup)
  body.append(tilesGroup)
  body.append(floorGroup)
  body.append(customGroup)
  dialog.set_extra_child(body)

  dialog.add_response('cancel', _('Cancel'))
  dialog.add_response('create', _('Create'))
  dialog.set_response_appearance('create', Adw.ResponseAppearance.SUGGESTED)
  dialog.set_default_response('create')
  dialog.set_close_response('cancel')
  // Enter on an empty name would close the dialog and make no map.
  signalsOf(nameRow).connect(nameRow, 'changed', () =>
    dialog.set_response_enabled('create', nameRow.get_text().trim() !== ''),
  )
  dialog.connect('response', (_d: Adw.AlertDialog, response: string) => {
    const name = nameRow.get_text().trim()
    if (response !== 'create' || !name) return
    const set = tilesets.find((t) => t.id === tilesetId)
    onCreate({
      name,
      size: chosenSize(),
      ground: set ? { spriteSetId: set.id, floorSpriteId } : undefined,
    })
  })

  presentWithField(dialog, nameRow, parent)
}

export interface MapToDelete {
  name: string
  /** The maps with a door that leads to it. */
  doorsOn: readonly string[]
  /** The people of a shared session who are on it right now. */
  visitors: readonly string[]
}

/**
 * What deleting a map takes along: who is on it, and the maps with doors that
 * lead INTO it — every one of them stops working. Neither can be seen from the atlas by
 * somebody who does not look for it.
 */
export function mapDeleteBody(map: MapToDelete): string {
  const sentence = _('“%s” and everything on it will be deleted.').replace('%s', () => map.name)
  // Concatenated rather than one msgid with two placeholders: a map name
  // containing a literal "%s" would otherwise swallow the second one.
  // Translators: %s is a list of the maps that have a door to the map that is deleted.
  const doors = _('Doors on %s lead here and will stop working.').replace('%s', () => nameList(map.doorsOn))
  const visitors = map.visitors.map((name) => _('%s is on this map right now.').replace('%s', () => name))
  // Translators: %d is a number of days, always more than one.
  const wayBack = _('You can bring the map back for %d days.').replace('%d', String(KEPT_DAYS))
  return [...visitors, sentence, ...(map.doorsOn.length > 0 ? [doors] : []), wayBack].join(' ')
}

/** Ask before a map is deleted, with {@link mapDeleteBody}. */
export function confirmMapDelete(parent: Gtk.Widget, map: MapToDelete, onConfirmed: () => void): void {
  const body = mapDeleteBody(map)
  void confirmDestructive(parent, { heading: _('Delete map?'), body }).then((confirmed) => {
    if (confirmed) onConfirmed()
  })
}

/** Ask before a thing or person of the library is deleted that is used. */
export function confirmUsedThingDelete(
  parent: Gtk.Widget,
  names: readonly string[],
  { maps, askers, needers }: EntityUses,
  onConfirmed: () => void,
): void {
  const isOne = names.length === 1
  const heading = isOne
    ? _('Delete “%s”?').replace('%s', () => names[0])
    : // Translators: things or people chosen in a list; %d is always more than one.
      _('Delete these %d?').replace('%d', String(names.length))
  // Translators: %s is a list of maps.
  const gone = _('Gone from these maps too: %s.').replace('%s', () => nameList(maps))
  // Translators: %s is a list of tasks, things and routines with a condition about the person who is deleted.
  const asked = _('Still asked for by: %s.').replace('%s', () => nameList(askers))
  // Translators: %s is a list of scenes, routines and things with a step about the person who is deleted.
  const needed = _('Missing then in: %s.').replace('%s', () => nameList(needers))
  const body = [
    ...(maps.length > 0 ? [gone] : []),
    ...(needers.length > 0 ? [needed] : []),
    ...(askers.length > 0 ? [asked] : []),
    // Translators: %d is a number of days, always more than one.
    (isOne ? _('It can be brought back for %d days.') : _('Each of them can be brought back for %d days.')).replace(
      '%d',
      String(KEPT_DAYS),
    ),
  ].join('\n')
  void confirmDestructive(parent, { heading, body }).then((confirmed) => {
    if (confirmed) onConfirmed()
  })
}

/** Say that a map did not open, and why where it is known. `tryAgain` where another try can help. */
export function presentMapDidNotOpen(
  parent: Gtk.Widget,
  { name, file }: { name: string; file?: string },
  tryAgain?: () => void,
): void {
  const dialog = new Adw.AlertDialog({
    heading: _('The map “%s” did not open').replace('%s', () => name),
    body: file
      ? _('Its file “%s” is missing, broken or from a newer app. The rest of your game is fine.').replace(
          '%s',
          () => file,
        )
      : _('It is still there, and nothing on it was changed. Your other maps are fine.'),
  })
  dialog.add_response('close', _('OK'))
  if (tryAgain) {
    dialog.add_response('again', _('Try again'))
    dialog.connect('response::again', tryAgain)
  }
  dialog.present(parent)
}
