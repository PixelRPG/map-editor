import Adw from '@girs/adw-1'
import type Gtk from '@girs/gtk-4.0'
import { discardWhenClosed } from '@pixelrpg/gjs'
import { ngettext, gettext as _ } from 'gettext'

import type { SoundRow } from '../../services/game-sounds.model.ts'
import { soundUsageWords } from './sound-words.ts'
import { usageTitle } from './usage-title.ts'

/** More lines than this fill a phone. */
const MOST_LINES = 5

/** Say why a sound stays: where it is played. */
export function presentSoundInUse(parent: Gtk.Widget, { name, usages }: SoundRow): void {
  const more = usages.length - MOST_LINES
  const dialog = new Adw.AlertDialog({
    heading: _('“%s” is still in use').replace('%s', () => name),
    body: [
      ...usages.slice(0, MOST_LINES).map((usage) => `${usageTitle(usage)}: ${soundUsageWords(usage)}`),
      ...(more > 0
        ? [ngettext('And in %d more place.', 'And in %d more places.', more).replace('%d', String(more))]
        : []),
      _('Choose another sound there first. Then you can delete this one.'),
    ].join('\n'),
  })
  dialog.add_response('close', _('OK'))
  discardWhenClosed(dialog).present(parent)
}
