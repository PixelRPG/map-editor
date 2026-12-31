/** The width up to which Biome leaves something on one line, as it formats the games of this repo. */
const WIDTH = 120
const INDENT = 2

type JsonObject = Readonly<Record<string, unknown>>

/** Where a value stands in a text, with its key when it is in an object. */
interface Part {
  readonly key?: string
  readonly start: number
  readonly end: number
}

/** Where a value is to be written. */
interface Spot {
  readonly indent: number
  /** How much of the line is used before the value begins. */
  readonly used: number
  readonly key?: string
  /** Whether it goes on one line if there is room. */
  readonly isOneLine: boolean
}

/**
 * `after`, the new text of a JSON file, written as `before` was: what is equal
 * stays letter for letter, and what is new looks like its neighbours. So somebody
 * who reads the change of a file sees what changed and nothing else.
 */
export function inTheFormOf(before: string, after: string): string {
  const [old, now] = [parsed(before), parsed(after)]
  return old && now ? written(before, tilesInOldOrder(old.value, now.value), after) : after
}

/** `text`, a JSON file that is new, written as `other` is, a file of its kind. */
export function inTheFormOfAnother(other: string, text: string): string {
  const now = parsed(text)
  return now && parsed(other) ? written(other, now.value, text) : text
}

/** It is somebody's game: rather `otherwise`, another form, than another content. */
function written(form: string, value: unknown, otherwise: string): string {
  const text = new FormOf(form).write(value)
  return JSON.stringify(parsed(text)?.value) === JSON.stringify(value) ? text : otherwise
}

class FormOf {
  private readonly oneLineByKey = new Map<string, boolean>()

  constructor(private readonly text: string) {}

  write(value: unknown): string {
    const start = this.text.search(/\S/)
    const end = this.endOf(start)
    const spot = { indent: 0, used: 0, isOneLine: false }
    return this.text.slice(0, start) + this.changed(value, { start, end }, spot) + this.text.slice(end)
  }

  /** `value` in the place of what stood at `part`. */
  private changed(value: unknown, part: Part, spot: Spot): string {
    const text = this.text.slice(part.start, part.end)
    if (sameText(JSON.parse(text), value)) return text
    const isMany = text.includes('\n')
    if (!isMany || !isContainer(value) || (text[0] === '[') !== Array.isArray(value)) {
      return this.fresh(value, { ...spot, isOneLine: isContainer(JSON.parse(text)) ? !isMany : spot.isOneLine })
    }
    const parts = this.partsOf(part.start)
    if (Array.isArray(value)) {
      const donors = this.donorsFor(value, parts)
      const isOneLine = parts.some((one) => this.isOneLineContainer(one)) || this.hasItemsOnOneLine(spot.key)
      return lines(
        value.map((item, i) => this.item(item, donors[i], { ...spot, isOneLine })),
        spot.indent,
        '[]',
      )
    }
    const byKey = new Map(parts.map((one) => [one.key, one]))
    return lines(
      Object.entries(value).map(([key, one]) => this.member(key, one, spot.indent, byKey.get(key))),
      spot.indent,
      '{}',
    )
  }

  /** `value` where nothing stood before. */
  private fresh(value: unknown, spot: Spot): string {
    if (!isContainer(value)) return JSON.stringify(value)
    const short = spot.isOneLine ? onOneLine(value) : null
    // The comma behind it is on the line as well.
    if (short !== null && spot.used + short.length < WIDTH) return short
    if (Array.isArray(value)) {
      const isOneLine = spot.isOneLine || this.hasItemsOnOneLine(spot.key)
      return lines(
        value.map((item) => this.item(item, undefined, { ...spot, isOneLine })),
        spot.indent,
        '[]',
      )
    }
    return lines(
      Object.entries(value).map(([key, one]) => this.member(key, one, spot.indent)),
      spot.indent,
      '{}',
    )
  }

  private item(value: unknown, part: Part | undefined, { indent, isOneLine }: Spot): string {
    const spot = { indent: indent + INDENT, used: indent + INDENT, isOneLine }
    return part ? this.changed(value, part, spot) : this.fresh(value, spot)
  }

  private member(key: string, value: unknown, indent: number, part?: Part): string {
    const name = `${JSON.stringify(key)}: `
    const used = indent + INDENT + name.length
    const spot = { indent: indent + INDENT, used, key, isOneLine: this.isOnOneLine(key) }
    return name + (part ? this.changed(value, part, spot) : this.fresh(value, spot))
  }

  /** The old one each item was: the very same, else the one with its id, else the next that is left. */
  private donorsFor(items: readonly unknown[], parts: readonly Part[]): (Part | undefined)[] {
    const values = parts.map(({ start, end }) => JSON.parse(this.text.slice(start, end)) as unknown)
    const left = new Set(parts.keys())
    const equal = new Map<string, number[]>()
    for (const [i, value] of values.entries()) {
      const text = JSON.stringify(value)
      equal.set(text, [...(equal.get(text) ?? []), i])
    }
    const take = (at: number | undefined) => (at !== undefined && left.delete(at) ? at : undefined)
    const donors = items.map((item) => take(equal.get(JSON.stringify(item))?.shift()))
    const byId = new Map(values.map((value, i) => [idOf(value), i]))
    for (const [i, item] of items.entries()) {
      const id = idOf(item)
      if (donors[i] !== undefined) continue
      if (id !== undefined) donors[i] = take(byId.get(id))
      else {
        const next = i === 0 ? 0 : (donors[i - 1] ?? Number.NaN) + 1
        if (left.has(next) && idOf(values[next]) === undefined) donors[i] = take(next)
      }
    }
    return donors.map((at) => (at === undefined ? undefined : parts[at]))
  }

