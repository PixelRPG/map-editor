import { gettext as _ } from 'gettext'

import type { GuestEnd, GuestStage, PlaceNow } from './run-guest.ts'
import { cannotConnectSentence } from './session-sentences.ts'

/** `named` with the friend in it, or `else_` where nobody knows what they are called. */
const about = (who: string | null, named: string, unnamed: string): string =>
  who === null ? unnamed : named.replace('%s', () => who)

/** What somebody reads who is on the way into a friend's run. */
export function stageSentence(stage: Exclude<GuestStage, { at: 'over' | 'waiting' }>, who: string | null): string {
  switch (stage.at) {
    case 'knocking':
      // Translators: %s is a friend whose game somebody wants to play along in.
      return about(who, _('We are knocking at %s’s door …'), _('We are knocking …'))
    case 'asked':
      return about(who, _('%s still has to say Yes.'), _('Somebody there still has to say Yes.'))
    case 'coming':
      // On a phone the sign would else stand alone in the next line.
      return _('The game is coming: %d %').replace('%d %', () => `${Math.floor(stage.share * 100)}\u00a0%`)
    case 'opening':
      return _('One moment …')
    case 'searching':
      return about(who, _('One moment, we are looking for %s …'), _('One moment, we are looking for your friend …'))
    case 'playing':
      return stage.looksOn ? _('Every place is taken. You are watching.') : ''
  }
}

/** What somebody reads who waits for the next run. */
export function waitingWords(isBroken: boolean, who: string | null): { title: string; more: string } {
  if (isBroken) {
    return {
      title: _('The game does not start here yet.'),
      more: about(
        who,
        // Translators: %s is a friend who made the game and can mend it.
        _('When %s has changed something and plays again, it is tried once more.'),
        _('When your friend has changed something and plays again, it is tried once more.'),
      ),
    }
  }
  return {
    // Translators: %s is a friend in whose game somebody plays along, and who changes something in it now.
    title: about(who, _('%s is building some more.'), _('Your friend is building some more.')),
    more: _('It goes on in a moment.'),
  }
}

/** What the start page says to somebody who had a place in a friend's run when the app was closed or crashed. */
export function keptRunWords({ who, isOver }: PlaceNow): { title: string; more: string } {
  if (isOver) {
    return {
      title: about(who, _('%s could not wait any longer.'), _('Your friend could not wait any longer.')),
      more: _('When the game is still on, you see it here. Then just knock again.'),
    }
  }
  return {
    // Translators: %s is a friend in whose game somebody plays along. Put no ending behind a name: "von %s", for Lukas, too.
    title: about(who, _('Back to %s’s game'), _('Back to your friend’s game')),
    more: _('Your place is kept for now.'),
  }
}

export interface EndWords {
  readonly title: string
  /** What to do about it, or a kind word. */
  readonly more?: string
  /** Whether it makes sense to try once more. */
  readonly canRetry: boolean
}

/** What they read when they did not get in, or when it is over. */
export function endWords(why: GuestEnd, who: string | null): EndWords {
  const silent = about(who, _('%s’s device does not answer.'), _('The other device does not answer.'))
  switch (why) {
    case 'they-left':
      return {
        title: about(who, _('%s has stopped.'), _('Your friend has stopped.')),
        more: _('It was nice that you were there!'),
        canRetry: false,
      }
    case 'sent-away':
      return {
        title: _('You are not in the game any more.'),
        more: _('You can knock again if you like.'),
        canRetry: true,
      }
    case 'lost':
      return {
        title: about(who, _('The connection to %s is gone.'), _('The connection is gone.')),
        canRetry: true,
      }
    case 'too-late':
      return {
        title: _('That took too long.'),
        more: _('You can knock again if you like.'),
        canRetry: true,
      }
    case 'turned-away':
      return { title: about(who, _('%s does not want to right now.'), _('Not right now.')), canRetry: true }
    case 'not-answered':
      return { title: about(who, _('%s has not answered yet.'), _('Nobody has answered yet.')), canRetry: true }
    case 'not-found':
    case 'no-relay':
      return { title: _('No game found.'), more: _('Are you in the same Wi-Fi?'), canRetry: true }
    case 'full':
      return { title: _('Nobody else fits in right now.'), canRetry: true }
    case 'other-version':
      return {
        title: _('Your two Makers do not match.'),
        more: _('Update both of them, then try again.'),
        canRetry: true,
      }
    case 'is-building':
      return {
        title: about(who, _('%s is building right now.'), _('Somebody is building there right now.')),
        more: _('Try again in a moment.'),
        canRetry: true,
      }
    case 'other-kind':
      return { title: about(who, _('%s is building and not playing.'), _('Nobody is playing there.')), canRetry: true }
    case 'unsupported':
      return { title: _('This device cannot play along.'), more: cannotConnectSentence(), canRetry: false }
    case 'no-game':
      return { title: _('The game did not arrive in one piece.'), canRetry: true }
    case 'busy':
    case 'too-many-tries':
    case 'no-answer':
    case 'failed':
      return { title: silent, canRetry: true }
  }
}
