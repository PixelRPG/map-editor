import { gettext as _ } from 'gettext'

/** The words a picture is found by, for each part of a tag like `bed-red`. The sheets carry the tags in English. */
const WORDS = (): Readonly<Record<string, string>> => ({
  // Translators: this and the next ones are words somebody may type to find pictures, as many as you like, with spaces between them. The first word is shown as an example of what one can look for.
  tree: _('Tree forest fir'),
  bush: _('Bush hedge plant'),
  house: _('House building wall roof window'),
  door: _('Door gate'),
  fence: _('Fence'),
  chest: _('Chest treasure box'),
  sign: _('Sign board'),
  water: _('Water lake sea river'),
  pool: _('Pool water'),
  grass: _('Grass meadow lawn'),
  path: _('Path way road'),
  stone: _('Stone rock paving'),
  sand: _('Sand beach desert'),
  dirt: _('Earth dirt ground'),
  floor: _('Floor ground'),
  leaves: _('Leaves'),
  bed: _('Flowers flower bed'),
  rug: _('Rug carpet'),
  carpet: _('Carpet rug'),
})

const COLOURS = (): Readonly<Record<string, string>> => ({
  // Translators: this and the next ones are colours somebody may type to find pictures; all the forms of the word help.
  red: _('red'),
  white: _('white'),
  blue: _('blue'),
  green: _('green'),
  orange: _('orange'),
  purple: _('purple'),
  teal: _('teal'),
  autumn: _('autumn'),
})

/** What somebody may type to find a picture tagged `tag`. */
export function pictureWords(tag: string): string {
  const words = { ...WORDS(), ...COLOURS() }
  return tag
    .split('-')
    .map((part) => words[part] ?? '')
    .join(' ')
}

/** One word for each kind of picture among `tags`, in the order of the list. */
export function picturesToLookFor(tags: ReadonlySet<string>): string[] {
  const parts = new Set([...tags].flatMap((tag) => tag.split('-')))
  const shown = Object.entries(WORDS()).filter(([part]) => parts.has(part))
  return [...new Set(shown.map(([, words]) => words.split(' ')[0]))]
}
