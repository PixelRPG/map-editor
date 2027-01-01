import { Refusal } from './tool.ts'

/**
 * What a model wrote, field by field. A key nobody knows is refused and not
 * passed over, for the model would take it for done.
 */
export class Asked {
  private readonly fields: Readonly<Record<string, unknown>>

  constructor(
    value: unknown,
    private readonly keys: readonly string[],
    private readonly where = '',
  ) {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw new Refusal(`${where || 'The call'} has to be an object with some of: ${keys.join(', ')}.`)
    }
    const strange = Object.keys(value).filter((key) => !keys.includes(key))
    if (strange.length > 0) {
      const names = strange.map((key) => `"${this.nameOf(key)}"`).join(', ')
      const there = keys.length > 0 ? `There are: ${keys.join(', ')}.` : 'It takes no fields.'
      throw new Refusal(`There is no ${names}. ${there}`)
    }
    this.fields = value as Record<string, unknown>
  }

  has(key: string): boolean {
    return this.fields[key] !== undefined && this.fields[key] !== null
  }

  /** The fields that were written, in their order. */
  written(): readonly string[] {
    return Object.keys(this.fields).filter((key) => this.has(key))
  }

  /** The field for an {@link Asked} of its own. */
  value(key: string): unknown {
    return this.fields[key]
  }

  /** What is in a field, with the fields it may have itself. */
  within(key: string, keys: readonly string[]): Asked {
    return new Asked(this.fields[key], keys, this.nameOf(key))
  }

  /** Only these fields of it. */
  only(keys: readonly string[]): Asked {
    return new Asked(Object.fromEntries(keys.map((key) => [key, this.fields[key]])), keys, this.where)
  }

  nameOf(key: string): string {
    return this.where ? `${this.where}.${key}` : key
  }

  text(key: string): string | undefined {
    return this.read(key, 'a text', (value): value is string => typeof value === 'string')
  }

  neededText(key: string): string {
    return this.text(key) ?? this.refuse(key, 'is missing')
  }

  number(key: string): number | undefined {
    return this.read(key, 'a whole number', (value): value is number => Number.isInteger(value))
  }

  /** One that has to be there, from `least` to `most`. */
  numberFrom(key: string, least: number, most: number): number {
    const value = this.number(key) ?? this.refuse(key, 'is missing')
    if (value >= least && value <= most) return value
    return this.refuse(key, `has to be from ${least} to ${most}, not ${value}`)
  }

  flag(key: string): boolean {
    return this.read(key, 'true or false', (value): value is boolean => typeof value === 'boolean') ?? false
  }

  oneOf<T extends string>(key: string, words: readonly T[]): T | undefined {
    const isOne = (value: unknown): value is T => words.some((word) => word === value)
    return this.read(key, `one of ${words.join(', ')}`, isOne)
  }

  /** A list of texts; one text alone counts as a list of it. */
  texts(key: string): readonly string[] | undefined {
    if (typeof this.fields[key] === 'string') return [this.fields[key]]
    const isTexts = (value: unknown): value is string[] =>
      Array.isArray(value) && value.every((one) => typeof one === 'string')
    return this.read(key, 'a list of texts', isTexts)
  }

  list(key: string): readonly unknown[] | undefined {
    return this.read(key, 'a list', (value): value is unknown[] => Array.isArray(value))
  }

  /** Texts by a name, as `{"o": "#27305e"}`. */
  table(key: string): Readonly<Record<string, string>> | undefined {
    const isTable = (value: unknown): value is Record<string, string> =>
      typeof value === 'object' &&
      value !== null &&
      !Array.isArray(value) &&
      Object.values(value).every((one) => typeof one === 'string')
    return this.read(key, 'texts by name, as {"o": "…"}', isTable)
  }

  /** Anything by a name, for whoever checks each of them. */
  record(key: string): Readonly<Record<string, unknown>> | undefined {
    const isRecord = (value: unknown): value is Record<string, unknown> =>
      typeof value === 'object' && value !== null && !Array.isArray(value)
    return this.read(key, 'an object', isRecord)
  }

  refuse(key: string, why: string): never {
    throw new Refusal(`${this.nameOf(key)} ${why}.`)
  }

  private read<T>(key: string, what: string, isMeant: (value: unknown) => value is T): T | undefined {
    if (!this.has(key)) return undefined
    const value = this.fields[key]
    return isMeant(value) ? value : this.refuse(key, `has to be ${what}, not ${JSON.stringify(value)}`)
  }
}
