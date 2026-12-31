import { gettext as _ } from 'gettext'

import { NotCarried } from '../services/carried-things.ts'

/** Why a thing cannot be carried, in the list of the app and for an assistant. */
export const WHY_NOT: Readonly<Record<NotCarried, () => string>> = {
  [NotCarried.Somebody]: () => _('People are not carried'),
  [NotCarried.Enemy]: () => _('This is an enemy'),
  [NotCarried.PickedUp]: () => _('Your hero picks it up and keeps it'),
  [NotCarried.LeadsAway]: () => _('It leads somewhere'),
  [NotCarried.Sells]: () => _('Things are sold here'),
  [NotCarried.Bed]: () => _('Your hero sleeps here'),
  [NotCarried.Opens]: () => _('It opens and lets your hero through'),
  [NotCarried.SteppedOn]: () => _('Something happens when your hero steps on it'),
  [NotCarried.DoesSomething]: () => _('The button does something else here'),
  [NotCarried.Unseen]: () => _('It has no picture yet'),
  [NotCarried.PartOfMore]: () => _('It is part of something bigger'),
}
