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
