import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { fillOnceOpen, signalsOf } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import type { LeftToDo } from '../../services/left-to-do.ts'
import type { CheckupLink, CheckupRow, CheckupSeverity } from '../../services/game-checkup.model.ts'
import { checkupRowText } from './checkup-words.ts'
import type { ItemPictures } from './item-pictures.ts'
import { usageTitle } from './usage-title.ts'

/** How the row's prefix icon reads at a glance. */
interface SeverityLook {
  readonly icon: string
  /** Adwaita colour class, or `null` to leave the icon the plain label colour. */
  readonly cssClass: string | null
}

const SEVERITY_LOOKS: Record<CheckupSeverity, SeverityLook> = {
  // A problem stops the game from running, but nothing is broken or
  // lost, so it is a warning rather than an error: the Game page's job
  // here is a to-do list, not an alarm.
  problem: { icon: 'dialog-warning-symbolic', cssClass: 'warning' },
  hint: { icon: 'dialog-information-symbolic', cssClass: null },
  ready: { icon: 'object-select-symbolic', cssClass: 'success' },
  note: { icon: 'dialog-information-symbolic', cssClass: 'dim-label' },
}

/**
 * One row of the Checkup list. Activatable whenever there is somewhere
 * to go — the row IS the deep link (REDESIGN.md § 4.5), so there is no
 * "Fix" button beside it to aim at. `solved` ticks it off.
 */
export function buildCheckupRow(row: CheckupRow, onActivate: (() => void) | null, solved = false): Adw.ActionRow {
  const text = checkupRowText(row.fact)
  const actionRow = new Adw.ActionRow({
    title: text.title,
    subtitle: solved ? _('Done') : text.subtitle,
    // Map and door names are user data: a door called "Gate <of> Doom"
    // must read as itself rather than vanish into a broken tag.
    useMarkup: false,
    activatable: onActivate !== null,
  })

  actionRow.add_prefix(severityIcon(solved ? 'ready' : row.severity))

  if (onActivate) {
    actionRow.add_suffix(new Gtk.Image({ iconName: 'go-next-symbolic', valign: Gtk.Align.CENTER }))
    signalsOf(actionRow).connect(actionRow, 'activated', onActivate)
  }
  return actionRow
}

function severityIcon(severity: CheckupSeverity): Gtk.Image {
  const look = SEVERITY_LOOKS[severity]
  const icon = new Gtk.Image({ iconName: look.icon, valign: Gtk.Align.CENTER })
  if (look.cssClass) icon.add_css_class(look.cssClass)
  return icon
}

/** A finding about several: it opens to name each, with its own way there. `unfolded` keeps which ones are open. */
export function buildCheckupGroup(
  row: CheckupRow & Required<Pick<CheckupRow, 'places'>>,
  follow: (link: CheckupLink) => void,
  unfolded: Set<string>,
): Adw.ExpanderRow {
  const { title, subtitle } = checkupRowText(row.fact)
  const group = new Adw.ExpanderRow({ title, subtitle, useMarkup: false, expanded: unfolded.has(row.id) })
  group.add_prefix(severityIcon(row.severity))
  const signals = signalsOf(group)
  signals.connect(group, 'notify::expanded', () => {
    if (group.expanded) unfolded.add(row.id)
    else unfolded.delete(row.id)
  })
  const addPlace = (place: (typeof row.places)[number]) => {
    const { mapName, link } = place
    const one = new Adw.ActionRow({
      title: usageTitle(place) || _('A door goes nowhere'),
      // The row of a map would say its own name twice.
      subtitle: mapName && place.ownerKind !== 'map' ? _('On the map “%s”.').replace('%s', () => mapName) : '',
      useMarkup: false,
      activatable: link !== null,
    })
    if (link) {
      one.add_suffix(new Gtk.Image({ iconName: 'go-next-symbolic', valign: Gtk.Align.CENTER }))
      signals.connect(one, 'activated', () => follow(link))
    }
    group.add_row(one)
  }
  fillOnceOpen(group, () => row.places.forEach(addPlace))
  return group
}

/** What the rows of {@link buildLeftGroup} do. */
export interface LeftActions {
  follow(link: CheckupLink): void
  /** Put one away as meant to be so, or bring it back. */
  setMeantSo(left: LeftToDo, isMeant: boolean): void
  /** Which groups somebody opened or closed; the others are open where there are few rows. */
  readonly opened: Map<string, boolean>
  readonly pictures: ItemPictures
}

const meantSoButtonName = ({ kind, id }: LeftToDo): string => `meant-so-${kind}-${id}`

/** The button in `list` that puts `left` away. */
export function meantSoButton(list: Gtk.Widget, left: LeftToDo): Gtk.Widget | null {
  if (list.get_name() === meantSoButtonName(left)) return list
  for (let child = list.get_first_child(); child; child = child.get_next_sibling()) {
    const found = meantSoButton(child, left)
    if (found) return found
  }
  return null
}

/** Everything of one kind that is left to do, or that is meant to be so. */
export function buildLeftGroup(
  row: CheckupRow & Required<Pick<CheckupRow, 'left'>>,
  isShort: boolean,
  { follow, setMeantSo, opened, pictures }: LeftActions,
): Adw.ExpanderRow {
  const isMeant = row.id === 'left:meant-so'
  const group = new Adw.ExpanderRow({
    title: checkupRowText(row.fact).title,
    useMarkup: false,
    expanded: opened.get(row.id) ?? (isShort && !isMeant),
  })
  const signals = signalsOf(group)
  signals.connect(group, 'notify::expanded', () => opened.set(row.id, group.expanded))
  const addLeft = (left: LeftToDo) => {
    const one = new Adw.ActionRow({ title: left.name, useMarkup: false, activatable: true })
    if (left.kind === 'item') one.add_prefix(pictures.placeFor(left.id))
    const words = isMeant ? _('Show it again') : _('That is meant so')
    const button = new Gtk.Button({
      name: meantSoButtonName(left),
      iconName: isMeant ? 'edit-undo-symbolic' : 'object-select-symbolic',
      tooltipText: words,
      valign: Gtk.Align.CENTER,
      cssClasses: ['flat'],
    })
    // Three buttons with the same name say nothing to whoever only hears them.
    button.update_property([Gtk.AccessibleProperty.LABEL], [`${left.name}: ${words}`])
    signals.connect(button, 'clicked', () => setMeantSo(left, !isMeant))
    one.add_suffix(button)
    one.add_suffix(new Gtk.Image({ iconName: 'go-next-symbolic', valign: Gtk.Align.CENTER }))
    signals.connect(one, 'activated', () => follow(left.link))
    group.add_row(one)
  }
  fillOnceOpen(group, () => row.left.forEach(addLeft))
  return group
}

/** The row under a finding that puts it right on the spot. */
export function buildCheckupFixRow(title: string, onActivate: () => void): Adw.ButtonRow {
  const row = new Adw.ButtonRow({ title })
  signalsOf(row).connect(row, 'activated', onActivate)
  return row
}
