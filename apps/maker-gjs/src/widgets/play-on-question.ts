import Adw from '@girs/adw-1'
import { RETURN_MS } from '@pixelrpg/engine'
import { enterPressesBlue, signalsOf } from '@pixelrpg/gjs'
import type { BrokenRun } from '@pixelrpg/home-line'
import { fillPlaceholders } from '@pixelrpg/gjs/placeholders'
import { gettext as _ } from 'gettext'

import { formatRelativeTime } from '../services/recent-time.ts'
import { TIME_WORDS } from './recent-project-row.ts'

/** What the question says of a run. */
export type RunToGoOnWith = Pick<BrokenRun, 'gameName' | 'aliveAt' | 'isBuilding'> & {
  readonly friends: ReadonlyArray<Pick<BrokenRun['friends'][number], 'name'>>
  readonly save: Pick<BrokenRun['save'], 'savedAt'>
}

/** "Keep playing?", asked once when the app is there again. */
export function buildPlayOnDialog(run: RunToGoOnWith): Adw.AlertDialog {
  const heading = _('Keep playing?')
  const dialog = enterPressesBlue(new Adw.AlertDialog({ heading, body: wordsNow(run) }))
  dialog.add_response('no', _('Not now'))
  dialog.add_response('yes', _('Keep playing'))
  dialog.set_close_response('no')
  dialog.set_default_response('yes')
  dialog.set_response_appearance('yes', Adw.ResponseAppearance.SUGGESTED)
  // In a narrow window the focus would begin on "Not now", and Enter press that. `enterPressesBlue` is
  // for a window that gets another size meanwhile: the buttons are laid out anew, and none has the focus.
  dialog.set_focus(dialog.get_default_widget())
  const left = run.aliveAt + RETURN_MS - Date.now()
  if (left > 0) {
    // The question may stand there for longer than they look for us.
    const timer = setTimeout(() => dialog.set_body(wordsNow(run)), left + 1)
    signalsOf(dialog).connect(dialog, 'closed', () => clearTimeout(timer))
  }
  return dialog
}

/** Resolves with the answer; closing it is a No. */
export function askToPlayOn(parent: Adw.ApplicationWindow, run: RunToGoOnWith): Promise<boolean> {
  return new Promise((resolve) => {
    const dialog = buildPlayOnDialog(run)
    dialog.connect('response', (_dialog, answer) => resolve(answer === 'yes'))
    dialog.present(parent)
  })
}

function wordsNow(run: RunToGoOnWith): string {
  return [whatHappened(run), whoComesBack(run)].filter(Boolean).join('\n\n')
}

function whatHappened({ gameName, save, aliveAt, isBuilding }: RunToGoOnWith): string {
  const savedAt = Date.parse(save.savedAt ?? '') || aliveAt
  const words = isBuilding
    ? // Translators: %1$s is the name of a game, %2$s when it was saved, like "today, 14:32".
      _(
        '“%1$s” closed while you were building. What you built is still there. You all go on playing from where it was saved last: %2$s.',
      )
    : // Translators: %1$s is the name of a game, %2$s when it was saved, like "today, 14:32".
      _('“%1$s” closed in the middle of playing. It goes on from where it was saved last: %2$s.')
  return fillPlaceholders(words, gameName, formatRelativeTime(savedAt, Date.now(), TIME_WORDS))
}

function whoComesBack({ friends, aliveAt }: RunToGoOnWith): string {
  if (friends.length === 0) return ''
  const isLookedFor = Date.now() - aliveAt < RETURN_MS
  if (friends.length > 1)
    return isLookedFor
      ? _('Your friends are looking for you and come back by themselves.')
      : _('Your friends can knock again then.')
  // Translators: %s is a friend with a device of their own, who was in the game.
  const words = isLookedFor
    ? _('%s is looking for you and comes back without knocking.')
    : _('%s can knock again then.')
  return words.replace('%s', () => friends[0]?.name ?? _('Somebody'))
}
