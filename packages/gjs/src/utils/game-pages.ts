import { gettext as _ } from 'gettext'

/** What the pages of the game are called, by the id of the section; the msgids are the ones its blueprint uses. */
export const GAME_PAGE_TITLES = {
  start: () => _('Start'),
  rules: () => _('Rules'),
  languages: () => _('Languages'),
  look: () => _('Look'),
  tasks: () => _('Tasks'),
  items: () => _('Items'),
  sounds: () => _('Sounds'),
  flags: () => _('What it remembers'),
  routines: () => _('Scenes'),
  checkup: () => _('Checkup'),
  about: () => _('About'),
} as const satisfies Record<string, () => string>
