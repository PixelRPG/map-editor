import Gtk from '@girs/gtk-4.0'
import type { PersonCondition } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'
import { choicePickerRow, type PickerRow } from './choice-picker-row.ts'
import type { ComponentRefOptions } from './component-inspector.ts'
import { findPerson, personEntries, personName } from './person-picker.model.ts'
import { shownSpriteId } from './picture-picker.model.ts'

const PICTURE_PX = 40

/** The name of somebody a condition asks for, for its sentence. */
export function personLabel(refOptions: ComponentRefOptions, entityId: string): string {
  return personName(refOptions.placements ?? [], entityId) ?? _('somebody who is on no map')
}

function nobodyText(question: PersonCondition['type']): string {
  switch (question) {
    case 'comes-along':
      return _('Nobody on your maps can walk yet. Put a person on a map first.')
    case 'talked-to':
      return _('Nobody on your maps says anything yet. Give somebody a text first.')
  }
}

/** Show what `entityId` looks like in `image`, or the sign for a person. */
async function drawPerson(image: Gtk.Image, refOptions: ComponentRefOptions, entityId: string): Promise<void> {
  const visual = findPerson(refOptions.placements ?? [], entityId)?.visual
  image.set_name(entityId)
  image.set_from_icon_name('avatar-default-symbolic')
  const setId = visual?.spriteSetId
  if (!visual || typeof setId !== 'string' || !setId) return
  const sheet = await refOptions.pictureSheet?.(setId)
  // Somebody else was picked while the sheet loaded.
  if (!sheet || image.get_name() !== entityId) return
  const sprite = sheet.getSprite(shownSpriteId(visual, sheet.data))
  if (sprite) image.set_from_paintable(sprite.createPaintable({ keepAspectRatio: true }))
}

function personPicture(refOptions: ComponentRefOptions, entityId: string): Gtk.Image {
  const image = new Gtk.Image({ pixelSize: PICTURE_PX, valign: Gtk.Align.CENTER })
  void drawPerson(image, refOptions, entityId)
  return image
}

/** "Who?" for a condition or a goodbye: the chosen person by picture and name; a tap shows everybody to choose from. */
export function personPickerRow(
  refOptions: ComponentRefOptions,
  question: PersonCondition['type'],
  current: string,
  onPick: (entityId: string) => void,
  place?: string,
): PickerRow {
  const picture = new Gtk.Image({ pixelSize: PICTURE_PX, valign: Gtk.Align.CENTER })
  const things = () => refOptions.placements ?? []
  const picker = choicePickerRow({
    title: _('Who'),
    current,
    describe: (id) => (id ? (personName(things(), id) ?? _('This person is on no map')) : _('Not chosen yet')),
    choices: () => personEntries(things(), question, _('Thing without a name')),
    choicePicture: (id) => personPicture(refOptions, id),
    emptyText: nobodyText(question),
    onRefresh: (id) => void drawPerson(picture, refOptions, id),
    onPick,
    place,
  })
  picker.row.add_prefix(picture)
  return picker
}
