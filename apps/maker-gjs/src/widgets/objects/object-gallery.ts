import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { type ComponentData, type EntityDefinition, isCharacterEntity } from '@pixelrpg/engine'
import { appendCard, type ComponentRefOptions, itemPictureImage, type Picture, PeerDots } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'
import type { EntityTemplate } from '../../services/entity-templates.ts'

const THING_PICTURE_PX = 48
/** An icon is no picture of the thing, and does not shout. */
const THING_ICON_PX = 32

/** A gallery row plus the presence cluster the view feeds (§ 4.7). */
export interface ObjectRow {
  readonly row: Adw.ActionRow
  readonly peerDots: PeerDots
}

/** What the thing looks like; what is not to be seen in the game has none, and shows its icon. */
export function pictureOf({ components }: EntityDefinition): Picture | null {
  const visual = components.find(({ type }) => type === 'visual')
  const { spriteSetId, spriteId } = visual ?? ({} as Partial<ComponentData>)
  return typeof spriteSetId === 'string' && spriteSetId !== '' ? { spriteSetId, spriteId: Number(spriteId ?? 0) } : null
}

/**
 * One gallery row. Things is the GENERAL lens, so it lists characters
 * too — flagged with a person icon + a "Character" badge to make clear
 * they are also on the Characters page (edited nicely over there).
 *
 * The presence cluster is built with the row rather than on demand:
 * `Adw.ActionRow.add_suffix` only ever appends, so a later insert would
 * have to take the chevron out and put it back. It starts hidden and
 * costs a solo project one empty box per row.
 */
export function buildObjectRow(
  object: EntityDefinition,
  pictureSheet: ComponentRefOptions['pictureSheet'],
  onActivate: () => void,
): ObjectRow {
  const isCharacter = isCharacterEntity(object)
  const row = new Adw.ActionRow({
    title: object.name || object.id,
    activatable: true,
    useMarkup: false,
    subtitleLines: 1,
  })
  const icon = isCharacter ? 'avatar-default-symbolic' : (object.editorData?.icon ?? 'view-grid-symbolic')
  const picture = pictureOf(object)
  const image = picture ? itemPictureImage(picture, pictureSheet) : new Gtk.Image({ iconName: icon })
  // As large as the people on their page: a picture is found faster than a word.
  image.set_pixel_size(picture ? THING_PICTURE_PX : THING_ICON_PX)
  image.set_size_request(THING_PICTURE_PX, THING_PICTURE_PX)
  image.set_margin_top(6)
  image.set_margin_bottom(6)
  row.add_prefix(image)
  if (isCharacter) {
    row.add_suffix(
      new Gtk.Label({ label: _('Character'), valign: Gtk.Align.CENTER, cssClasses: ['caption', 'accent'] }),
    )
  }
  const peerDots = new PeerDots()
  row.add_suffix(peerDots)
  row.add_suffix(new Gtk.Image({ iconName: 'go-next-symbolic', cssClasses: ['dim-label'] }))
  row.connect('activated', onActivate)
  return { row, peerDots }
}

/**
 * The template archetypes the empty state offers as one-click tiles —
 * § 4.9's four, in its order. A tap creates and opens the thing on the
 * spot; the full grid (and the name page) is the "New thing" dialog.
 */
const EMPTY_STATE_TEMPLATE_IDS = ['door', 'chest', 'sign', 'item']

/** Fill the empty state's relationship diagram: Graphics → Characters → Things. */
export function buildRelationshipDiagram(slot: Gtk.Box): void {
  // msgids stay literal here so extraction sees them.
  const chips: Array<[string, string, boolean]> = [
    [_('Graphics'), _('art'), false],
    [_('Characters'), _('who'), false],
    [_('Things'), _('placed on maps'), true],
  ]
  chips.forEach(([title, sub, accent], i) => {
    if (i > 0) {
      slot.append(
        new Gtk.Image({
          iconName: 'go-next-symbolic',
          cssClasses: ['dim-label'],
          valign: Gtk.Align.CENTER,
          marginStart: 8,
          marginEnd: 8,
        }),
      )
    }
    const chip = new Gtk.Box({
      orientation: Gtk.Orientation.VERTICAL,
      cssClasses: accent ? ['card', 'objects-rel-chip', 'objects-rel-accent'] : ['card', 'objects-rel-chip'],
    })
    chip.append(new Gtk.Label({ label: title, cssClasses: accent ? ['heading', 'accent'] : ['heading'] }))
    chip.append(new Gtk.Label({ label: sub, cssClasses: ['caption', 'dim-label'] }))
    slot.append(chip)
  })
}

/**
 * Fill the empty state's template tiles. They reuse the same creation
 * path as the "+" template chooser.
 */
export function buildTemplateTiles(
  slot: Gtk.FlowBox,
  templates: readonly EntityTemplate[],
  onPick: (templateId: string) => void,
): void {
  for (const id of EMPTY_STATE_TEMPLATE_IDS) {
    const template = templates.find((t) => t.id === id)
    if (!template) continue
    const button = new Gtk.Button({ cssClasses: ['flat', 'objects-template-tile'] })
    const row = new Gtk.Box({ orientation: Gtk.Orientation.HORIZONTAL, spacing: 8 })
    row.append(new Gtk.Image({ iconName: template.icon }))
    row.append(new Gtk.Label({ label: _(template.label) }))
    button.set_child(row)
    button.connect('clicked', () => onPick(template.id))
    appendCard(slot, button)
  }
}
