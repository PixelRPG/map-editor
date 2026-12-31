/** As many letters of somebody else's name fit into a sentence on a small screen. */
export const MAX_NAME_LETTERS = 24

/**
 * A name a stranger wrote, fit to be shown in a sentence of ours: one short
 * line without anything that is not seen or that turns the words around it.
 * `null` when nothing is left of it.
 */
export function plainName(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const letters = value
    // It is somebody else's: no more of it is looked at than could be of use.
    .slice(0, MAX_NAME_LETTERS * 20)
    .normalize('NFC')
    .replace(/[\p{Zs}\p{Zl}\p{Zp}\t\n\r]+/gu, ' ')
    .replace(/\p{C}/gu, '')
    // Marks can be piled up until they cover the lines above.
    .replace(/(\p{M}{2})\p{M}+/gu, () => '$1')
    .trim()
  // By whole letters: half of a pair is shown as a box.
  return [...letters].slice(0, MAX_NAME_LETTERS).join('').trim() || null
}
