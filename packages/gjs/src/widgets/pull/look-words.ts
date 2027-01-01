import type { HouseLook, HousePart, RampName } from '@pixelrpg/drawing'
import { HOUSE_PARTS, kindOf } from '@pixelrpg/drawing'
import { gettext as _ } from 'gettext'

import { fillPlaceholders } from '../../utils/placeholders.ts'

// Translators: what a house in another colour is called, as "blue roof". Two of them are put together with "%1$s and %2$s" below.
const WORDS: Readonly<Record<HousePart, Readonly<Record<RampName, () => string>>>> = {
  roof: {
    red: () => _('red roof'),
    orange: () => _('orange roof'),
    yellow: () => _('yellow roof'),
    green: () => _('green roof'),
    turquoise: () => _('turquoise roof'),
    blue: () => _('blue roof'),
    violet: () => _('violet roof'),
    pink: () => _('pink roof'),
    brown: () => _('brown roof'),
    grey: () => _('grey roof'),
  },
  wall: {
    red: () => _('red walls'),
    orange: () => _('orange walls'),
    yellow: () => _('yellow walls'),
    green: () => _('green walls'),
    turquoise: () => _('turquoise walls'),
    blue: () => _('blue walls'),
    violet: () => _('violet walls'),
    pink: () => _('pink walls'),
    brown: () => _('brown walls'),
    grey: () => _('grey walls'),
  },
  door: {
    red: () => _('red door'),
    orange: () => _('orange door'),
    yellow: () => _('yellow door'),
    green: () => _('green door'),
    turquoise: () => _('turquoise door'),
    blue: () => _('blue door'),
    violet: () => _('violet door'),
    pink: () => _('pink door'),
    brown: () => _('brown door'),
    grey: () => _('grey door'),
  },
}

/** What a house in this look is called: "Blue roof", "Violet roof and yellow door". */
export function lookWords(look: HouseLook): string {
  const words = HOUSE_PARTS.flatMap((part) => (look[part] ? [WORDS[part][kindOf(look[part])]()] : []))
  // Translators: two parts of a house with their colours, as "blue roof" and "yellow door".
  const all = words.reduce((said, one) => fillPlaceholders(_('%1$s and %2$s'), said, one))
  return all.charAt(0).toLocaleUpperCase() + all.slice(1)
}
