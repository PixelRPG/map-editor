export const DIGIT_WIDTH = 3
export const DIGIT_HEIGHT = 5

const DIGITS = [
  '### #.# #.# #.# ###',
  '.#. ##. .#. .#. ###',
  '### ..# ### #.. ###',
  '### ..# .## ..# ###',
  '#.# #.# ### ..# ..#',
  '### #.. ### ..# ###',
  '### #.. ### #.# ###',
  '### ..# ..# .#. .#.',
  '### #.# ### #.# ###',
  '### #.# ### ..# ###',
]

/** The rows of one digit, `#` where it is drawn: the core has no font. */
export function digitRows(digit: number): readonly string[] {
  return DIGITS[digit].split(' ')
}
