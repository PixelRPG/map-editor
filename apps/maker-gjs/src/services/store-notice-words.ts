import { fillPlaceholders } from '@pixelrpg/gjs/placeholders'
import { gettext as _, ngettext } from 'gettext'

import type { ProjectStoreNotice } from './project-store-events.ts'

/** So much of what a friend wrote fits into a sentence about it. */
const SHOWN_WORDS = 40

/** `removed-under` has a message of its own, together with the page that was open. */
type NoticeInWords = Exclude<ProjectStoreNotice, { kind: 'removed-under' }>

/** What a person reads when the store has something to say; `friend` is who builds along. */
export function noticeWords(notice: NoticeInWords, friend: string): string {
  switch (notice.kind) {
    case 'image-copy-failed':
      return _('Could not copy the image into the project')
    case 'files-left-out':
      return notice.names.length === 1
        ? _('“%s” did not come along. It is too large or broken.').replace('%s', () => notice.names[0])
        : ngettext(
            '%d file did not come along. It is too large or broken.',
            '%d files did not come along. They are too large or broken.',
            notice.names.length,
          ).replace('%d', String(notice.names.length))
    case 'tiles-kept':
      return notice.isAll
        ? _('This is different now. Nothing was undone.')
        : ngettext(
            '%d tile stays. Somebody changed it since.',
            '%d tiles stay. Somebody changed them since.',
            notice.count,
          ).replace('%d', String(notice.count))
    case 'overruled':
      return overruledWords(notice, friend)
    case 'sound-copy-failed':
      return _('Could not copy the sound into the project')
    case 'sprite-set-save-failed':
      return _('Could not save the pictures')
    case 'project-save-failed':
      return _('The game could not be saved. Is its folder still there?')
    case 'entity-save-failed':
      return _('“%s” could not be saved. Everything else is safe.').replace('%s', () => notice.name)
    case 'of-newer-maker':
      return notice.names.length === 1
        ? // Translators: %s is a person or a thing in the game, like “Granny”.
          _('“%s” can do something that only a newer Maker knows. It all stays in your game.').replace(
            '%s',
            () => notice.names[0],
          )
        : ngettext(
            '%d of your people and things can do something that only a newer Maker knows. It all stays in your game.',
            '%d of your people and things can do something that only a newer Maker knows. It all stays in your game.',
            notice.names.length,
          ).replace('%d', String(notice.names.length))
    case 'map-save-failed':
      return _('Could not save the map')
    case 'maps-wait':
      return _('Your friends are still playing. Stop the game to change this.')
    case 'sheet-deleted':
      // Translators: first the name of the other person, then of a picture with tiles that was in the hand here.
      return fillPlaceholders(_('%s deleted the tiles “%s”.'), friend, notice.name)
    case 'sheet-kept':
      // Translators: first the name of the other person, then of a picture both have in their game.
      return fillPlaceholders(_('%s deleted “%s”. It stays, because it is still in use.'), friend, notice.name)
    case 'step-gone':
      // Translators: one of the pictures something moves through; %s is the other person.
      return _('%s deleted the step you just drew on.').replace('%s', () => friend)
    case 'sheet-back':
      // Translators: first the name of the other person, then of a picture that was deleted here.
      return fillPlaceholders(_('%s is using “%s”, so it is back.'), friend, notice.name)
    case 'sprite-set-imported':
      return _('Imported the pictures “%s”').replace('%s', () => notice.name)
  }
}

function overruledWords({ words, theirs }: { words: string; theirs: string }, friend: string): string {
  const sentence = !words
    ? // Translators: two people changed one thing at once; %s is the other person, whose choice stays.
      _('%s changed the same thing at the same moment. That choice counts now.')
    : theirs
      ? // Translators: two people wrote in one field at once; first the other person, then what is in the field.
        _('%s wrote here at the same moment. Now it says “%s”.')
      : // Translators: two people wrote in one field at once; %s is the other person, who emptied it.
        _('%s emptied this at the same moment.')
  return fillPlaceholders(sentence, friend, startOf(theirs))
}

/** The friend saw the words and wrote others: not in the same moment. */
export function writtenOverWords(theirs: string, friend: string): string {
  const sentence = theirs
    ? // Translators: the other person replaced words written here; first their name, then what is there now.
      _('%s wrote over it. Now it says “%s”.')
    : // Translators: the other person emptied a field with words written here; %s is their name.
      _('%s emptied it.')
  return fillPlaceholders(sentence, friend, startOf(theirs))
}

function startOf(words: string): string {
  return words.length > SHOWN_WORDS ? `${words.slice(0, SHOWN_WORDS).trimEnd()}…` : words
}
