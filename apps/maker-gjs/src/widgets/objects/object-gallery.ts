import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { type ComponentData, type EntityDefinition, isCharacterEntity } from '@pixelrpg/engine'
import { type ComponentRefOptions, itemPictureImage, type Picture, PeerDots, signalsOf } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'
import type { EntityTemplate } from '../../services/entity-templates.ts'
import { thingIcon } from '../../services/entity-visuals.ts'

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
  const icon = isCharacter ? 'avatar-default-symbolic' : thingIcon(object)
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

/** What the page of an empty list offers, § 4.9's four in its order. All of them are in the "New thing" dialog. */
const EMPTY_STATE_TEMPLATE_IDS = ['door', 'chest', 'sign', 'item']

/** One row for each, which says what it is; a tap makes the thing and opens it. */
export function buildTemplateRows(
  templates: readonly EntityTemplate[],
  onPick: (templateId: string) => void,
): Adw.ActionRow[] {
  return EMPTY_STATE_TEMPLATE_IDS.flatMap((id) => {
    const template = templates.find((t) => t.id === id)
    if (!template) return []
    const row = new Adw.ActionRow({
      title: _(template.label),
      subtitle: _(template.description),
      activatable: true,
    })
    row.add_prefix(new Gtk.Image({ iconName: template.icon }))
    row.add_suffix(new Gtk.Image({ iconName: 'list-add-symbolic', cssClasses: ['dim-label'] }))
    signalsOf(row).connect(row, 'activated', () => onPick(id))
    return [row]
  })
}
