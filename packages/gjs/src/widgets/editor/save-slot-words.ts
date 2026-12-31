import { resolveText, type SaveCardFailure, SaveRefusal, type SaveSlotId, savedTime } from '@pixelrpg/engine'
import { gettext as _, ngettext } from 'gettext'
import { uiLocale } from '../../utils/ui-locale.ts'
import type { MemorySave, MemorySaves } from './game-memory.model.ts'

/** What the Saves rows of the Game memory page say. */

export function saveSlotTitle(slotId: SaveSlotId): string {
  return slotId === 'auto' ? _('Automatic save') : _('Slot %s').replace('%s', () => slotId)
}

/** What a slot holds, a line each. */
export function saveSlotText(save: MemorySave): string {
  const lines = save.failure ? [failureText(save.failure)] : []
  if (save.kind === 'empty') lines.push(_('Empty'))
  else if (save.kind === 'damaged') lines.push(_('This save is damaged'))
  else {
    const time = savedTime(save.savedAt, uiLocale())
    lines.push(
      [resolveText(save.mapName, uiLocale(), uiLocale()), playTimeText(save.playTimeMs)].filter(Boolean).join(' · '),
    )
    if (time) lines.push(resolveText(time, uiLocale(), 'en'))
    if (save.newer) lines.push(_('From a newer version'))
  }
  return lines.join('\n')
}

/** Where "Save now" goes. */
export function saveTargetText(target: MemorySaves['target']): string {
  if (!target) return _('No slot is free')
  return (target.isFree ? _('Into slot %s') : _('Over slot %s, the oldest')).replace('%s', () => target.slotId)
}

function playTimeText(ms: number): string {
  const minutes = Math.floor(ms / 60_000)
  if (minutes < 1) return _('Less than a minute')
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return [
    hours > 0 && ngettext('%d hour', '%d hours', hours).replace('%d', String(hours)),
    rest > 0 && ngettext('%d minute', '%d minutes', rest).replace('%d', String(rest)),
  ]
    .filter(Boolean)
    .join(' ')
}

function failureText(failure: SaveCardFailure): string {
  switch (failure) {
    case SaveRefusal.Busy:
      return _('Not saved: something is still going on in the game')
    case SaveRefusal.Defeated:
      return _('Not saved: the hero has no hearts left')
    case SaveRefusal.Elsewhere:
      return _('Not saved: somebody is in the middle of a talk on another map')
    case SaveRefusal.Away:
      return _(
        'Not saved: somebody is away in the middle of a talk. Wait for them, or choose “Stop waiting” in the game',
      )
    default:
      return _('Not saved')
  }
}
