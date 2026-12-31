/**
 * Put `values` into a translated sentence, in ONE pass: `%1$s`, `%2$s`, … by
 * their number, or else each `%s` and `%d` in the order they stand there.
 *
 * Not a chain of `.replace()`, which would also fill a placeholder in what it
 * has just inserted: somebody may call a map `100%s`. And not a string as the
 * replacement, in which `$&` and `$$` have a meaning of their own. Numbers are
 * for a sentence whose translation has the values in another order.
 *
 * A placeholder with no value is left standing rather than blanked, so
 * a mistranslated string shows up as itself instead of as a sentence
 * with a hole in it.
 */
export function fillPlaceholders(template: string, ...values: readonly (string | number)[]): string {
  const numbered = /%(\d+)\$[sd]/g
  if (template.search(numbered) >= 0) {
    return template.replace(numbered, (all, index: string) => String(values[Number(index) - 1] ?? all))
  }
  let next = 0
  return template.replace(/%[sd]/g, (all) => String(values[next++] ?? all))
}
