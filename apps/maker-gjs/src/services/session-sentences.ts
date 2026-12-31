import type { ShutWhy } from '@pixelrpg/home-line'
import { fillPlaceholders } from '@pixelrpg/gjs/placeholders'
import { gettext as _ } from 'gettext'

import type { SessionEnd } from './session-service.ts'
import type { WayBack } from './way-back.ts'

/** What a person reads when a shared session is over, whoever ended it. */
export function endSentence({ role, by, peerName }: SessionEnd): string {
  const sentences =
    role === 'host'
      ? {
          me: _('You are not sharing any more.'),
          peer: _('%s left. You are still sharing, with the same code.'),
          lost: _('The connection to %s broke. You are still sharing, with the same code.'),
          // Translators: %s is a friend whose device or network was too slow to go on.
          slow: _('%s could not keep up and is out. You are still sharing, with the same code.'),
        }
      : {
          me: _('You left. A copy of the game stays with you, on the start page.'),
          peer: _('%s stopped sharing. A copy of the game stays with you, on the start page.'),
          // Translators: %s is the friend whose game it is. Short: with its button it lies over the map of a phone.
          lost: _('The connection to %s broke. You keep a copy.'),
          // Translators: %s is the friend whose game it is. Short: with its button it lies over the map of a phone.
          slow: _('The connection to %s was too slow. You keep a copy.'),
        }
  return sentences[by].replace('%s', () => peerName ?? _('Somebody'))
}

/** What a host reads when one of several friends is gone. */
export function leftSentence({ by, peerName }: Pick<SessionEnd, 'by' | 'peerName'>): string {
  const sentences = {
    me: _('%s left.'),
    peer: _('%s left.'),
    lost: _('The connection to %s broke. The same code lets them in again.'),
    slow: _('%s could not keep up and is out. The same code lets them in again.'),
  }
  return sentences[by].replace('%s', () => peerName ?? _('Somebody'))
}

/** What a host reads who opens a game again that was shared when it closed. */
export function builtTogetherSentence(friends: readonly string[]): string {
  // Translators: %s is a friend or several, "Ben" or "Ben, Ida". They built in this game together the last time.
  return _('You were building here with %s.').replace('%s', () => friends.join(', '))
}

/** What a guest reads who is out of the game, once the friend is there again. */
export function sharedAgainSentence({ who, game }: Pick<WayBack, 'who' | 'game'>): string {
  // Translators: a friend, and the name of the game both built.
  return fillPlaceholders(_('%s is sharing “%s” again.'), who ?? _('Somebody'), game)
}

/** What a guest reads who found nobody on the way back. */
export function notSharedNow({ who }: Pick<WayBack, 'who'>): string {
  // Translators: %s is a friend whose game somebody wants to get back into.
  return _('%s is not sharing this game right now. Are you in the same Wi-Fi?').replace(
    '%s',
    () => who ?? _('Somebody'),
  )
}

/** What a guest reads once the copy is open. `own`: the name of the version they made alone before. */
export function joinedSentence(own: string | null): string {
  if (own === null) return _('You are in! Open a map and build together.')
  return _('You are in! Your own version stays: “%s”. You find it on the start page.').replace('%s', () => own)
}

/** What a guest reads who is in again after a break, on the map they were on. */
export function backSentence(who: string | null): string {
  // Translators: %s is a friend whose game it is. The connection to them had broken.
  return _('You are building with %s again.').replace('%s', () => who ?? _('Somebody'))
}

/** Tells the versions a person made alone from the shared copy of the same name. */
export function ownVersionName(name: string, version: number): string {
  const title = version === 1 ? _('%s (your version)') : _('%s (your version %d)').replace('%d', () => `${version}`)
  return title.replace('%s', () => name)
}

/** For who wanted to join a game that another version of the app shares. */
export function doNotMatchSentence(): string {
  return `${_('Your two Makers do not match.')} ${_('Update both of them, then try again.')}`
}

/** For who shares the game: they did nothing themselves just now, so it begins with what happened. */
export function doNotMatchAtDoorSentence(): string {
  return `${_('Somebody wanted to join, but your two Makers do not match.')} ${_('Update both of them, then try again.')}`
}

/** GStreamer lacks what a line to another device is made of. The second line is for whoever helps with it. */
export function cannotConnectSentence(): string {
  const sentence = _('This device cannot connect to others. Ask somebody who knows their way around it.')
  return `${sentence}\n${_('(For them: “webrtc” or “nice” is missing in GStreamer.)')}`
}

/** Why nobody can come into the run that is on, for the person who wanted to let them in. */
export function doorShutSentence(why: ShutWhy): string {
  const sentences = {
    nameless: () => _('First you need a name. Go back and try again.'),
    unsupported: cannotConnectSentence,
    other: () => _('That did not work. Go back and try again.'),
  }
  return sentences[why]()
}
