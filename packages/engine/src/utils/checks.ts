/*
 * Small checks of a value nobody has looked at: it comes out of a file or from another device. They are put
 * together to the shape of a whole record, as in `led-payload.ts`. Each answers and none throws.
 */

/** Fields of an object nobody has checked. */
export type Raw = Record<string, unknown>

export type Check = (value: unknown) => boolean

/** What has to be in each field. */
export type Shape = Readonly<Record<string, Check>>

/** `value` as an object with keys, or `null` for everything else, arrays included. */
export function asObject(value: unknown): Raw | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : null
}

/** Any string, the empty one too. */
export const isString: Check = (value) => typeof value === 'string'
export const isFlag: Check = (value) => typeof value === 'boolean'
export const isIndex: Check = (value) => Number.isInteger(value)
export const isStringOrNull: Check = (value) => value === null || isString(value)

/** Nothing at all, or something `check` takes. */
export const maybe =
  (check: Check): Check =>
  (value) =>
    value === undefined || check(value)

/** An object with each of these fields. What is beside them nobody looks at. */
export const of =
  (shape: Shape): Check =>
  (value) => {
    const raw = asObject(value)
    return raw !== null && Object.entries(shape).every(([field, check]) => check(raw[field]))
  }

/** A list, also an empty one, of entries `check` takes. */
export const list =
  (check: Check): Check =>
  (value) =>
    Array.isArray(value) && value.every(check)
