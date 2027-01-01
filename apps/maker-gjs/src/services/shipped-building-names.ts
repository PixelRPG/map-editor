import { N_ } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'

/**
 * What the buildings of the games that come with the app are called, and their
 * parts and colours. Sheets have these names as plain English (those of the
 * starter are from `scripts/roguelike-buildings.mjs`), so the catalogue has to
 * be told about them here.
 */
export const SHIPPED_BUILDING_NAMES: ReadonlySet<string> = new Set([
  N_('House'),
  // Translators: a house with a pointed roof in the middle of its front.
  N_('Gable house'),
  N_('Castle'),
  N_('Market stall'),
  N_('Room'),
  N_('Cave'),
  N_('Red house'),
  // Translators: words somebody may type to find a ready-made house, as many as you like, with spaces between them. The first word is shown as an example.
  N_('House houses building home village'),
  // Translators: words somebody may type to find a ready-made castle, as many as you like, with spaces between them. The first word is shown as an example.
  N_('Castle castles tower towers fortress knight'),
  // Translators: words somebody may type to find a ready-made market stall, as many as you like, with spaces between them. The first word is shown as an example.
  N_('Market stall stalls shop booth sell'),
  // Translators: words somebody may type to find an empty room, as many as you like, with spaces between them. The first word is shown as an example.
  N_('Room rooms indoors inside walls'),
  // Translators: words somebody may type to find a ready-made cave, as many as you like, with spaces between them. The first word is shown as an example.
  N_('Cave caves cavern'),
  // Translators: a part of a house, above the colours it can have.
  N_('Wall'),
  // Translators: a part of a house, above the colours it can have.
  N_('Roof'),
  // Translators: the flags on the towers of a castle, above the colours they can have.
  N_('Flags'),
  // Translators: the striped cloth over a market stall, above the colours it can have.
  N_('Cloth'),
  // Translators: the floor of a room, above the colours it can have.
  N_('Floor'),
  // Translators: the rocks around a cave, above the colours they can have.
  N_('Rocks'),
  N_('Sand'),
  N_('Grey'),
  N_('Light blue'),
  N_('Brown'),
  N_('Orange'),
  N_('Red'),
  N_('Turquoise'),
  N_('Green'),
  N_('Wood'),
  N_('Light'),
  N_('Brown with grass'),
  N_('Grey with grass'),
])

/** `name` in the words of the app; one that somebody gave stays as it is. */
export const buildingWords = (name: string): string => (SHIPPED_BUILDING_NAMES.has(name) ? _(name) : name)
