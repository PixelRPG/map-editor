import { gettext as _ } from 'gettext'

import type { SessionEnd } from './session-service.ts'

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
          lost: _('%s is gone, the connection broke. A copy of the game stays with you, on the start page.'),
          // Translators: %s is the friend whose game it is.
          slow: _('The connection to %s was too slow. A copy of the game stays with you, on the start page.'),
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

/** What a guest reads once the copy is open. `own`: the name of the version they made alone before. */
export function joinedSentence(own: string | null): string {
  if (own === null) return _('You are in! Open a map and build together.')
  return _('You are in! Your own version stays: “%s”. You find it on the start page.').replace('%s', () => own)
}

/** Tells the versions a person made alone from the shared copy of the same name. */
export function ownVersionName(name: string, version: number): string {
  const title = version === 1 ? _('%s (your version)') : _('%s (your version %d)').replace('%d', `${version}`)
  return title.replace('%s', () => name)
}
