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
        }
      : {
          me: _('You left. You keep your own copy of the game.'),
          peer: _('%s stopped sharing. You keep your own copy of the game.'),
          lost: _('%s is gone, the connection broke. You keep your own copy of the game.'),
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
