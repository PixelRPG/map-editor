import type Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'

import type { GdkSpriteSetResource } from '../../sprite/resource/GdkSpriteSetResource.ts'
import { animationTitle } from '../cast/animation-title.ts'
import { animationChoices, animationsOf, asksForAnimation } from './animation-picker.model.ts'
import { choicePickerRow, type PickerChoice } from './choice-picker-row.ts'
import { movingPicture } from './moving-picture.ts'

const PICTURE_PX = 48

export interface AnimationPickerOptions {
  readonly title: string
  pictureSheet(spriteSetId: string): Promise<GdkSpriteSetResource | null>
  /** `''` = the picture stands still. */
  onPick(animationId: string): void
}

export interface AnimationPickerRow {
  readonly row: Adw.ActionRow
  /** The animation `stored` of these pictures. Does not tell `onPick`. */
  show(spriteSetId: string, stored: string): void
}

/** "Animation": what the pictures of a thing can do, moving and in the words of the Characters page. */
export function animationPickerRow({ title, pictureSheet, onPick }: AnimationPickerOptions): AnimationPickerRow {
  let sheet: GdkSpriteSetResource | null = null
  let isLoaded = false
  let asked = ''
  let current = ''
  const animations = () => animationsOf(sheet?.data)
  const isMissing = (id: string) => isLoaded && id !== '' && !animations().some((animation) => animation.id === id)
  const wordFor = (id: string) => (id === '' ? _('No animation') : animationTitle(id))
  // Translators: under the name of an animation that the pictures of a thing lack.
  const missingText = () => _('These pictures do not have it')

  const picker = choicePickerRow({
    title,
    current,
    clearable: false,
    emptyText: '',
    choices: () =>
      animationChoices(animations(), current).map((value): PickerChoice => {
        const detail = isMissing(value) ? missingText() : undefined
        return { value, label: wordFor(value), detail }
      }),
    describe: (value) => (isMissing(value) ? `${wordFor(value)}\n${missingText()}` : wordFor(value)),
    choicePicture: (value) => {
      const frames = animations().find(({ id }) => id === value)?.frames
      if (frames) return movingPicture(sheet, frames, PICTURE_PX)
      return new Gtk.Image({ pixelSize: PICTURE_PX, valign: Gtk.Align.CENTER })
    },
    onPick: (value) => {
      current = value
      onPick(value)
    },
  })

  const draw = () => {
    picker.select(current)
    picker.row.set_visible(asksForAnimation(animations(), current))
  }
  const load = async (spriteSetId: string) => {
    const loaded = spriteSetId ? await pictureSheet(spriteSetId) : null
    if (asked !== spriteSetId) return
    sheet = loaded
    isLoaded = loaded !== null
    draw()
  }

  draw()
  return {
    row: picker.row,
    show(spriteSetId, stored) {
      current = stored
      if (asked !== spriteSetId) {
        asked = spriteSetId
        sheet = null
        isLoaded = false
        // Asked again on every draw would be a flash; a set that is edited comes with a new page.
        void load(spriteSetId)
      }
      draw()
    },
  }
}
