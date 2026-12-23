import { gettext as _, ngettext } from 'gettext'
import type { Facing, MoveStep } from '@pixelrpg/engine'
import { ARROWS, MOVE_PAUSES, type WayWords, wayText } from './move-route.model.ts'

/** The translated words of a way: every msgid a literal, so `xgettext` finds it. */

const counted = (sentence: string, n: number): string => sentence.replace('%d', String(n))

export function directionWord(dir: Facing): string {
  switch (dir) {
    case 'up':
      return _('Up')
    case 'down':
      return _('Down')
    case 'left':
      return _('Left')
    case 'right':
      return _('Right')
  }
}

/** "↑ Up": a direction is never the arrow alone. */
export const directionLabel = (dir: Facing): string => `${ARROWS[dir]} ${directionWord(dir)}`

function walkSentence(dir: Facing, tiles: number): string {
  switch (dir) {
    case 'up':
      return counted(ngettext('Walk %d tile up', 'Walk %d tiles up', tiles), tiles)
    case 'down':
      return counted(ngettext('Walk %d tile down', 'Walk %d tiles down', tiles), tiles)
    case 'left':
      return counted(ngettext('Walk %d tile left', 'Walk %d tiles left', tiles), tiles)
    case 'right':
      return counted(ngettext('Walk %d tile right', 'Walk %d tiles right', tiles), tiles)
  }
}

function faceSentence(dir: Facing): string {
  switch (dir) {
    case 'up':
      // Translators: a step of a walk: the walker turns to face up.
      return _('Turn to look up')
    case 'down':
      return _('Turn to look down')
    case 'left':
      return _('Turn to look left')
    case 'right':
      return _('Turn to look right')
  }
}

export function pauseLabels(): Record<'moment' | 'while' | 'long' | 'other', string> {
  return { moment: _('A moment'), while: _('A while'), long: _('A long time'), other: _('Its own time') }
}

function pauseSentence(ms: number): string {
  if (ms === MOVE_PAUSES.moment) return _('Wait a moment')
  if (ms === MOVE_PAUSES.while) return _('Wait a while')
  if (ms === MOVE_PAUSES.long) return _('Wait a long time')
  return _('Wait its own time')
}

/** One step as a whole sentence, the title of its row. */
export function stepSentence(step: MoveStep): string {
  if (step.kind === 'walk') return walkSentence(step.dir, step.tiles)
  return step.kind === 'face' ? faceSentence(step.dir) : pauseSentence(step.ms)
}

const wayWords = (): WayWords => ({
  // Translators: one walk inside a list of steps, "2 up"; %d counts tiles.
  walk: (dir, tiles) => {
    const words = { up: _('%d up'), down: _('%d down'), left: _('%d left'), right: _('%d right') }
    return words[dir].replace('%d', String(tiles))
  },
  face: (dir) => ({ up: _('look up'), down: _('look down'), left: _('look left'), right: _('look right') })[dir],
  pause: _('wait'),
  more: (n) => counted(ngettext('%d more step', '%d more steps', n), n),
})

/** The way in words, or that there is none yet. */
export const describeWay = (steps: readonly MoveStep[]): string => wayText(steps, wayWords()) || _('No steps yet')