  private isOneLineContainer({ start, end }: Part): boolean {
    return /[{[]/.test(this.text[start]) && !this.text.slice(start, end).includes('\n')
  }

  /** Whether what has this name stands on one line in most places of the file. */
  private isOnOneLine(key: string): boolean {
    return this.asked(key, (name) => this.count(`${name}: [{[][^\\n\\]}]`) > this.count(`${name}: [{[]\\n`))
  }

  /** Whether the things in the lists of this name each have a line. */
  private hasItemsOnOneLine(key: string | undefined): boolean {
    if (key === undefined) return false
    return this.asked(`${key}[]`, () => this.count(`${quoted(key)}: \\[\\s*[{[][^\\n\\]}]`) > 0)
  }

  private asked(what: string, look: (name: string) => boolean): boolean {
    const known = this.oneLineByKey.get(what)
    if (known !== undefined) return known
    const answer = look(quoted(what))
    this.oneLineByKey.set(what, answer)
    return answer
  }

  private count(pattern: string): number {
    return this.text.match(new RegExp(pattern, 'g'))?.length ?? 0
  }

  /** What is in the object or list that begins at `at`. */
  private partsOf(at: number): Part[] {
    const [parts, isObject]: [Part[], boolean] = [[], this.text[at] === '{']
    let i = this.skip(at + 1, /[\s,]*/y)
    while (!/[\]}]/.test(this.text[i])) {
      const endOfKey = isObject ? this.endOf(i) : i
      const start = isObject ? this.skip(endOfKey, /[\s:]*/y) : i
      const end = this.endOf(start)
      parts.push({ start, end, ...(isObject && { key: JSON.parse(this.text.slice(i, endOfKey)) }) })
      i = this.skip(end, /[\s,]*/y)
    }
    return parts
  }

  private endOf(at: number): number {
    if (!/[{["]/.test(this.text[at])) return this.skip(at, /[^\s,\]}]+/y)
    const tokens = /"(?:[^"\\]|\\.)*"|[{}[\]]/g
    tokens.lastIndex = at
    let depth = 0
    do {
      const [token] = tokens.exec(this.text) ?? ['']
      if (/^[{[]$/.test(token)) depth++
      else if (/^[}\]]$/.test(token)) depth--
    } while (depth > 0)
    return tokens.lastIndex
  }

  private skip(at: number, what: RegExp): number {
    what.lastIndex = at
    what.exec(this.text)
    return Math.max(at, what.lastIndex)
  }
}

/**
 * The tiles of each layer, and what each says, in the order they had. Painting
 * sorts both anew, and only the order of tiles on one and the same place means anything.
 */
function tilesInOldOrder(before: unknown, after: unknown): unknown {
  if (!isObject(after) || !isObject(before) || !Array.isArray(after.layers) || !Array.isArray(before.layers))
    return after
  const old = new Map(before.layers.map((layer: unknown) => [idOf(layer), tilesOf(layer)]))
  const layers = after.layers.map((layer: unknown) => {
    const [tiles, had] = [tilesOf(layer), old.get(idOf(layer))]
    return tiles && had && isObject(layer) ? { ...layer, sprites: inOrderOf(had, tiles) } : layer
  })
  return { ...after, layers }
}

function inOrderOf(before: readonly JsonObject[], after: readonly JsonObject[]): JsonObject[] {
  const places = new Map<string, number[]>()
  for (const [i, tile] of before.entries()) places.set(placeOf(tile), [...(places.get(placeOf(tile)) ?? []), i])
  return after
    .map((tile) => ({ tile, at: places.get(placeOf(tile))?.shift() ?? before.length }))
    .sort((a, b) => a.at - b.at)
    .map(({ tile, at }) => withKeysAs(before[at] ?? before[0], tile))
}

/** `tile` with its keys in the order `other` has them. */
function withKeysAs(other: JsonObject | undefined, tile: JsonObject): JsonObject {
  const first = Object.keys(other ?? {}).filter((key) => key in tile)
  return { ...Object.fromEntries(first.map((key) => [key, tile[key]])), ...tile }
}

const placeOf = ({ x, y }: JsonObject): string => `${x},${y}`
const isContainer = (value: unknown): value is object => typeof value === 'object' && value !== null
const isObject = (value: unknown): value is JsonObject => isContainer(value) && !Array.isArray(value)
const idOf = (value: unknown): unknown => (isObject(value) ? value.id : undefined)
const sameText = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)
const quoted = (key: string): string => JSON.stringify(key).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function tilesOf(layer: unknown): JsonObject[] | null {
  const tiles = isObject(layer) ? layer.sprites : null
  return Array.isArray(tiles) && tiles.every(isObject) ? tiles : null
}

function parsed(text: string): { readonly value: unknown } | null {
  try {
    return { value: JSON.parse(text) }
  } catch {
    return null
  }
}

function lines(items: readonly string[], indent: number, [open, close]: string): string {
  if (items.length === 0) return open + close
  const inner = `\n${' '.repeat(indent + INDENT)}`
  return `${open}${inner}${items.join(`,${inner}`)}\n${' '.repeat(indent)}${close}`
}

/** `null` for a list of several things, which has a line for each of them. */
function onOneLine(value: unknown): string | null {
  if (!isContainer(value)) return JSON.stringify(value)
  if (Array.isArray(value)) {
    if (value.length > 1 && value.some(isContainer)) return null
    const items = value.map(onOneLine)
    return items.includes(null) ? null : `[${items.join(', ')}]`
  }
  const members = Object.entries(value).map(([key, one]) => ({ key, text: onOneLine(one) }))
  if (members.length === 0) return '{}'
  if (members.some(({ text }) => text === null)) return null
  return `{ ${members.map(({ key, text }) => `${JSON.stringify(key)}: ${text}`).join(', ')} }`
}
