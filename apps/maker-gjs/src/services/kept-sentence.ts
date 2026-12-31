import { gettext as _ } from 'gettext'
import type { FriendsWork } from '@pixelrpg/engine'

/** Why an undo or redo left something as it is: `friend` worked on it. */
export function keptSentence(work: FriendsWork, friend: string | null | undefined): string {
  return sentenceOf(work).replace('%s', () => friend ?? _('somebody'))
}

function sentenceOf(work: FriendsWork): string {
  switch (work) {
    case 'layer-drawn':
      // Translators: an undo would have taken the layer away; %s is the other person.
      return _('The layer stays, %s drew on it.')
    case 'layer-filled':
      // Translators: an undo would have taken the layer away; %s is the other person.
      return _('The layer stays, %s put something on it.')
    case 'layer-changed':
      // Translators: an undo would have taken the layer away; %s is the other person.
      return _('The layer stays, %s changed something on it.')
    case 'layer-moved':
      // Translators: an undo would have moved the layer back; %s is the other person.
      return _('The layer stays here, %s moved it.')
    case 'thing-changed':
      // Translators: an undo would have taken the thing away; %s is the other person.
      return _('This stays, %s changed it.')
  }
}
